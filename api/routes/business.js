// ===== KESF API — Business routes =====
const express = require('express');
const db = require('../data/db');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { requireAuth, requireBusiness, optionalAuth } = require('../middleware/auth');
const { sanitize, CATEGORY_IDS, CITY_IDS } = require('../middleware/validate');

const router = express.Router();
const PLAN_IDS = ['basic', 'medium', 'premium'];
const PLAN_PHOTO_LIMITS = { basic: 4, medium: 12, premium: 50 };

const UPLOADS_DIR = path.join(__dirname, '..', 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOADS_DIR),
  filename: (req, file, cb) => {
    const mimeToExt = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' };
    const ext = mimeToExt[file.mimetype] || '.jpg';
    cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`);
  },
});
const fileFilter = (req, file, cb) => {
  const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
  allowed.includes(file.mimetype) ? cb(null, true) : cb(new Error('Yalnız şəkil faylları (jpg, png, webp, gif)'));
};
const upload = multer({ storage, fileFilter, limits: { fileSize: 5 * 1024 * 1024 } });

function parseTables(raw) {
  try {
    const arr = JSON.parse(raw || '[]');
    if (!Array.isArray(arr)) return [];
    return arr
      .filter(t => t && typeof t === 'object')
      .map((t, i) => ({
        id: parseInt(t.id, 10) || i + 1,
        seats: Math.max(1, Math.min(50, parseInt(t.seats, 10) || 2)),
      }));
  } catch (e) { return []; }
}

const LAYOUT_ELEMENT_TYPES = [
  'table', 'cabinet', 'booth', 'toilet', 'bar', 'entrance', 'kitchen', 'wall', 'staircase',
  'lane', 'goal', 'net', 'locker', 'stand', 'pool'
];
const LAYOUT_SHAPES = ['rectangle', 'lshape', 'square'];

function sanitizeFloor(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const canvasW = Math.max(300, Math.min(2000, parseInt(raw.canvasW, 10) || 800));
  const canvasH = Math.max(300, Math.min(2000, parseInt(raw.canvasH, 10) || 600));
  const shape = LAYOUT_SHAPES.includes(raw.shape) ? raw.shape : 'rectangle';

  const elementsIn = Array.isArray(raw.elements) ? raw.elements : [];
  if (elementsIn.length > 300) return { error: 'Maksimum 300 element' };

  const elements = [];
  for (const el of elementsIn) {
    if (!el || typeof el !== 'object') continue;
    if (!LAYOUT_ELEMENT_TYPES.includes(el.type)) continue;
    elements.push({
      id: String(el.id || '').slice(0, 60) || `el_${elements.length + 1}`,
      type: el.type,
      label: String(el.label || '').replace(/[<>]/g, '').slice(0, 60),
      x: Math.max(0, Math.min(canvasW, Math.round(Number(el.x) || 0))),
      y: Math.max(0, Math.min(canvasH, Math.round(Number(el.y) || 0))),
      w: Math.max(10, Math.min(canvasW, Math.round(Number(el.w) || 60))),
      h: Math.max(10, Math.min(canvasH, Math.round(Number(el.h) || 60))),
      rotation: ((Math.round(Number(el.rotation) || 0) % 360) + 360) % 360,
      seats: Math.max(0, Math.min(50, Math.round(Number(el.seats) || 0))),
    });
  }

  return {
    id: String(raw.id || '').slice(0, 60) || `floor_${Math.random().toString(36).slice(2, 9)}`,
    name: String(raw.name || 'Mərtəbə').replace(/[<>]/g, '').slice(0, 40),
    isTerrace: !!raw.isTerrace,
    canvasW, canvasH, shape, elements,
  };
}

function sanitizeLayout(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const floorsIn = Array.isArray(raw.floors) ? raw.floors : [];
  if (floorsIn.length > 20) return { error: 'Maksimum 20 mərtəbə/sahə' };

  const floors = [];
  for (const f of floorsIn) {
    const sf = sanitizeFloor(f);
    if (!sf) continue;
    if (sf.error) return sf;
    floors.push(sf);
  }

  if (!floors.length) {
    // Fall back to flat single-floor shape for backward compatibility
    const flat = sanitizeFloor(raw);
    if (flat && !flat.error) floors.push(flat);
  }

  const sportType = typeof raw.sportType === 'string' ? raw.sportType.slice(0, 30) : null;

  return {
    canvasW: floors[0]?.canvasW || 800,
    canvasH: floors[0]?.canvasH || 600,
    shape: floors[0]?.shape || 'rectangle',
    sportType,
    floors,
  };
}

function businessToJson(row) {
  let photos = [];
  try { photos = JSON.parse(row.photos || '[]'); } catch (e) { }
  let hours = {};
  try { hours = JSON.parse(row.hours || '{}'); } catch (e) { }
  const tables = parseTables(row.tables);
  const totalSeats = tables.reduce((s, t) => s + t.seats, 0);
  let layout = { canvasW: 800, canvasH: 600, shape: 'rectangle', sportType: null, floors: [] };
  try {
    const parsed = JSON.parse(row.layout || '{}');
    if (parsed && Array.isArray(parsed.floors)) layout = parsed;
  } catch (e) { }

  return {
    id: row.id,
    ownerId: row.owner_id,
    name: row.name,
    category: row.category,
    city: row.city,
    address: row.address,
    phone: row.phone,
    website: row.website,
    description: row.description,
    photos,
    hours,
    lat: row.lat,
    lng: row.lng,
    verified: !!row.verified,
    status: row.status,
    subscriptionPlan: row.subscription_plan || 'basic',
    views: row.views,
    createdAt: row.created_at,
    floors: row.floors || 1,
    hasTerrace: !!row.has_terrace,
    tables,
    totalTables: tables.length,
    totalSeats,
    subscriptionRequested: !!row.subscription_requested,
    layout,
  };
}

// GET /api/business/me  ← /:id-DƏN ƏVVƏL
router.get('/me', requireAuth, requireBusiness, (req, res) => {
  const row = db.prepare('SELECT * FROM businesses WHERE owner_id = ?').get(req.user.id);
  if (!row) return res.status(404).json({ error: 'Business profile not found' });
  res.json({ business: businessToJson(row) });
});

// PATCH /api/business/me
router.patch('/me', requireAuth, requireBusiness, (req, res) => {
  const row = db.prepare('SELECT * FROM businesses WHERE owner_id = ?').get(req.user.id);
  if (!row) return res.status(404).json({ error: 'Business profile not found' });

  const { name, category, city, address, phone, website, description, hours, lat, lng,
    floors, hasTerrace, tables, layout } = req.body || {};
  const updates = [];
  const values = [];

  if (name !== undefined) {
    const clean = sanitize(name, 150);
    if (clean.length < 2) return res.status(400).json({ error: 'Business name is required' });
    updates.push('name = ?'); values.push(clean);
  }
  if (category !== undefined) {
    if (!CATEGORY_IDS.includes(category)) return res.status(400).json({ error: 'Invalid category' });
    updates.push('category = ?'); values.push(category);
  }
  if (city !== undefined) {
    if (!CITY_IDS.includes(city)) return res.status(400).json({ error: 'Invalid city' });
    updates.push('city = ?'); values.push(city);
  }
  if (address !== undefined) { updates.push('address = ?'); values.push(sanitize(address, 200)); }
  if (phone !== undefined) { updates.push('phone = ?'); values.push(sanitize(phone, 30)); }
  if (website !== undefined) { updates.push('website = ?'); values.push(sanitize(website, 200)); }
  if (description !== undefined) { updates.push('description = ?'); values.push(sanitize(description, 600)); }

  if (hours !== undefined) {
    const days = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
    const clean = {};
    if (hours && typeof hours === 'object') {
      days.forEach(d => { if (typeof hours[d] === 'string') clean[d] = sanitize(hours[d], 30); });
    }
    updates.push('hours = ?'); values.push(JSON.stringify(clean));
  }

  if (lat !== undefined) {
    const latNum = parseFloat(lat);
    if (lat !== null && lat !== '' && (Number.isNaN(latNum) || latNum < -90 || latNum > 90))
      return res.status(400).json({ error: 'Invalid latitude' });
    updates.push('lat = ?'); values.push(lat === null || lat === '' ? null : latNum);
  }
  if (lng !== undefined) {
    const lngNum = parseFloat(lng);
    if (lng !== null && lng !== '' && (Number.isNaN(lngNum) || lngNum < -180 || lngNum > 180))
      return res.status(400).json({ error: 'Invalid longitude' });
    updates.push('lng = ?'); values.push(lng === null || lng === '' ? null : lngNum);
  }

  if (floors !== undefined) {
    const f = parseInt(floors, 10);
    if (isNaN(f) || f < 1 || f > 20) return res.status(400).json({ error: 'Mərtəbə sayı 1-20 arasında olmalıdır' });
    updates.push('floors = ?'); values.push(f);
  }
  if (hasTerrace !== undefined) {
    updates.push('has_terrace = ?'); values.push(hasTerrace ? 1 : 0);
  }
  if (tables !== undefined) {
    if (!Array.isArray(tables)) return res.status(400).json({ error: 'tables array olmalıdır' });
    if (tables.length > 200) return res.status(400).json({ error: 'Maksimum 200 stol' });
    const safe = tables.map((t, i) => ({
      id: i + 1,
      seats: Math.max(1, Math.min(50, parseInt(t.seats, 10) || 2)),
    }));
    updates.push('tables = ?'); values.push(JSON.stringify(safe));
  }

  if (layout !== undefined) {
    const safeLayout = sanitizeLayout(layout);
    if (!safeLayout) return res.status(400).json({ error: 'Yanlış yer planı formatı' });
    if (safeLayout.error) return res.status(400).json({ error: safeLayout.error });
    updates.push('layout = ?'); values.push(JSON.stringify(safeLayout));
  }

  if (!updates.length) return res.status(400).json({ error: 'Nothing to update' });

  values.push(req.user.id);
  db.prepare(`UPDATE businesses SET ${updates.join(', ')} WHERE owner_id = ?`).run(...values);

  const updated = db.prepare('SELECT * FROM businesses WHERE owner_id = ?').get(req.user.id);
  res.json({ business: businessToJson(updated) });
});

// POST /api/business/me/photos
router.post('/me/photos', requireAuth, requireBusiness, upload.single('photo'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Şəkil seçilməyib' });

  const row = db.prepare('SELECT * FROM businesses WHERE owner_id = ?').get(req.user.id);
  if (!row) return res.status(404).json({ error: 'Business not found' });

  const plan = row.subscription_plan || 'basic';
  const maxPhotos = PLAN_PHOTO_LIMITS[plan] || 4;

  let photos = [];
  try { photos = JSON.parse(row.photos || '[]'); } catch (e) { }

  if (photos.length >= maxPhotos) {
    fs.unlink(req.file.path, () => { });
    return res.status(400).json({ error: `${plan} planında maksimum ${maxPhotos} foto yükləyə bilərsiniz` });
  }

  const filename = path.basename(req.file.filename);
  if (!/^[\w\-]+\.(jpg|jpeg|png|webp|gif)$/i.test(filename)) {
    fs.unlink(req.file.path, () => { });
    return res.status(400).json({ error: 'Yanlış fayl adı' });
  }

  const photoUrl = `/uploads/${filename}`;
  photos.push(photoUrl);

  db.prepare('UPDATE businesses SET photos = ? WHERE owner_id = ?').run(JSON.stringify(photos), req.user.id);

  const updated = db.prepare('SELECT * FROM businesses WHERE owner_id = ?').get(req.user.id);
  res.json({ success: true, photo: photoUrl, business: businessToJson(updated) });
});

// DELETE /api/business/me/photos/:index
router.delete('/me/photos/:index', requireAuth, requireBusiness, (req, res) => {
  const row = db.prepare('SELECT * FROM businesses WHERE owner_id = ?').get(req.user.id);
  if (!row) return res.status(404).json({ error: 'Business not found' });

  let photos = [];
  try { photos = JSON.parse(row.photos || '[]'); } catch (e) { }

  const idx = parseInt(req.params.index, 10);
  if (isNaN(idx) || idx < 0 || idx >= photos.length)
    return res.status(400).json({ error: 'Yanlış foto indeksi' });

  const photoUrl = photos[idx];
  photos.splice(idx, 1);

  db.prepare('UPDATE businesses SET photos = ? WHERE owner_id = ?').run(JSON.stringify(photos), req.user.id);

  if (photoUrl && photoUrl.startsWith('/uploads/')) {
    const filename = path.basename(photoUrl);
    if (/^[\w\-]+\.(jpg|jpeg|png|webp|gif)$/i.test(filename)) {
      const filePath = path.join(UPLOADS_DIR, filename);
      if (filePath.startsWith(UPLOADS_DIR)) fs.unlink(filePath, () => { });
    }
  }

  const updated = db.prepare('SELECT * FROM businesses WHERE owner_id = ?').get(req.user.id);
  res.json({ success: true, business: businessToJson(updated) });
});

// PATCH /api/business/me/subscription
router.patch('/me/subscription', requireAuth, requireBusiness, (req, res) => {
  const { plan, action } = req.body || {};

  const row = db.prepare('SELECT * FROM businesses WHERE owner_id = ?').get(req.user.id);
  if (!row) return res.status(404).json({ error: 'Business profile not found' });

  // action: 'request_premium' — müraciət göndər, admin aktivləşdirəcək
  if (action === 'request_premium') {
    db.prepare('UPDATE businesses SET subscription_requested = 1 WHERE owner_id = ?').run(req.user.id);
    const updated = db.prepare('SELECT * FROM businesses WHERE owner_id = ?').get(req.user.id);
    return res.json({ success: true, requested: true, business: businessToJson(updated) });
  }

  // Yalnız admin plan dəyişə bilər (basic/premium)
  const PLAN_IDS = ['basic', 'premium'];
  const cleanPlan = sanitize(plan, 30);
  if (!PLAN_IDS.includes(cleanPlan)) return res.status(400).json({ error: 'Invalid plan' });

  db.prepare('UPDATE businesses SET subscription_plan = ?, subscription_requested = 0 WHERE owner_id = ?')
    .run(cleanPlan, req.user.id);

  const updated = db.prepare('SELECT * FROM businesses WHERE owner_id = ?').get(req.user.id);
  res.json({ business: businessToJson(updated) });
});

// GET /api/business  ← list
router.get('/', optionalAuth, (req, res) => {
  try {
    const businesses = db.prepare(`
      SELECT id, name, category, city, address, phone, website,
             description, photos, hours, lat, lng, verified, status, views, created_at,
             floors, has_terrace, tables, layout
      FROM businesses ORDER BY created_at DESC
    `).all();
    res.json({ businesses: businesses.map(b => businessToJson(b)) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch businesses' });
  }
});

// POST /api/business/:id/view
router.post('/:id/view', optionalAuth, (req, res) => {
  const { id } = req.params;
  const row = db.prepare('SELECT id FROM businesses WHERE id = ?').get(id);
  if (!row) return res.status(404).json({ error: 'Business not found' });
  db.prepare('UPDATE businesses SET views = views + 1 WHERE id = ?').run(id);
  res.json({ success: true });
});

// GET /api/business/:id  ← ən sonda
router.get('/:id', optionalAuth, (req, res) => {
  try {
    const row = db.prepare(`
      SELECT id, name, category, city, address, phone, website,
             description, photos, hours, lat, lng, verified, status, views, created_at,
             floors, has_terrace, tables, layout
      FROM businesses WHERE id = ?
    `).get(req.params.id);
    if (!row) return res.status(404).json({ error: 'Business not found' });
    res.json({ business: businessToJson(row) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch business' });
  }
});

module.exports = router;