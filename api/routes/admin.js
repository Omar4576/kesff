// ===== KESF API — Admin routes =====
const express = require('express');
const db = require('../data/db');
const { requireAuth, requireAdmin } = require('../middleware/auth');

const router = express.Router();
const STATUS_IDS = ['pending', 'approved', 'rejected'];

router.use(requireAuth, requireAdmin);

function businessToJson(row) {
  return {
    id: row.id,
    ownerId: row.owner_id,
    ownerName: row.owner_name,
    ownerEmail: row.owner_email,
    name: row.name,
    category: row.category,
    city: row.city,
    address: row.address,
    phone: row.phone,
    website: row.website,
    description: row.description,
    verified: !!row.verified,
    status: row.status || (row.verified ? 'approved' : 'pending'),
    subscriptionPlan: row.subscription_plan || 'basic',
    subscriptionRequested: !!row.subscription_requested,
    views: row.views,
    createdAt: row.created_at,
  };
}

router.get('/businesses', (req, res) => {
  const status = STATUS_IDS.includes(req.query.status) ? req.query.status : 'pending';
  const baseQuery = `
    SELECT b.*, u.name AS owner_name, u.email AS owner_email
    FROM businesses b
    JOIN users u ON u.id = b.owner_id
  `;
  const rows = req.query.status === 'all'
    ? db.prepare(`${baseQuery} ORDER BY b.created_at DESC`).all()
    : db.prepare(`${baseQuery} WHERE b.status = ? ORDER BY b.created_at DESC`).all(status);

  res.json({ businesses: rows.map(businessToJson) });
});

router.get('/stats', (req, res) => {
  const counts = db.prepare(`
    SELECT status, COUNT(*) AS count FROM businesses GROUP BY status
  `).all();
  const stats = { pending: 0, approved: 0, rejected: 0 };
  counts.forEach(r => { stats[r.status] = r.count; });
  const totalUsers = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  res.json({ stats, totalUsers });
});

router.post('/businesses/:id/approve', (req, res) => {
  const { id } = req.params;
  const row = db.prepare('SELECT * FROM businesses WHERE id = ?').get(id);
  if (!row) return res.status(404).json({ error: 'Business not found' });

  db.prepare("UPDATE businesses SET status = 'approved', verified = 1 WHERE id = ?").run(id);
  const updated = db.prepare(`
    SELECT b.*, u.name AS owner_name, u.email AS owner_email
    FROM businesses b JOIN users u ON u.id = b.owner_id WHERE b.id = ?
  `).get(id);
  res.json({ business: businessToJson(updated) });
});

router.post('/businesses/:id/reject', (req, res) => {
  const { id } = req.params;
  const row = db.prepare('SELECT * FROM businesses WHERE id = ?').get(id);
  if (!row) return res.status(404).json({ error: 'Business not found' });

  db.prepare("UPDATE businesses SET status = 'rejected', verified = 0 WHERE id = ?").run(id);
  const updated = db.prepare(`
    SELECT b.*, u.name AS owner_name, u.email AS owner_email
    FROM businesses b JOIN users u ON u.id = b.owner_id WHERE b.id = ?
  `).get(id);
  res.json({ business: businessToJson(updated) });
});

// POST /api/admin/businesses/:id/premium — Premium aktivləşdir
router.post('/businesses/:id/premium', (req, res) => {
  const { id } = req.params;
  const row = db.prepare('SELECT * FROM businesses WHERE id = ?').get(id);
  if (!row) return res.status(404).json({ error: 'Business not found' });

  db.prepare("UPDATE businesses SET subscription_plan = 'premium', subscription_requested = 0 WHERE id = ?").run(id);
  const updated = db.prepare(`
    SELECT b.*, u.name AS owner_name, u.email AS owner_email
    FROM businesses b JOIN users u ON u.id = b.owner_id WHERE b.id = ?
  `).get(id);
  res.json({ success: true, business: businessToJson(updated) });
});

// POST /api/admin/businesses/:id/downgrade — Basic-ə qaytar
router.post('/businesses/:id/downgrade', (req, res) => {
  const { id } = req.params;
  const row = db.prepare('SELECT * FROM businesses WHERE id = ?').get(id);
  if (!row) return res.status(404).json({ error: 'Business not found' });

  db.prepare("UPDATE businesses SET subscription_plan = 'basic', subscription_requested = 0 WHERE id = ?").run(id);
  const updated = db.prepare(`
    SELECT b.*, u.name AS owner_name, u.email AS owner_email
    FROM businesses b JOIN users u ON u.id = b.owner_id WHERE b.id = ?
  `).get(id);
  res.json({ success: true, business: businessToJson(updated) });
});

module.exports = router;