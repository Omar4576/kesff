// ===== KESF API — Reservation routes =====
const express = require('express');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const db = require('../data/db');
const { requireAuth, requireBusiness } = require('../middleware/auth');
const { sanitize, CATEGORY_IDS, CITY_IDS } = require('../middleware/validate');

const router = express.Router();
const STATUS_VALUES = ['new', 'confirmed', 'declined', 'completed', 'cancelled'];

const reservationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 12,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many reservation requests. Please try again later.' },
});

function genId() {
  return crypto.randomBytes(12).toString('hex');
}

function reservationToJson(row) {
  return {
    id: row.id,
    businessId: row.business_id,
    placeId: row.place_id,
    placeName: row.place_name,
    category: row.category,
    city: row.city,
    name: row.customer_name,
    phone: row.customer_phone,
    date: row.reservation_date,
    time: row.reservation_time,
    guests: row.guests,
    occasion: row.occasion,
    notes: row.notes,
    status: row.status,
    created: row.created_at,
    updated: row.updated_at,
    spotId: row.spot_id || null,
    spotLabel: row.spot_label || null,
  };
}

function businessForPlace({ businessId, placeName, category, city }) {
  if (businessId) {
    const byId = db.prepare('SELECT * FROM businesses WHERE id = ?').get(businessId);
    if (byId) return byId;
  }
  if (placeName) {
    const byName = db.prepare('SELECT * FROM businesses WHERE lower(name) = lower(?)').get(placeName);
    if (byName) return byName;
  }
  if (category && city) {
    return db.prepare('SELECT * FROM businesses WHERE category = ? AND city = ? ORDER BY verified DESC, created_at ASC LIMIT 1')
      .get(category, city) || null;
  }
  return null;
}

function createNotification({ userId, type, title, body, data = {} }) {
  if (!userId) return;
  try {
    db.prepare(`
      INSERT INTO notifications (id, user_id, type, title, body, data)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(genId(), userId, type, title, body, JSON.stringify(data));
  } catch (e) {
    console.error('notification insert failed:', e.message);
  }
}

// ---- GET /api/reservations/availability ----
// Public: returns which spotIds are already booked for a given business+date+time
// so the customer-facing layout picker can grey out taken spots.
router.get('/availability', (req, res) => {
  const businessId = sanitize(req.query.businessId, 60);
  const date = sanitize(req.query.date, 20);
  const time = sanitize(req.query.time, 20);
  if (!businessId || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) {
    return res.status(400).json({ error: 'businessId, date and time are required' });
  }

  const rows = db.prepare(`
    SELECT spot_id FROM reservations
    WHERE business_id = ?
      AND reservation_date = ?
      AND reservation_time = ?
      AND status IN ('new','confirmed')
      AND spot_id IS NOT NULL
  `).all(businessId, date, time);

  res.json({ takenSpots: rows.map(r => r.spot_id) });
});

// ---- POST /api/reservations ----
router.post('/', reservationLimiter, requireAuth, (req, res) => {
  const body = req.body || {};
  const placeId = body.placeId;
  if (!placeId) return res.status(400).json({ error: 'Invalid place id' });

  const placeName = sanitize(body.placeName, 150);
  if (placeName.length < 2) return res.status(400).json({ error: 'Place name is required' });

  const name = sanitize(body.name, 100);
  const phone = sanitize(body.phone, 30);
  const date = sanitize(body.date, 20);
  const time = sanitize(body.time, 20);
  const guests = parseInt(body.guests, 10);
  const category = CATEGORY_IDS.includes(body.category) ? body.category : null;
  const city = CITY_IDS.includes(body.city) ? body.city : null;

  if (name.length < 2) return res.status(400).json({ error: 'Please enter your name' });
  if (!/^\+?[\d\s\-()]{7,20}$/.test(phone)) return res.status(400).json({ error: 'Please enter a valid phone number' });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: 'Please choose a valid date' });
  if (!/^\d{2}:\d{2}$/.test(time)) return res.status(400).json({ error: 'Please choose a valid time' });
  if (!guests || guests < 1 || guests > 50) return res.status(400).json({ error: 'Guests must be between 1 and 50' });

  const business = businessForPlace({ businessId: body.businessId, placeName, category, city });
  const id = genId();
  const spotId = body.spotId ? sanitize(String(body.spotId), 60) : null;
  const spotLabel = body.spotLabel ? sanitize(String(body.spotLabel), 60) : null;

  db.prepare(`
    INSERT INTO reservations
      (id, business_id, place_id, place_name, category, city, customer_name, customer_phone,
       reservation_date, reservation_time, guests, occasion, notes, user_id, spot_id, spot_label)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
  `).run(
    id,
    business ? business.id : null,
    placeId,
    placeName,
    category,
    city,
    name,
    phone,
    date,
    time,
    guests,
    sanitize(body.occasion || 'casual', 40),
    sanitize(body.notes || '', 500),
    req.user.id,
    spotId,
    spotLabel
  );

  const row = db.prepare('SELECT * FROM reservations WHERE id = ?').get(id);
  res.status(201).json({ reservation: reservationToJson(row) });
});

// ---- GET /api/reservations/me ----
router.get('/me', requireAuth, requireBusiness, (req, res) => {
  const business = db.prepare('SELECT * FROM businesses WHERE owner_id = ?').get(req.user.id);
  if (!business) return res.status(404).json({ error: 'Business profile not found' });

  const rows = db.prepare(`
    SELECT * FROM reservations
    WHERE business_id = ?
       OR (business_id IS NULL AND lower(place_name) = lower(?))
       OR (business_id IS NULL AND category = ? AND city = ?)
    ORDER BY created_at DESC
    LIMIT 100
  `).all(business.id, business.name, business.category, business.city);

  res.json({ reservations: rows.map(reservationToJson) });
});

// ---- PATCH /api/reservations/:id/status ----
router.patch('/:id/status', requireAuth, requireBusiness, (req, res) => {
  const business = db.prepare('SELECT * FROM businesses WHERE owner_id = ?').get(req.user.id);
  if (!business) return res.status(404).json({ error: 'Business profile not found' });

  const status = sanitize(req.body && req.body.status, 30);
  if (!STATUS_VALUES.includes(status)) return res.status(400).json({ error: 'Invalid reservation status' });

  const reservation = db.prepare('SELECT * FROM reservations WHERE id = ?').get(req.params.id);
  if (!reservation) return res.status(404).json({ error: 'Reservation not found' });

  const ownsReservation =
    reservation.business_id === business.id ||
    (!reservation.business_id && reservation.place_name.toLowerCase() === business.name.toLowerCase()) ||
    (!reservation.business_id && reservation.category === business.category && reservation.city === business.city);

  if (!ownsReservation) return res.status(403).json({ error: 'Reservation does not belong to this business' });

  db.prepare("UPDATE reservations SET status = ?, updated_at = strftime('%s','now') * 1000 WHERE id = ?")
    .run(status, req.params.id);

  // İstifadəçiyə bildiriş göndər
  if (reservation.user_id) {
    const isConfirmed = status === 'confirmed';
    const isDeclined = status === 'declined';
    if (isConfirmed || isDeclined) {
      createNotification({
        userId: reservation.user_id,
        type: `reservation_${status}`,
        title: isConfirmed ? '✅ Rezervasiya Təsdiqləndi' : '❌ Rezervasiya Rədd Edildi',
        body: isConfirmed
          ? `${business.name} rezervasiyanızı təsdiqlədi — ${reservation.reservation_date} tarixində ${reservation.reservation_time} saatında.`
          : `${business.name} rezervasiyanızı rədd etdi. Başqa vaxt sınayın.`,
        data: { reservationId: reservation.id, businessId: business.id, businessName: business.name },
      });
    }
  }

  const updated = db.prepare('SELECT * FROM reservations WHERE id = ?').get(req.params.id);
  res.json({ reservation: reservationToJson(updated) });
});

// ---- GET /api/reservations/notifications ----
router.get('/notifications', requireAuth, (req, res) => {
  const rows = db.prepare(`
    SELECT * FROM notifications
    WHERE user_id = ?
    ORDER BY created_at DESC
    LIMIT 50
  `).all(req.user.id);

  res.json({
    notifications: rows.map(r => ({
      id: r.id,
      type: r.type,
      title: r.title,
      body: r.body,
      data: (() => { try { return JSON.parse(r.data); } catch (e) { return {}; } })(),
      read: !!r.read,
      createdAt: r.created_at,
    })),
    unreadCount: rows.filter(r => !r.read).length,
  });
});

// ---- POST /api/reservations/notifications/read-all ----
router.post('/notifications/read-all', requireAuth, (req, res) => {
  db.prepare('UPDATE notifications SET read = 1 WHERE user_id = ?').run(req.user.id);
  res.json({ success: true });
});

module.exports = router;