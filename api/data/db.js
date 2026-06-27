// ===== KESF API — Database setup (SQLite via better-sqlite3) =====
require('dotenv').config();
const path = require('path');
const Database = require('better-sqlite3');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'kesf.db');
const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  user_type TEXT NOT NULL DEFAULT 'user', -- 'user' | 'business'
  phone TEXT,
  avatar TEXT,
  created_at INTEGER NOT NULL DEFAULT (strftime('%s','now') * 1000)
);

CREATE TABLE IF NOT EXISTS businesses (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  city TEXT NOT NULL,
  address TEXT,
  phone TEXT,
  website TEXT,
  description TEXT,
  verified INTEGER NOT NULL DEFAULT 0,
  subscription_plan TEXT NOT NULL DEFAULT 'basic',
  views INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT (strftime('%s','now') * 1000)
);

CREATE TABLE IF NOT EXISTS reviews (
  id TEXT PRIMARY KEY,
  place_id INTEGER NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_name TEXT NOT NULL,
  rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
  text TEXT NOT NULL,
  helpful INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT (strftime('%s','now') * 1000),
  UNIQUE(place_id, user_id)
);

CREATE TABLE IF NOT EXISTS review_helpful_votes (
  review_id TEXT NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (review_id, user_id)
);

CREATE TABLE IF NOT EXISTS bookmarks (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  place_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (strftime('%s','now') * 1000),
  PRIMARY KEY (user_id, place_id)
);

CREATE TABLE IF NOT EXISTS contact_messages (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  subject TEXT,
  message TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (strftime('%s','now') * 1000)
);

CREATE TABLE IF NOT EXISTS reservations (
  id TEXT PRIMARY KEY,
  business_id TEXT REFERENCES businesses(id) ON DELETE SET NULL,
  place_id INTEGER NOT NULL,
  place_name TEXT NOT NULL,
  category TEXT,
  city TEXT,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  reservation_date TEXT NOT NULL,
  reservation_time TEXT NOT NULL,
  guests INTEGER NOT NULL CHECK(guests BETWEEN 1 AND 50),
  occasion TEXT,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'new',
  created_at INTEGER NOT NULL DEFAULT (strftime('%s','now') * 1000),
  updated_at INTEGER NOT NULL DEFAULT (strftime('%s','now') * 1000)
);

CREATE INDEX IF NOT EXISTS idx_reviews_place ON reviews(place_id);
CREATE INDEX IF NOT EXISTS idx_bookmarks_user ON bookmarks(user_id);
CREATE INDEX IF NOT EXISTS idx_businesses_owner ON businesses(owner_id);
CREATE INDEX IF NOT EXISTS idx_reservations_business ON reservations(business_id);
CREATE INDEX IF NOT EXISTS idx_reservations_place ON reservations(place_id);
CREATE INDEX IF NOT EXISTS idx_reservations_status ON reservations(status);
`);

// Lightweight migrations for databases created before newer columns existed.
try {
  db.prepare("ALTER TABLE businesses ADD COLUMN status TEXT NOT NULL DEFAULT 'pending'").run();
  db.exec("UPDATE businesses SET status = CASE WHEN verified = 1 THEN 'approved' ELSE 'pending' END");
} catch (e) {
  if (!String(e.message || '').includes('duplicate column')) throw e;
}

try {
  db.prepare("ALTER TABLE businesses ADD COLUMN photos TEXT NOT NULL DEFAULT '[]'").run();
} catch (e) {
  if (!String(e.message || '').includes('duplicate column')) throw e;
}

try {
  db.prepare("ALTER TABLE businesses ADD COLUMN hours TEXT NOT NULL DEFAULT '{}'").run();
} catch (e) {
  if (!String(e.message || '').includes('duplicate column')) throw e;
}

try {
  db.prepare("ALTER TABLE businesses ADD COLUMN lat REAL").run();
} catch (e) {
  if (!String(e.message || '').includes('duplicate column')) throw e;
}

try {
  db.prepare("ALTER TABLE businesses ADD COLUMN lng REAL").run();
} catch (e) {
  if (!String(e.message || '').includes('duplicate column')) throw e;
}

// Rezervasiyanı yaradan istifadəçini izləmək üçün
try {
  db.prepare("ALTER TABLE reservations ADD COLUMN user_id TEXT REFERENCES users(id) ON DELETE SET NULL").run();
} catch (e) {
  if (!String(e.message || '').includes('duplicate column')) throw e;
}

// İstifadəçi bildirişləri
db.exec(`
  CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    data TEXT DEFAULT '{}',
    read INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL DEFAULT (strftime('%s','now') * 1000)
  );
  CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id);
`);

db.exec(`
  CREATE TABLE IF NOT EXISTS chat_conversations (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    reservation_id TEXT REFERENCES reservations(id) ON DELETE SET NULL,
    last_message_at INTEGER NOT NULL DEFAULT (strftime('%s','now') * 1000),
    UNIQUE(user_id, business_id)
  );

  CREATE TABLE IF NOT EXISTS chat_messages (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
    sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    read INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL DEFAULT (strftime('%s','now') * 1000)
  );

  CREATE INDEX IF NOT EXISTS idx_chat_messages_conv ON chat_messages(conversation_id);
  CREATE INDEX IF NOT EXISTS idx_chat_conv_user ON chat_conversations(user_id);
  CREATE INDEX IF NOT EXISTS idx_chat_conv_biz ON chat_conversations(business_id);
`);

// Restoran xüsusiyyətləri: mərtəbə, terras, stollar
try {
  db.prepare("ALTER TABLE businesses ADD COLUMN floors INTEGER NOT NULL DEFAULT 1").run();
} catch (e) {
  if (!String(e.message || '').includes('duplicate column')) throw e;
}

try {
  db.prepare("ALTER TABLE businesses ADD COLUMN has_terrace INTEGER NOT NULL DEFAULT 0").run();
} catch (e) {
  if (!String(e.message || '').includes('duplicate column')) throw e;
}

try {
  db.prepare("ALTER TABLE businesses ADD COLUMN tables TEXT NOT NULL DEFAULT '[]'").run();
} catch (e) {
  if (!String(e.message || '').includes('duplicate column')) throw e;
}

try {
  db.prepare("ALTER TABLE businesses ADD COLUMN subscription_requested INTEGER NOT NULL DEFAULT 0").run();
} catch (e) {
  if (!String(e.message || '').includes('duplicate column')) throw e;
}

// Vizual 2D yer planı (masalar/kabinetlər/tualetlər və ya idman üçün sahələr/zolaqlar)
// JSON: { canvasW, canvasH, shape, sportType, floors:[{...}], elements:[...] }
try {
  db.prepare("ALTER TABLE businesses ADD COLUMN layout TEXT NOT NULL DEFAULT '{}'").run();
} catch (e) {
  if (!String(e.message || '').includes('duplicate column')) throw e;
}

// Rezervasiyada seçilmiş yer (masa/kabinet/zolaq) referansı
try {
  db.prepare("ALTER TABLE reservations ADD COLUMN spot_id TEXT").run();
} catch (e) {
  if (!String(e.message || '').includes('duplicate column')) throw e;
}
try {
  db.prepare("ALTER TABLE reservations ADD COLUMN spot_label TEXT").run();
} catch (e) {
  if (!String(e.message || '').includes('duplicate column')) throw e;
}

module.exports = db;
