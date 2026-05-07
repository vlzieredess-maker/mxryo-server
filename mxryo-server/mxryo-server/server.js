const express  = require('express');
const crypto   = require('crypto');
const Database = require('better-sqlite3');
const path     = require('path');

const app = express();
const db  = new Database(path.join(__dirname, 'licenses.db'));

app.use(express.json());

// ─── CORS (permite peticiones desde la extensión de Chrome) ──────────────────
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// ─── Base de datos ────────────────────────────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS licenses (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    key         TEXT    UNIQUE NOT NULL,
    plan        TEXT    NOT NULL,
    created_at  INTEGER NOT NULL,
    expires_at  INTEGER NOT NULL,   -- Unix segundos, -1 = lifetime
    active      INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS admin_tokens (
    token TEXT UNIQUE NOT NULL
  );
`);

// ─── Token de admin (se genera la primera vez que arranca) ───────────────────
const existingToken = db.prepare('SELECT token FROM admin_tokens LIMIT 1').get();
let ADMIN_TOKEN;
if (existingToken) {
  ADMIN_TOKEN = existingToken.token;
} else {
  ADMIN_TOKEN = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO admin_tokens (token) VALUES (?)').run(ADMIN_TOKEN);
  console.log('\n========================================');
  console.log('  ADMIN TOKEN (guárdalo, no se repite):');
  console.log(' ', ADMIN_TOKEN);
  console.log('========================================\n');
}

// ─── Planes disponibles ───────────────────────────────────────────────────────
const PLANS = {
  '1day':     { seconds: 86_400,     label: '1 Día'   },
  '3days':    { seconds: 259_200,    label: '3 Días'  },
  '7days':    { seconds: 604_800,    label: '7 Días'  },
  '1month':   { seconds: 2_592_000,  label: '1 Mes'   },
  'lifetime': { seconds: -1,         label: 'Lifetime'},
};

// ─── Helpers ──────────────────────────────────────────────────────────────────
function generateKey() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const seg = () => Array.from({ length: 4 }, () =>
    chars[crypto.randomInt(chars.length)]
  ).join('');
  return `MXRYO-${seg()}-${seg()}-${seg()}-${seg()}`;
}

function requireAdmin(req, res, next) {
  const auth = req.headers['authorization'] || '';
  const token = auth.replace('Bearer ', '').trim();
  if (token !== ADMIN_TOKEN) return res.status(401).json({ error: 'Unauthorized' });
  next();
}

// ─── RUTA: Validar key (la llama la extensión) ────────────────────────────────
// POST /v1/license/validate   { key: "MXRYO-XXXX-XXXX-XXXX-XXXX" }
app.post('/v1/license/validate', (req, res) => {
  const { key } = req.body || {};
  if (!key || typeof key !== 'string') return res.json({ valid: false });

  const row = db.prepare('SELECT * FROM licenses WHERE key = ?').get(key.trim().toUpperCase());
  if (!row || !row.active) return res.json({ valid: false });

  const now = Math.floor(Date.now() / 1000);
  if (row.expires_at !== -1 && now > row.expires_at) return res.json({ valid: false });

  return res.json({ valid: true, expires_at: row.expires_at, plan: row.plan });
});

// ─── RUTA: Crear key (solo admin) ─────────────────────────────────────────────
// POST /admin/create   { plan: "7days" }
// Header: Authorization: Bearer <ADMIN_TOKEN>
app.post('/admin/create', requireAdmin, (req, res) => {
  const { plan } = req.body || {};
  if (!PLANS[plan]) {
    return res.status(400).json({
      error: `Plan inválido. Opciones: ${Object.keys(PLANS).join(', ')}`
    });
  }

  const key      = generateKey();
  const now      = Math.floor(Date.now() / 1000);
  const expires  = PLANS[plan].seconds === -1 ? -1 : now + PLANS[plan].seconds;

  db.prepare(`
    INSERT INTO licenses (key, plan, created_at, expires_at, active)
    VALUES (?, ?, ?, ?, 1)
  `).run(key, plan, now, expires);

  const expiresDate = expires === -1 ? 'Nunca (Lifetime)' :
    new Date(expires * 1000).toLocaleDateString('es-ES', {
      year: 'numeric', month: 'long', day: 'numeric'
    });

  return res.json({ ok: true, key, plan, expires_at: expires, expires_date: expiresDate });
});

// ─── RUTA: Ver todas las keys (solo admin) ────────────────────────────────────
// GET /admin/list
app.get('/admin/list', requireAdmin, (req, res) => {
  const rows = db.prepare('SELECT * FROM licenses ORDER BY id DESC').all();
  const now  = Math.floor(Date.now() / 1000);
  const list = rows.map(r => ({
    id:         r.id,
    key:        r.key,
    plan:       r.plan,
    active:     !!r.active,
    expired:    r.expires_at !== -1 && now > r.expires_at,
    expires_at: r.expires_at,
    expires_date: r.expires_at === -1 ? 'Lifetime' :
      new Date(r.expires_at * 1000).toLocaleDateString('es-ES')
  }));
  return res.json({ total: list.length, licenses: list });
});

// ─── RUTA: Revocar key (solo admin) ───────────────────────────────────────────
// POST /admin/revoke   { key: "MXRYO-XXXX-XXXX-XXXX-XXXX" }
app.post('/admin/revoke', requireAdmin, (req, res) => {
  const { key } = req.body || {};
  if (!key) return res.status(400).json({ error: 'Falta la key' });
  const r = db.prepare('UPDATE licenses SET active = 0 WHERE key = ?').run(key.trim().toUpperCase());
  if (r.changes === 0) return res.status(404).json({ error: 'Key no encontrada' });
  return res.json({ ok: true, revoked: key });
});

// ─── RUTA: Reactivar key (solo admin) ─────────────────────────────────────────
// POST /admin/activate   { key: "MXRYO-XXXX-XXXX-XXXX-XXXX" }
app.post('/admin/activate', requireAdmin, (req, res) => {
  const { key } = req.body || {};
  if (!key) return res.status(400).json({ error: 'Falta la key' });
  const r = db.prepare('UPDATE licenses SET active = 1 WHERE key = ?').run(key.trim().toUpperCase());
  if (r.changes === 0) return res.status(404).json({ error: 'Key no encontrada' });
  return res.json({ ok: true, activated: key });
});

// ─── RUTA: Extender expiración (solo admin) ───────────────────────────────────
// POST /admin/extend   { key: "MXRYO-...", plan: "7days" }
app.post('/admin/extend', requireAdmin, (req, res) => {
  const { key, plan } = req.body || {};
  if (!key || !PLANS[plan]) return res.status(400).json({ error: 'Faltan parámetros' });

  const row = db.prepare('SELECT * FROM licenses WHERE key = ?').get(key.trim().toUpperCase());
  if (!row) return res.status(404).json({ error: 'Key no encontrada' });

  const now     = Math.floor(Date.now() / 1000);
  const base    = (row.expires_at !== -1 && row.expires_at > now) ? row.expires_at : now;
  const expires = PLANS[plan].seconds === -1 ? -1 : base + PLANS[plan].seconds;

  db.prepare('UPDATE licenses SET expires_at = ?, plan = ? WHERE key = ?')
    .run(expires, plan, key.trim().toUpperCase());

  return res.json({ ok: true, key: row.key, new_expires_at: expires });
});

// ─── Health check ─────────────────────────────────────────────────────────────
app.get('/', (req, res) => res.json({ status: 'ok', service: 'Mxryo License API' }));

// ─── Start ────────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Mxryo License API corriendo en puerto ${PORT}`);
});
