// Birthday Surprise — server
// Express + a JSON file "database" + disk uploads. Single-admin auth with
// scrypt-hashed password and HMAC-signed bearer tokens.

import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
// Both can point at a persistent volume when deployed.
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
const DB_FILE = path.join(DATA_DIR, 'db.json');
const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || path.join(ROOT, 'uploads'));
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const ORPHAN_MAX_AGE_MS = 24 * 60 * 60 * 1000;

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

/* ------------------------------------------------------------------ */
/* Schema + validation                                                 */
/* ------------------------------------------------------------------ */

const COLOR_RE = /^#[0-9a-f]{6}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UPLOAD_URL_RE = /^\/uploads\/[\w.-]+$/;
const HTTPS_URL_RE = /^https:\/\/[^\s"'<>]+$/;

const SCRIPT_FONTS = ['Great Vibes', 'Dancing Script', 'Parisienne', 'Pinyon Script'];

// Sound effects the surprise page can play (must match EFFECTS in public/js/sfx.js).
const SOUND_EFFECTS = ['boom', 'whistle', 'cannon', 'pop', 'chime', 'whoosh'];
const EFFECT_SCHEMA = { on: ['bool'], volume: ['int', [0, 100]], file: ['url'] };

const SETTINGS_SCHEMA = {
  herName: ['str', 60],
  fromName: ['str', 60],
  birthdayDate: ['date'],
  age: ['int', [0, 120]],
  candles: ['int', [1, 24]],
  lockUntilBirthday: ['bool'],
  introLine: ['str', 140],
  headline: ['str', 80],
  subtitle: ['str', 240],
  heroImage: ['url'],
  heroShape: ['enum', ['circle', 'square']],
  letterTitle: ['str', 100],
  letter: ['str', 6000],
  memoriesTitle: ['str', 100],
  galleryTitle: ['str', 100],
  reasonsTitle: ['str', 100],
  wishesTitle: ['str', 100],
  cakeTitle: ['str', 100],
  closingLine: ['str', 300],
  music: ['url'],
  sounds: ['obj', {
    enabled: ['bool'],
    volume: ['int', [0, 100]],
    musicOn: ['bool'],
    musicVolume: ['int', [0, 100]],
    showToggle: ['bool'],
    effects: ['obj', Object.fromEntries(SOUND_EFFECTS.map((k) => [k, ['obj', EFFECT_SCHEMA]]))],
  }],
  scriptFont: ['enum', SCRIPT_FONTS],
  theme: ['obj', {
    preset: ['str', 30],
    background: ['color'],
    primary: ['color'],
    secondary: ['color'],
    accent: ['color'],
    text: ['color'],
  }],
  sections: ['obj', {
    letter: ['bool'],
    memories: ['bool'],
    gallery: ['bool'],
    reasons: ['bool'],
    wishes: ['bool'],
    cake: ['bool'],
  }],
};

// Each collection: field schema + which fields must be non-empty on save.
const COLLECTIONS = {
  memories: {
    schema: { title: ['str', 100], date: ['str', 40], description: ['str', 1200], image: ['url'] },
    required: ['title'],
  },
  gallery: {
    schema: { image: ['url'], caption: ['str', 160] },
    required: ['image'],
  },
  reasons: {
    schema: { title: ['str', 60], text: ['str', 300] },
    required: ['text'],
  },
  wishes: {
    schema: { name: ['str', 60], relation: ['str', 60], message: ['str', 1500], image: ['url'], color: ['color'] },
    required: ['name', 'message'],
  },
};

// Returns the cleaned value, or `undefined` when the input is invalid
// (the caller then keeps the previous value).
function cleanValue([type, opt], v) {
  switch (type) {
    case 'str':
      return typeof v === 'string' ? v.trim().slice(0, opt) : undefined;
    case 'url':
      if (v === '' || v === null) return '';
      return typeof v === 'string' && (UPLOAD_URL_RE.test(v) || HTTPS_URL_RE.test(v)) ? v.slice(0, 1000) : undefined;
    case 'color':
      return typeof v === 'string' && COLOR_RE.test(v) ? v.toLowerCase() : undefined;
    case 'date':
      return v === '' || (typeof v === 'string' && DATE_RE.test(v) && !Number.isNaN(Date.parse(v))) ? v : undefined;
    case 'bool':
      return typeof v === 'boolean' ? v : undefined;
    case 'int': {
      if (v === '' || v === null) return null;
      const n = Number.parseInt(v, 10);
      return Number.isFinite(n) ? Math.min(opt[1], Math.max(opt[0], n)) : undefined;
    }
    case 'enum':
      return opt.includes(v) ? v : undefined;
    case 'obj':
      return v && typeof v === 'object' && !Array.isArray(v) ? v : undefined;
    default:
      return undefined;
  }
}

function clean(schema, input, base = {}) {
  const out = { ...base };
  if (!input || typeof input !== 'object') return out;
  for (const [key, spec] of Object.entries(schema)) {
    if (!(key in input)) continue;
    const value = cleanValue(spec, input[key]);
    if (value === undefined) continue;
    out[key] = spec[0] === 'obj' ? clean(spec[1], value, base[key] || {}) : value;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Database                                                            */
/* ------------------------------------------------------------------ */

const id = () => crypto.randomBytes(8).toString('hex');
const now = () => new Date().toISOString();

function defaultData() {
  const item = (fields) => ({ id: id(), ...fields, createdAt: now(), updatedAt: now() });
  return {
    meta: { version: 1, secret: crypto.randomBytes(32).toString('hex') },
    auth: null,
    settings: {
      herName: 'My Love',
      fromName: 'Yours, always',
      birthdayDate: '',
      age: null,
      candles: 5,
      lockUntilBirthday: false,
      introLine: 'Someone has been planning a little surprise for you…',
      headline: 'Happy Birthday',
      subtitle: 'To the girl who makes every ordinary day feel like a celebration.',
      heroImage: '',
      heroShape: 'circle',
      letterTitle: 'A letter, just for you',
      letter:
        'Happy birthday, my love.\n\nI wanted to make something that could hold even a small part of how much you mean to me — so here it is, built line by line, memory by memory.\n\nThank you for your laugh, your patience, your terrible jokes and your beautiful heart. Every year with you is my favourite year so far.\n\nHere is to you — today, and every day after.',
      memoriesTitle: 'Our story so far',
      galleryTitle: 'Moments I keep replaying',
      reasonsTitle: 'Reasons I adore you',
      wishesTitle: 'Your birthday buddies have something to say',
      cakeTitle: 'Make a wish',
      closingLine: 'However many candles there are, I hope I get to be there for every single one.',
      music: '',
      sounds: {
        enabled: true,
        volume: 80,
        musicOn: true,
        musicVolume: 70,
        showToggle: true,
        effects: Object.fromEntries(SOUND_EFFECTS.map((k) => [k, { on: true, volume: k === 'whistle' ? 60 : 100, file: '' }])),
      },
      scriptFont: 'Great Vibes',
      theme: {
        preset: 'rose',
        background: '#14070f',
        primary: '#ff5c8a',
        secondary: '#ffb38a',
        accent: '#ffd36e',
        text: '#fff3f6',
      },
      sections: { letter: true, memories: true, gallery: true, reasons: true, wishes: true, cake: true },
    },
    memories: [
      item({ title: 'The day we met', date: 'The beginning', description: 'Replace this with the story of how it all started. Add a photo from the admin studio.', image: '' }),
      item({ title: 'Our first trip', date: 'A favourite', description: 'Every memory you add in the admin studio appears here as a 3D card.', image: '' }),
    ],
    gallery: [],
    reasons: [
      item({ title: 'Your laugh', text: 'It is my favourite sound in the whole world.' }),
      item({ title: 'Your kindness', text: 'You make everyone around you feel seen.' }),
      item({ title: 'Your strength', text: 'You carry so much and still shine.' }),
    ],
    wishes: [
      item({ name: 'Your best friend', relation: 'Bestie', message: 'Happy birthday! Add real messages from friends and family in the admin studio — each one becomes a balloon she can pop.', image: '', color: '#ff5c8a' }),
    ],
  };
}

function loadDb() {
  try {
    const raw = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    const base = defaultData();
    // Merge so newly added settings keys get defaults on older databases.
    return {
      ...base,
      ...raw,
      meta: { ...base.meta, ...raw.meta },
      settings: clean(SETTINGS_SCHEMA, raw.settings, base.settings),
    };
  } catch (err) {
    if (err.code !== 'ENOENT') {
      const backup = `${DB_FILE}.corrupt-${Date.now()}`;
      fs.copyFileSync(DB_FILE, backup);
      console.error(`Could not read ${DB_FILE} (${err.message}). Backed up to ${backup} and starting fresh.`);
    }
    return defaultData();
  }
}

const db = loadDb();

let writeChain = Promise.resolve();
function persist() {
  writeChain = writeChain
    .then(async () => {
      const tmp = `${DB_FILE}.tmp`;
      await fsp.writeFile(tmp, JSON.stringify(db, null, 2));
      await fsp.rename(tmp, DB_FILE);
    })
    .catch((err) => console.error('Failed to save database:', err));
  return writeChain;
}

/* ------------------------------------------------------------------ */
/* Auth                                                                */
/* ------------------------------------------------------------------ */

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(password) {
  if (!db.auth || typeof password !== 'string') return false;
  const expected = Buffer.from(db.auth.hash, 'hex');
  const actual = crypto.scryptSync(password, db.auth.salt, 64);
  return crypto.timingSafeEqual(expected, actual);
}

function setPassword(password, mustChange) {
  db.auth = { ...hashPassword(password), mustChange, version: (db.auth?.version || 0) + 1 };
}

// Password bootstrap: ADMIN_PASSWORD env always wins (useful for resets);
// otherwise a random one is generated on first run and printed once.
let bootPasswordNotice = '';
if (process.env.ADMIN_PASSWORD) {
  setPassword(process.env.ADMIN_PASSWORD, false);
  bootPasswordNotice = 'Admin password set from ADMIN_PASSWORD environment variable.';
} else if (!db.auth) {
  const generated = crypto.randomBytes(6).toString('base64url');
  setPassword(generated, true);
  bootPasswordNotice = `First run — your temporary admin password is:  ${generated}\n  (You will be asked to change it after logging in.)`;
}
await persist();

const sign = (payload) => crypto.createHmac('sha256', db.meta.secret).update(payload).digest('base64url');

function issueToken() {
  const payload = Buffer.from(JSON.stringify({ exp: Date.now() + TOKEN_TTL_MS, v: db.auth.version })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

function isValidToken(token) {
  if (typeof token !== 'string') return false;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return false;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return false;
  try {
    const { exp, v } = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return exp > Date.now() && v === db.auth.version;
  } catch {
    return false;
  }
}

const tokenFrom = (req) => (req.get('authorization') || '').replace(/^Bearer\s+/i, '');

function requireAuth(req, res, next) {
  if (isValidToken(tokenFrom(req))) return next();
  res.status(401).json({ error: 'Please log in again.' });
}

// Small in-memory limiter for login attempts.
const attempts = new Map();
function loginLimiter(req, res, next) {
  const key = req.ip;
  const entry = attempts.get(key);
  const t = Date.now();
  if (entry && entry.reset > t && entry.count >= 8) {
    const mins = Math.ceil((entry.reset - t) / 60000);
    return res.status(429).json({ error: `Too many attempts. Try again in ${mins} minute(s).` });
  }
  if (!entry || entry.reset <= t) attempts.set(key, { count: 0, reset: t + 15 * 60 * 1000 });
  next();
}

/* ------------------------------------------------------------------ */
/* Uploads                                                             */
/* ------------------------------------------------------------------ */

// SVG is deliberately excluded: it can carry script.
const ALLOWED_EXT = {
  '.jpg': 'image', '.jpeg': 'image', '.png': 'image', '.webp': 'image', '.gif': 'image', '.avif': 'image',
  '.mp3': 'audio', '.m4a': 'audio', '.ogg': 'audio', '.wav': 'audio', '.aac': 'audio',
};

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, `${Date.now().toString(36)}-${crypto.randomBytes(6).toString('hex')}${ext}`);
    },
  }),
  limits: { fileSize: 25 * 1024 * 1024, files: 30 },
  fileFilter: (_req, file, cb) => {
    const kind = ALLOWED_EXT[path.extname(file.originalname).toLowerCase()];
    cb(null, Boolean(kind && file.mimetype.startsWith(`${kind}/`)));
  },
});

// Every /uploads/... URL found anywhere inside a value (deeply).
function collectUploads(v, out = []) {
  if (typeof v === 'string' && UPLOAD_URL_RE.test(v)) out.push(v);
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => collectUploads(x, out));
  return out;
}

function referencedUploads() {
  return new Set(collectUploads([db.settings, ...Object.keys(COLLECTIONS).map((c) => db[c])]));
}

async function removeIfOrphan(...urls) {
  const refs = referencedUploads();
  for (const url of urls) {
    if (typeof url !== 'string' || !UPLOAD_URL_RE.test(url) || refs.has(url)) continue;
    await fsp.unlink(path.join(UPLOAD_DIR, path.basename(url))).catch(() => {});
  }
}

// Files uploaded but never saved (e.g. a cancelled form) are swept on boot.
async function sweepOrphans() {
  const refs = referencedUploads();
  for (const name of await fsp.readdir(UPLOAD_DIR)) {
    if (name.startsWith('.') || refs.has(`/uploads/${name}`)) continue;
    const full = path.join(UPLOAD_DIR, name);
    const { mtimeMs } = await fsp.stat(full);
    if (Date.now() - mtimeMs > ORPHAN_MAX_AGE_MS) await fsp.unlink(full).catch(() => {});
  }
}
sweepOrphans().catch((err) => console.warn('Orphan sweep skipped:', err.message));

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function lockInfo() {
  const { lockUntilBirthday, birthdayDate } = db.settings;
  if (!lockUntilBirthday || !birthdayDate) return { locked: false };
  const unlockAt = new Date(`${birthdayDate}T00:00:00`).getTime();
  return { locked: Date.now() < unlockAt, unlockAt };
}

const publicCollections = () =>
  Object.fromEntries(Object.keys(COLLECTIONS).map((c) => [c, db[c].map(({ createdAt, updatedAt, ...rest }) => rest)]));

/* ------------------------------------------------------------------ */
/* App                                                                 */
/* ------------------------------------------------------------------ */

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 'loopback');
app.use(express.json({ limit: '1mb' }));
app.use((_req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'same-origin');
  next();
});

// ---- public ----
app.get('/api/site', (req, res) => {
  const { locked, unlockAt } = lockInfo();
  const preview = isValidToken(tokenFrom(req));
  const { theme, herName, introLine, scriptFont, birthdayDate } = db.settings;
  if (locked && !preview) {
    // Before the big day: send only what the countdown screen needs.
    return res.json({ locked: true, unlockAt, settings: { theme, herName, introLine, scriptFont, birthdayDate } });
  }
  res.json({ locked: false, preview: preview && locked, unlockAt, settings: db.settings, ...publicCollections() });
});

// ---- auth ----
app.post('/api/auth/login', loginLimiter, (req, res) => {
  if (!verifyPassword(req.body?.password)) {
    attempts.get(req.ip).count += 1;
    return res.status(401).json({ error: 'That password is not right.' });
  }
  attempts.delete(req.ip);
  res.json({ token: issueToken(), mustChange: db.auth.mustChange });
});

app.post('/api/auth/password', requireAuth, (req, res) => {
  const { current, next } = req.body || {};
  if (!verifyPassword(current)) return res.status(400).json({ error: 'Current password is incorrect.' });
  if (typeof next !== 'string' || next.length < 8) return res.status(400).json({ error: 'New password must be at least 8 characters.' });
  setPassword(next, false);
  persist();
  res.json({ token: issueToken() });
});

// ---- admin data ----
app.get('/api/admin/data', requireAuth, (_req, res) => {
  res.json({ settings: db.settings, mustChange: db.auth.mustChange, lock: lockInfo(), ...Object.fromEntries(Object.keys(COLLECTIONS).map((c) => [c, db[c]])) });
});

app.put('/api/settings', requireAuth, async (req, res) => {
  const before = db.settings;
  db.settings = clean(SETTINGS_SCHEMA, req.body, db.settings);
  await persist();
  // Hero photo, song or custom sound clips that were replaced or removed.
  await removeIfOrphan(...collectUploads(before));
  res.json({ settings: db.settings });
});

// ---- generic collection CRUD ----
function collection(req, res) {
  const def = COLLECTIONS[req.params.col];
  if (!def) res.status(404).json({ error: 'Unknown collection.' });
  return def;
}

function missingRequired(def, item) {
  return def.required.filter((k) => !item[k]);
}

app.post('/api/c/:col', requireAuth, async (req, res) => {
  const def = collection(req, res);
  if (!def) return;
  const item = clean(def.schema, req.body, Object.fromEntries(Object.keys(def.schema).map((k) => [k, ''])));
  const missing = missingRequired(def, item);
  if (missing.length) return res.status(400).json({ error: `Please fill in: ${missing.join(', ')}.` });
  const record = { id: id(), ...item, createdAt: now(), updatedAt: now() };
  db[req.params.col].push(record);
  await persist();
  res.status(201).json(record);
});

app.put('/api/c/:col/order', requireAuth, async (req, res) => {
  const def = collection(req, res);
  if (!def) return;
  const list = db[req.params.col];
  const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
  if (ids.length !== list.length || !list.every((it) => ids.includes(it.id))) {
    return res.status(400).json({ error: 'Order must include every item exactly once.' });
  }
  db[req.params.col] = ids.map((i) => list.find((it) => it.id === i));
  await persist();
  res.json({ ok: true });
});

app.put('/api/c/:col/:id', requireAuth, async (req, res) => {
  const def = collection(req, res);
  if (!def) return;
  const list = db[req.params.col];
  const idx = list.findIndex((it) => it.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Item not found.' });
  const before = list[idx];
  const updated = { ...clean(def.schema, req.body, before), updatedAt: now() };
  const missing = missingRequired(def, updated);
  if (missing.length) return res.status(400).json({ error: `Please fill in: ${missing.join(', ')}.` });
  list[idx] = updated;
  await persist();
  await removeIfOrphan(before.image);
  res.json(updated);
});

app.delete('/api/c/:col/:id', requireAuth, async (req, res) => {
  const def = collection(req, res);
  if (!def) return;
  const list = db[req.params.col];
  const idx = list.findIndex((it) => it.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Item not found.' });
  const [removed] = list.splice(idx, 1);
  await persist();
  await removeIfOrphan(removed.image);
  res.json({ ok: true });
});

app.post('/api/upload', requireAuth, upload.array('files', 30), (req, res) => {
  if (!req.files?.length) {
    return res.status(400).json({ error: 'No supported file received. Use JPG, PNG, WEBP, GIF, AVIF, MP3, M4A, OGG, WAV or AAC.' });
  }
  res.json({ files: req.files.map((f) => ({ url: `/uploads/${f.filename}`, name: f.originalname, size: f.size })) });
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));

// ---- static ----
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '7d', immutable: true }));
app.use('/vendor/three', express.static(path.join(ROOT, 'node_modules/three'), { maxAge: '7d' }));
app.use('/vendor/confetti', express.static(path.join(ROOT, 'node_modules/canvas-confetti/dist'), { maxAge: '7d' }));
app.use('/vendor/cropper', express.static(path.join(ROOT, 'node_modules/cropperjs/dist'), { maxAge: '7d' }));
app.get('/admin', (_req, res) => res.sendFile(path.join(ROOT, 'public/admin.html')));
app.use(express.static(path.join(ROOT, 'public'), { extensions: ['html'] }));

// ---- errors ----
app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError) {
    const msg = err.code === 'LIMIT_FILE_SIZE' ? 'File is too large (max 25 MB).' : err.message;
    return res.status(400).json({ error: msg });
  }
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body.' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

app.listen(PORT, () => {
  console.log(`\n  Birthday surprise  →  http://localhost:${PORT}`);
  console.log(`  Admin studio       →  http://localhost:${PORT}/admin\n`);
  if (bootPasswordNotice) console.log(`  ${bootPasswordNotice}\n`);
});
