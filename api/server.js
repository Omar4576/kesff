// ===== KESF API SERVER =====
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const chatRoutes = require('./routes/chat');
const authRoutes = require('./routes/auth');
const reviewRoutes = require('./routes/reviews');
const bookmarkRoutes = require('./routes/bookmarks');
const businessRoutes = require('./routes/business');
const contactRoutes = require('./routes/contact');
const reservationRoutes = require('./routes/reservations');
const catalogRoutes = require('./routes/catalog');
const adminRoutes = require('./routes/admin');

const app = express();
const PORT = process.env.PORT || 4000;

// ---- Uploads qovluğunu yarat ----
const UPLOADS_DIR = path.join(__dirname, 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });

// ---- Security middleware ----
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '100kb' }));

const allowedOrigins = (process.env.CORS_ORIGIN || '').split(',').map(s => s.trim()).filter(Boolean);
app.use(cors({
  origin: allowedOrigins.length ? allowedOrigins : true,
  credentials: true,
}));

app.use('/api/chat', chatRoutes);

// ---- Static: uploaded photos ----
app.use('/uploads', express.static(UPLOADS_DIR));

// ---- Static frontend ----
app.use(express.static(path.join(__dirname, '..')));

// ---- Health check ----
app.get('/api/health', (req, res) => res.json({ status: 'ok', service: 'kesf-api', time: Date.now() }));

// ---- Routes ----
app.use('/api/auth', authRoutes);
app.use('/api', reviewRoutes);
app.use('/api/bookmarks', bookmarkRoutes);
app.use('/api/business', businessRoutes);
app.use('/api/contact', contactRoutes);
app.use('/api/reservations', reservationRoutes);
app.use('/api/catalog', catalogRoutes);
app.use('/api/admin', adminRoutes);

// ---- 404 for /api routes ----
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// ---- SPA fallback ----
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'index.html'));
});

// ---- Error handler ----
app.use((err, req, res, next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: err.message || 'Internal server error' });
});

app.listen(PORT, () => {
  console.log(`Kesf API listening on http://localhost:${PORT}`);
});