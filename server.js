const express = require('express');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const ADMIN_KEY = process.env.ADMIN_KEY || ''; // optional API key for scripts (X-Admin-Key header)
const APP_PASSWORD = process.env.APP_PASSWORD || ''; // optional: fixes the web UI password via env var
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const ICONS_DIR = path.join(DATA_DIR, 'icons');
const DB_PATH = path.join(DATA_DIR, 'metadata.json');
const SETTINGS_PATH = path.join(DATA_DIR, 'settings.json');
const SESSION_DAYS = 30;
const ALLOWED_EXT = ['png', 'svg', 'jpg', 'jpeg', 'webp', 'ico', 'gif'];

fs.mkdirSync(ICONS_DIR, { recursive: true });
if (!fs.existsSync(DB_PATH)) fs.writeFileSync(DB_PATH, JSON.stringify({ icons: [] }, null, 2));

function readDB() {
  try {
    return JSON.parse(fs.readFileSync(DB_PATH, 'utf-8'));
  } catch (e) {
    return { icons: [] };
  }
}

function writeDB(db) {
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2));
}

function slugify(name) {
  return (
    String(name)
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'icon'
  );
}

function randomSuffix(len = 10) {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  for (let i = 0; i < len; i++) out += chars[crypto.randomInt(0, chars.length)];
  return out;
}

// ---------- Settings & auth ----------

function readSettings() {
  try {
    return JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf-8'));
  } catch (e) {
    return {};
  }
}

function writeSettings(st) {
  fs.writeFileSync(SETTINGS_PATH, JSON.stringify(st, null, 2));
}

function getSessionSecret() {
  const st = readSettings();
  if (!st.sessionSecret) {
    st.sessionSecret = crypto.randomBytes(32).toString('hex');
    writeSettings(st);
  }
  return st.sessionSecret;
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function verifyPassword(password) {
  if (APP_PASSWORD) return safeEqual(password, APP_PASSWORD);
  const st = readSettings();
  if (!st.passwordHash) return false;
  const [salt, hash] = st.passwordHash.split(':');
  const test = crypto.scryptSync(password, salt, 64);
  const real = Buffer.from(hash, 'hex');
  return real.length === test.length && crypto.timingSafeEqual(real, test);
}

function passwordConfigured() {
  return !!APP_PASSWORD || !!readSettings().passwordHash;
}

function signSession() {
  const exp = Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000;
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(String(exp)).digest('hex');
  return `${exp}.${sig}`;
}

function parseCookies(req) {
  const out = {};
  String(req.headers.cookie || '')
    .split(';')
    .forEach((part) => {
      const i = part.indexOf('=');
      if (i === -1) return;
      out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
    });
  return out;
}

function hasValidSession(req) {
  const token = parseCookies(req).iconstore_session;
  if (!token) return false;
  const [exp, sig] = token.split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const expected = crypto.createHmac('sha256', getSessionSecret()).update(exp).digest('hex');
  return safeEqual(sig, expected);
}

function setSessionCookie(res) {
  res.setHeader(
    'Set-Cookie',
    `iconstore_session=${signSession()}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`
  );
}

function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', 'iconstore_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
}

// Simple in-memory brute-force protection: 10 failed logins / 15 min per IP
const failedLogins = new Map();
function loginBlocked(ip) {
  const rec = failedLogins.get(ip);
  if (!rec) return false;
  if (Date.now() - rec.first > 15 * 60 * 1000) {
    failedLogins.delete(ip);
    return false;
  }
  return rec.count >= 10;
}
function noteFailedLogin(ip) {
  const rec = failedLogins.get(ip);
  if (!rec || Date.now() - rec.first > 15 * 60 * 1000) failedLogins.set(ip, { count: 1, first: Date.now() });
  else rec.count++;
}

// Turns "192.168.1.50:3011" or "http://192.168.1.50:3011/" into "http://192.168.1.50:3011"
function normalizeBaseUrl(input) {
  let v = String(input || '').trim();
  if (!v) return '';
  if (!/^https?:\/\//i.test(v)) v = `http://${v}`;
  let u;
  try {
    u = new URL(v);
  } catch (e) {
    return null;
  }
  if (!u.hostname) return null;
  let out = `${u.protocol}//${u.host}${u.pathname}`.replace(/\/+$/, '');
  out = out.replace(/\/icons$/i, '');
  return out;
}

function requireAuth(req, res, next) {
  if (hasValidSession(req)) return next();
  const key = req.headers['x-admin-key'];
  if (ADMIN_KEY && key && safeEqual(key, ADMIN_KEY)) return next();
  return res.status(401).json({ error: 'Not logged in' });
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
}).single('file');

const app = express();
app.use(express.json());

// --- Public: icon files (dashboards load these without logging in) ---
app.use('/icons', express.static(ICONS_DIR, { maxAge: '365d', immutable: true }));

// --- Public: health + auth ---

app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

app.get('/api/auth/status', (req, res) => {
  res.json({ configured: passwordConfigured(), authed: hasValidSession(req) });
});

// First-run: set the initial password (only works while no password exists)
app.post('/api/auth/setup', (req, res) => {
  if (passwordConfigured()) return res.status(400).json({ error: 'Password is already set' });
  const pw = String((req.body && req.body.password) || '');
  if (pw.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
  const st = readSettings();
  st.passwordHash = hashPassword(pw);
  writeSettings(st);
  setSessionCookie(res);
  res.json({ ok: true });
});

app.post('/api/auth/login', (req, res) => {
  const ip = req.ip;
  if (loginBlocked(ip)) return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' });
  const pw = String((req.body && req.body.password) || '');
  if (!passwordConfigured() || !verifyPassword(pw)) {
    noteFailedLogin(ip);
    return res.status(401).json({ error: 'Wrong password' });
  }
  failedLogins.delete(ip);
  setSessionCookie(res);
  res.json({ ok: true });
});

app.post('/api/auth/logout', (req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

// --- Gate: everything below needs a login (UI pages redirect, API returns 401) ---
const LOGIN_ASSETS = ['/login.html', '/style.css', '/fonts.css', '/app-icon.png'];
app.use((req, res, next) => {
  if (hasValidSession(req)) return next();
  if (LOGIN_ASSETS.includes(req.path) || req.path.startsWith('/fonts/')) return next();
  if (req.headers['x-admin-key'] && req.path.startsWith('/api/')) return next(); // requireAuth checks the key
  if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Not logged in' });
  return res.redirect('/login.html');
});

// --- Settings ---

app.get('/api/settings', requireAuth, (req, res) => {
  const st = readSettings();
  res.json({ baseUrl: st.baseUrl || '', passwordFromEnv: !!APP_PASSWORD });
});

app.put('/api/settings', requireAuth, (req, res) => {
  const normalized = normalizeBaseUrl(req.body && req.body.baseUrl);
  if (normalized === null) return res.status(400).json({ error: 'That address is not valid. Example: 192.168.1.50:3011' });
  const st = readSettings();
  st.baseUrl = normalized;
  writeSettings(st);
  res.json({ baseUrl: st.baseUrl });
});

app.post('/api/settings/password', requireAuth, (req, res) => {
  if (APP_PASSWORD) return res.status(400).json({ error: 'Password is set by the APP_PASSWORD environment variable' });
  const { currentPassword, newPassword } = req.body || {};
  if (!verifyPassword(String(currentPassword || ''))) return res.status(401).json({ error: 'Current password is wrong' });
  if (String(newPassword || '').length < 6) return res.status(400).json({ error: 'New password must be at least 6 characters' });
  const st = readSettings();
  st.passwordHash = hashPassword(String(newPassword));
  st.sessionSecret = crypto.randomBytes(32).toString('hex'); // logs out every other session
  writeSettings(st);
  setSessionCookie(res);
  res.json({ ok: true });
});

// --- Icons API ---

app.get('/api/icons', requireAuth, (req, res) => {
  const db = readDB();
  const q = String(req.query.q || '').toLowerCase().trim();
  let icons = db.icons;
  if (q) {
    icons = icons.filter(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        i.filename.toLowerCase().includes(q) ||
        (i.tags || []).some((t) => t.includes(q))
    );
  }
  res.json({ icons, total: icons.length, baseUrl: readSettings().baseUrl || '' });
});

app.post('/api/icons', requireAuth, (req, res) => {
  upload(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message || 'Upload failed' });
    if (!req.file) return res.status(400).json({ error: 'No file provided (field name must be "file")' });

    const ext = (path.extname(req.file.originalname).slice(1) || 'png').toLowerCase();
    if (!ALLOWED_EXT.includes(ext)) {
      return res.status(400).json({ error: `Unsupported file type ".${ext}". Allowed: ${ALLOWED_EXT.join(', ')}` });
    }

    const rawName =
      (req.body.name && req.body.name.trim()) ||
      path.basename(req.file.originalname, path.extname(req.file.originalname));
    const slug = slugify(rawName);
    const filename = `${slug}_${randomSuffix(10)}.${ext}`;

    fs.writeFileSync(path.join(ICONS_DIR, filename), req.file.buffer);

    const tags = String(req.body.tags || '')
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);

    const entry = {
      id: crypto.randomUUID(),
      name: rawName.trim() || slug,
      filename,
      tags,
      size: req.file.buffer.length,
      uploadedAt: new Date().toISOString(),
    };

    const db = readDB();
    db.icons.unshift(entry);
    writeDB(db);

    res.status(201).json(entry);
  });
});

app.patch('/api/icons/:id', requireAuth, (req, res) => {
  const db = readDB();
  const item = db.icons.find((i) => i.id === req.params.id);
  if (!item) return res.status(404).json({ error: 'Icon not found' });

  if (typeof req.body.name === 'string' && req.body.name.trim()) item.name = req.body.name.trim();
  if (typeof req.body.tags === 'string') {
    item.tags = req.body.tags
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
  }

  writeDB(db);
  res.json(item);
});

app.delete('/api/icons/:id', requireAuth, (req, res) => {
  const db = readDB();
  const idx = db.icons.findIndex((i) => i.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Icon not found' });

  const [removed] = db.icons.splice(idx, 1);
  writeDB(db);
  fs.unlink(path.join(ICONS_DIR, removed.filename), () => {});
  res.json({ ok: true });
});

// --- Static files ---

// Frontend UI
app.use(express.static(path.join(__dirname, 'public')));

app.listen(PORT, () => {
  console.log(`Icon Store listening on port ${PORT}`);
  console.log(`Data directory: ${DATA_DIR}`);
  console.log(passwordConfigured() ? 'Login: ENABLED' : 'Login: no password yet - open the web UI to create one');
});
