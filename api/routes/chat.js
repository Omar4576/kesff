// ===== KESF API — Chat routes =====
const express = require('express');
const crypto = require('crypto');
const db = require('../data/db');
const { requireAuth } = require('../middleware/auth');
const { sanitize } = require('../middleware/validate');

const router = express.Router();
router.use(requireAuth);

function genId() { return crypto.randomBytes(12).toString('hex'); }

function msgToJson(row, currentUserId) {
    return {
        id: row.id,
        conversationId: row.conversation_id,
        senderId: row.sender_id,
        body: row.body,
        read: !!row.read,
        mine: row.sender_id === currentUserId,
        createdAt: row.created_at,
    };
}

function convToJson(row, currentUserId) {
    const unread = db.prepare(`
    SELECT COUNT(*) as c FROM chat_messages
    WHERE conversation_id = ? AND sender_id != ? AND read = 0
  `).get(row.id, currentUserId).c;

    const lastMsg = db.prepare(`
    SELECT * FROM chat_messages WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 1
  `).get(row.id);

    const otherUser = currentUserId === row.user_id
        ? db.prepare('SELECT id, name, avatar FROM users WHERE id IN (SELECT owner_id FROM businesses WHERE id = ?)').get(row.business_id)
        : db.prepare('SELECT id, name, avatar FROM users WHERE id = ?').get(row.user_id);

    const business = db.prepare('SELECT id, name, category, city FROM businesses WHERE id = ?').get(row.business_id);

    return {
        id: row.id,
        userId: row.user_id,
        businessId: row.business_id,
        business,
        otherUser,
        lastMessage: lastMsg ? lastMsg.body : null,
        lastMessageAt: row.last_message_at,
        unreadCount: unread,
    };
}

// ---- GET /api/chat — bütün söhbətlər ----
router.get('/', (req, res) => {
    const rows = db.prepare(`
    SELECT cc.* FROM chat_conversations cc
    WHERE cc.user_id = ? OR cc.business_id IN (SELECT id FROM businesses WHERE owner_id = ?)
    ORDER BY cc.last_message_at DESC
  `).all(req.user.id, req.user.id);

    res.json({ conversations: rows.map(r => convToJson(r, req.user.id)) });
});

// ---- POST /api/chat/start — söhbət başlat ----
router.post('/start', (req, res) => {
    const { businessId } = req.body || {};
    if (!businessId) return res.status(400).json({ error: 'businessId required' });

    const business = db.prepare('SELECT * FROM businesses WHERE id = ?').get(businessId);
    if (!business) return res.status(404).json({ error: 'Business not found' });

    // Sahibkar öz biznesi ilə söhbət edə bilməz
    if (business.owner_id === req.user.id) {
        return res.status(400).json({ error: 'You cannot chat with your own business' });
    }

    let conv = db.prepare('SELECT * FROM chat_conversations WHERE user_id = ? AND business_id = ?')
        .get(req.user.id, businessId);

    if (!conv) {
        const id = genId();
        db.prepare('INSERT INTO chat_conversations (id, user_id, business_id) VALUES (?,?,?)')
            .run(id, req.user.id, businessId);
        conv = db.prepare('SELECT * FROM chat_conversations WHERE id = ?').get(id);
    }

    res.json({ conversation: convToJson(conv, req.user.id) });
});

// ---- GET /api/chat/:id/messages — mesajları çək ----
router.get('/:id/messages', (req, res) => {
    const conv = db.prepare('SELECT * FROM chat_conversations WHERE id = ?').get(req.params.id);
    if (!conv) return res.status(404).json({ error: 'Conversation not found' });

    const isMember = conv.user_id === req.user.id ||
        db.prepare('SELECT id FROM businesses WHERE id = ? AND owner_id = ?').get(conv.business_id, req.user.id);
    if (!isMember) return res.status(403).json({ error: 'Access denied' });

    // Oxunmamış mesajları oxundu işarələ
    db.prepare('UPDATE chat_messages SET read = 1 WHERE conversation_id = ? AND sender_id != ?')
        .run(req.params.id, req.user.id);

    const messages = db.prepare(`
    SELECT * FROM chat_messages WHERE conversation_id = ? ORDER BY created_at ASC
  `).all(req.params.id);

    res.json({ messages: messages.map(m => msgToJson(m, req.user.id)) });
});

// ---- POST /api/chat/:id/messages — mesaj göndər ----
router.post('/:id/messages', (req, res) => {
    const conv = db.prepare('SELECT * FROM chat_conversations WHERE id = ?').get(req.params.id);
    if (!conv) return res.status(404).json({ error: 'Conversation not found' });

    const isMember = conv.user_id === req.user.id ||
        db.prepare('SELECT id FROM businesses WHERE id = ? AND owner_id = ?').get(conv.business_id, req.user.id);
    if (!isMember) return res.status(403).json({ error: 'Access denied' });

    const body = sanitize(req.body && req.body.body, 1000);
    if (body.length < 1) return res.status(400).json({ error: 'Message cannot be empty' });

    const id = genId();
    db.prepare('INSERT INTO chat_messages (id, conversation_id, sender_id, body) VALUES (?,?,?,?)')
        .run(id, conv.id, req.user.id, body);

    db.prepare("UPDATE chat_conversations SET last_message_at = strftime('%s','now') * 1000 WHERE id = ?")
        .run(conv.id);

    // Digər tərəfə bildiriş göndər
    const recipientId = conv.user_id === req.user.id
        ? db.prepare('SELECT owner_id FROM businesses WHERE id = ?').get(conv.business_id)?.owner_id
        : conv.user_id;

    if (recipientId) {
        const sender = db.prepare('SELECT name FROM users WHERE id = ?').get(req.user.id);
        db.prepare(`INSERT INTO notifications (id, user_id, type, title, body, data) VALUES (?,?,?,?,?,?)`)
            .run(genId(), recipientId, 'new_message',
                `💬 Yeni mesaj — ${sender?.name || 'Bilinməyən'}`,
                body.length > 60 ? body.slice(0, 60) + '…' : body,
                JSON.stringify({ conversationId: conv.id })
            );
    }

    const msg = db.prepare('SELECT * FROM chat_messages WHERE id = ?').get(id);
    res.status(201).json({ message: msgToJson(msg, req.user.id) });
});

// ---- GET /api/chat/unread-count ----
router.get('/unread', (req, res) => {
    const count = db.prepare(`
    SELECT COUNT(*) as c FROM chat_messages cm
    JOIN chat_conversations cc ON cc.id = cm.conversation_id
    WHERE cm.read = 0 AND cm.sender_id != ?
      AND (cc.user_id = ? OR cc.business_id IN (SELECT id FROM businesses WHERE owner_id = ?))
  `).get(req.user.id, req.user.id, req.user.id).c;

    res.json({ unreadCount: count });
});

module.exports = router;