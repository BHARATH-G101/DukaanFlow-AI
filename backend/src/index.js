import './env.js';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import compression from 'compression';
import seed from './seed.json' with { type: 'json' };
import { createStore } from './store.js';
import { snapshot, seedRows, emptyFinancials, inr, today, addDays, distanceKm } from './logic.js';
import { ask, brief, report, writeReminder, templateReminder, aiStatus, LANGS } from './ai.js';
import { signUp, signIn, activeStoreId, recoverAccount, changePassword, renewRecoveryCode, createOwner, updateOwner, ensureAdmins, publicUser, setSession, clearSession, requireUser, requireAdmin, forgetUser } from './auth.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4173);
const isProd = process.env.NODE_ENV === 'production';
const db = await createStore();
const app = express();

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(compression());
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Permissions-Policy': 'geolocation=(self), microphone=(self), camera=(self)',
    'Content-Security-Policy': [
      "default-src 'self'",
      "script-src 'self' https://unpkg.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://unpkg.com",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' data: blob: https://*.tile.openstreetmap.org",
      "connect-src 'self'",
      "frame-src 'none'",
      "base-uri 'self'",
      "form-action 'self'"
    ].join('; ')
  });
  next();
});
app.use(express.json({ limit: '1mb' }));

// ---------- helpers ----------
const fail = (status, message, extra = {}) => Object.assign(new Error(message), { status, extra });
const str = (v, label, { max = 120, required = true } = {}) => {
  const s = String(v ?? '').trim();
  if (required && !s) throw fail(400, `${label} is required.`);
  if (s.length > max) throw fail(400, `${label} must be ${max} characters or fewer.`);
  return s;
};
const num = (v, label, { min = 0, max = 1e9, int = false, required = true } = {}) => {
  if (v === undefined || v === null || String(v).trim() === '') {
    if (required) throw fail(400, `${label} is required.`);
    return null;
  }
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max || (int && !Number.isInteger(n))) {
    throw fail(400, `${label} must be ${int ? 'a whole number' : 'a number'} between ${min} and ${max.toLocaleString('en-IN')}.`);
  }
  return n;
};
const oneOf = (v, label, options) => {
  const s = String(v ?? '').trim().toLowerCase();
  if (!options.includes(s)) throw fail(400, `${label} must be one of: ${options.join(', ')}.`);
  return s;
};
const isoDate = (v, label, { required = true } = {}) => {
  const s = String(v ?? '').trim();
  if (!s) { if (required) throw fail(400, `${label} is required.`); return null; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) throw fail(400, `${label} must look like 2026-12-14.`);
  return s;
};
const now = () => new Date().toISOString();
const round2 = n => Math.round(n * 100) / 100;
const normName = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const CATEGORIES = ['sale', 'rent', 'salary', 'utilities', 'supplier', 'collection', 'wastage', 'other'];

// Per-store snapshot cache, invalidated on every write through this server.
const STORE_TABLES = ['suppliers', 'products', 'supplier_prices', 'batches', 'customers', 'orders', 'reminders', 'transactions', 'import_history', 'archives'];
const cache = new Map();
const versions = new Map();
function invalidate(...storeIds) {
  for (const id of storeIds) {
    cache.delete(id);
    versions.set(id, (versions.get(id) || 0) + 1);
  }
}
async function storeBrief(id) {
  const [s] = await db.select('stores', { id });
  return s ? { id: s.id, name: s.name, city: s.city, address: s.address, phone: s.phone || '', lat: s.lat, lng: s.lng, is_demo: Boolean(s.is_demo) } : { id, name: 'Unknown shop' };
}
async function loadNetwork(storeId) {
  const [outgoing, incoming] = await Promise.all([db.select('shop_requests', { from_store_id: storeId }), db.select('shop_requests', { to_store_id: storeId })]);
  const ids = [...new Set([...outgoing.map(r => r.to_store_id), ...incoming.map(r => r.from_store_id)])];
  const shops = Object.fromEntries(await Promise.all(ids.map(async id => [id, await storeBrief(id)])));
  const sort = list => list.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  return {
    outgoing: sort(outgoing.map(r => ({ ...r, to_store_name: shops[r.to_store_id]?.name, to_store_phone: shops[r.to_store_id]?.phone, to_store_city: shops[r.to_store_id]?.address || shops[r.to_store_id]?.city, to_is_demo: shops[r.to_store_id]?.is_demo }))),
    incoming: sort(incoming.map(r => ({ ...r, from_store_name: shops[r.from_store_id]?.name, from_store_phone: shops[r.from_store_id]?.phone, from_store_city: shops[r.from_store_id]?.address || shops[r.from_store_id]?.city })))
  };
}
async function loadRaw(storeId) {
  const since = addDays(today(), -190);
  const [[store], sales, network, allProducts, ...rows] = await Promise.all([
    db.select('stores', { id: storeId }),
    db.select('sales', { store_id: storeId }, { gte: { date: since } }),
    loadNetwork(storeId),
    db.select('products', { store_id: storeId }, { archived: true }),
    ...STORE_TABLES.map(t => db.select(t, { store_id: storeId }))
  ]);
  if (!store) throw fail(404, 'Store not found.');
  // Removed products keep their names in old orders and reports.
  const raw = { store, sales, network, removed_products: allProducts.filter(p => p.deleted_at) };
  STORE_TABLES.forEach((t, i) => { raw[t] = rows[i]; });
  return raw;
}
async function loadSnapshot(storeId) {
  const hit = cache.get(storeId);
  if (hit && Date.now() - hit.at < 20_000) return hit.snap;
  const snap = snapshot(await loadRaw(storeId));
  cache.set(storeId, { at: Date.now(), snap });
  return snap;
}
async function owned(table, id, storeId) {
  const [row] = await db.select(table, { id: String(id), store_id: storeId });
  if (!row) throw fail(404, 'That record was not found in your store.');
  return row;
}
async function moveCash(storeId, delta) {
  const [store] = await db.select('stores', { id: storeId });
  return db.update('stores', storeId, { cash_available: round2((Number(store.cash_available) || 0) + delta) });
}
async function respond(res, storeId, extra = {}, status = 200) {
  invalidate(storeId);
  res.status(status).json({ ...extra, snapshot: await loadSnapshot(storeId) });
}
// Take units out of a product's batches, soonest expiry first.
async function consumeBatches(storeId, productId, qty) {
  const batches = (await db.select('batches', { store_id: storeId, product_id: productId }))
    .filter(b => Number(b.quantity) > 0)
    .sort((a, b) => String(a.expiry_date || '9999').localeCompare(String(b.expiry_date || '9999')));
  let left = qty;
  for (const b of batches) {
    if (left <= 0) break;
    const take = Math.min(left, Number(b.quantity));
    await db.update('batches', b.id, { quantity: Number(b.quantity) - take });
    left -= take;
  }
}

// Simple per-user rate limit for AI routes (protects your Groq / Gemini quota).
const hits = new Map();
function aiLimit(req, res, next) {
  const key = req.user?.id || req.ip;
  const t = Date.now();
  const h = hits.get(key) || { n: 0, reset: t + 60_000 };
  if (t > h.reset) { h.n = 0; h.reset = t + 60_000; }
  h.n += 1;
  hits.set(key, h);
  if (h.n > 20) return res.status(429).json({ error: 'Too many AI requests. Wait a minute and try again.' });
  next();
}

// The app only takes data when it can keep it. A hosted server's disk is wiped on every
// deploy and restart, so in production the local file is refused: Supabase must be connected.
let ready = null;
function databaseReady() {
  ready ||= (async () => {
    if (db.kind === 'local' && isProd && process.env.ALLOW_LOCAL_STORAGE !== 'true') {
      throw fail(503, 'No permanent database is connected, so nothing could be saved safely. Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in your host\'s environment settings, then redeploy.', { code: 'DATABASE' });
    }
    await db.verify();
    await ensureAdmins(db).catch(e => console.error('[auth] Admin account not created:', e.message));
    await ensureDemoNetwork().catch(e => console.warn('[demo network]', e.message));
  })().catch(e => { ready = null; throw e; }); // try again on the next request
  return ready;
}

const auth = requireUser(db);
// Every shop request acts on the signed-in person's own shop, and only that one.
async function withStore(req, res, next) {
  const storeId = activeStoreId(req.user);
  if (!storeId) return res.status(409).json({ error: 'Set up your store first.', code: 'NO_STORE' });
  const [store] = await db.select('stores', { id: storeId });
  if (!store) return res.status(404).json({ error: 'Store not found.', code: 'NO_STORE' });
  req.store = store;
  next();
}

const api = express.Router();

// ---------- public ----------
api.get('/health', (req, res) => res.json({ ok: true, storage: db.kind, ai: aiStatus() }));
api.get('/config', (req, res) => res.json({ ai: aiStatus(), storage: db.kind, languages: LANGS }));
api.use(async (req, res, next) => { await databaseReady(); next(); });

const startSession = (res, { user, recoveryCode }, status = 200) => {
  forgetUser(user.id);
  setSession(res, user);
  res.status(status).json({ user: publicUser(user), ...(recoveryCode ? { recovery_code: recoveryCode } : {}) });
};
// Opens the account's demo shop, creating it the first time. It stays on until it is turned off in settings.
async function openDemo(user) {
  if (user.role === 'admin') return user; // admins work on the admin page
  if (!user.demo_store_id) {
    await createShop(user, { name: 'Sri Lakshmi Stores (demo)', owner_name: user.name, city: 'Bengaluru', address: '8th Cross, Malleswaram', lat: 12.9988, lng: 77.5713, is_trial: true }, true, 'demo_store_id');
  }
  return db.update('users', user.id, { use_demo: true });
}
// The tick box turns demo data on. Leaving it empty never turns it off: that is done in settings.
const withDemo = async (user, body) => (body?.use_demo && !user.must_change_password ? openDemo(user) : user);

api.post('/auth/signup', async (req, res) => {
  const { user, recoveryCode } = await signUp(db, req.body || {}, req.ip);
  startSession(res, { user: await withDemo(user, req.body), recoveryCode }, 201);
});
api.post('/auth/login', async (req, res) => startSession(res, { user: await withDemo(await signIn(db, req.body || {}, req.ip), req.body) }));
api.post('/auth/recover', async (req, res) => startSession(res, await recoverAccount(db, req.body || {}, req.ip)));
api.post('/auth/logout', (req, res) => { clearSession(res); res.json({ ok: true }); });

// ---------- signed-in ----------
api.get('/me', auth, async (req, res) => {
  const storeId = activeStoreId(req.user);
  const [store] = storeId ? await db.select('stores', { id: storeId }) : [];
  res.json({ user: publicUser(req.user), store: store || null });
});
api.post('/account/password', auth, async (req, res) => startSession(res, { user: await changePassword(db, req.user, req.body || {}, req.ip) }));
// Switches between the account's own shop and its demo shop.
api.post('/account/demo', auth, async (req, res) => {
  const user = req.body?.on ? await openDemo(req.user) : await db.update('users', req.user.id, { use_demo: false });
  forgetUser(user.id);
  res.json({ user: publicUser(user) });
});
api.post('/account/recovery-code', auth, async (req, res) => res.json({ recovery_code: await renewRecoveryCode(db, req.user, req.body || {}, req.ip) }));

const storeFields = body => {
  const out = {};
  if ('name' in body) out.name = str(body.name, 'Store name', { max: 80 });
  if ('owner_name' in body) out.owner_name = str(body.owner_name, 'Owner name', { max: 60, required: false });
  if ('phone' in body) out.phone = str(body.phone, 'Phone', { max: 20, required: false });
  if ('upi_id' in body) out.upi_id = str(body.upi_id, 'UPI ID', { max: 60, required: false });
  if ('address' in body) out.address = str(body.address, 'Address', { max: 240, required: false });
  if ('city' in body) out.city = str(body.city, 'City', { max: 60, required: false });
  if ('category' in body) out.category = str(body.category, 'Category', { max: 60, required: false });
  if ('language' in body) out.language = oneOf(body.language, 'Language', Object.keys(LANGS));
  if ('lat' in body) out.lat = num(body.lat, 'Latitude', { min: -90, max: 90, required: false });
  if ('lng' in body) out.lng = num(body.lng, 'Longitude', { min: -180, max: 180, required: false });
  if ('network_opt_in' in body) out.network_opt_in = Boolean(body.network_opt_in);
  for (const k of ['cash_available', 'upcoming_expenses', 'operating_buffer']) {
    if (k in body) out[k] = num(body[k], k.replaceAll('_', ' '), { max: 1e10 });
  }
  return out;
};

const SEED_TABLES = ['suppliers', 'products', 'batches', 'sales', 'supplier_prices', 'customers', 'orders', 'transactions'];
async function fillStore(storeId, withSample) {
  if (!withSample) return emptyFinancials();
  const rows = seedRows(seed, storeId);
  for (const t of SEED_TABLES) await db.insert(t, rows[t]);
  return rows.store;
}

// Neighbour shops so the shop network has someone to ask in a demo.
async function ensureDemoNetwork() {
  const existing = await db.select('stores', { is_demo: true });
  if (existing.length) return;
  const byId = Object.fromEntries(seed.products.map(p => [p.id, p]));
  for (const shop of seed.network_shops) {
    const storeId = randomUUID();
    const { products, ...info } = shop;
    await db.insert('stores', { id: storeId, owner_id: null, created_at: now(), language: 'en', category: 'Kirana / General store', phone: '', is_demo: true, network_opt_in: true, ...emptyFinancials(), ...info });
    await db.insert('products', products.map(([pid, stock, daily]) => {
      const { batches, ...p } = byId[pid];
      return { ...p, id: randomUUID(), store_id: storeId, supplier_id: null, stock, daily_sales: daily, image_url: null, created_at: now() };
    }));
  }
  console.log('Created demo neighbour shops for the shop network.');
}

async function createShop(user, fields, sample, slot = 'store_id') {
  const id = randomUUID();
  await db.insert('stores', { id, owner_id: user.id, created_at: now(), language: 'en', is_demo: false, is_trial: false, network_opt_in: true, ...emptyFinancials(), ...fields });
  await db.update('stores', id, await fillStore(id, sample));
  await db.update('users', user.id, { [slot]: id });
  forgetUser(user.id);
  return id;
}

api.post('/stores', auth, async (req, res) => {
  if (req.user.store_id) return res.status(409).json({ error: 'You already have a store.' });
  const fields = storeFields(req.body);
  if (!fields.name) throw fail(400, 'Store name is required.');
  const id = await createShop(req.user, fields, Boolean(req.body.sample));
  res.status(201).json({ snapshot: await loadSnapshot(id) });
});

const s = express.Router();
s.use(auth, withStore);

s.get('/snapshot', async (req, res) => res.json(await loadSnapshot(req.store.id)));

s.patch('/store', async (req, res) => {
  await db.update('stores', req.store.id, storeFields(req.body));
  await respond(res, req.store.id, { message: 'Shop details saved.' });
});

s.post('/store/reset', async (req, res) => {
  await archiveShopData(req.store, 'Shop data before a fresh start');
  const financials = await fillStore(req.store.id, req.body.sample !== false);
  await db.update('stores', req.store.id, financials);
  await respond(res, req.store.id, { message: 'Done. Your earlier data is kept under Removed items.' });
});

// ---------- archive: removed things are kept and can be brought back ----------
const SHOP_DATA = ['suppliers', 'products', 'supplier_prices', 'batches', 'sales', 'customers', 'orders', 'reminders', 'transactions', 'import_history'];
async function archive(storeId, kind, label, targets, data = {}) {
  const id = randomUUID();
  await db.insert('archives', { id, store_id: storeId, kind, label, data, created_at: now(), restored_at: null });
  for (const [table, match] of targets) await db.archiveWhere(table, { store_id: storeId, ...match }, id);
}
const archiveShopData = (store, label) => archive(store.id, 'shop', label, SHOP_DATA.map(t => [t, {}]),
  { cash_available: store.cash_available, upcoming_expenses: store.upcoming_expenses, operating_buffer: store.operating_buffer });

s.post('/archives/:id/restore', async (req, res) => {
  const a = await owned('archives', req.params.id, req.store.id);
  if (a.restored_at) throw fail(400, 'This was already brought back.');
  if (a.kind === 'shop') {
    await archiveShopData(req.store, 'Shop data before bringing back an earlier copy');
    await db.update('stores', req.store.id, a.data);
  }
  for (const t of SHOP_DATA) await db.restoreArchive(t, a.id);
  await db.update('archives', a.id, { restored_at: now() });
  await respond(res, req.store.id, { message: `${a.label} is back.` });
});

// Everything stored for this shop, removed items included, as one file the owner can keep.
s.get('/backup', async (req, res) => {
  const tables = [...SHOP_DATA, 'archives'];
  const rows = await Promise.all(tables.map(t => db.select(t, { store_id: req.store.id }, { archived: true })));
  const [asked, received] = await Promise.all([db.select('shop_requests', { from_store_id: req.store.id }), db.select('shop_requests', { to_store_id: req.store.id })]);
  res.json({ app: 'DukaanFlow', exported_at: now(), store: req.store, ...Object.fromEntries(tables.map((t, i) => [t, rows[i]])), shop_requests: [...asked, ...received] });
});

// ---------- products ----------
const imageField = v => {
  const sv = String(v ?? '').trim();
  if (!sv) return null;
  if (sv.length > 400_000) throw fail(400, 'That image is too large. Use one under 300 KB.');
  if (/^art:[a-z0-9-]{3,40}$/.test(sv)) return sv; // a built-in picture
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(sv) && !/^https:\/\/[^\s"'<>]+$/.test(sv)) throw fail(400, 'Use a JPEG, PNG or WebP image.');
  return sv;
};
const productFields = (b, partial) => {
  const o = {};
  const want = k => !partial || k in b;
  if (want('name')) o.name = str(b.name, 'Product name', { max: 80 });
  if (want('brand')) o.brand = str(b.brand, 'Brand', { max: 40, required: false });
  if (want('unit')) o.unit = str(b.unit, 'Pack size', { max: 30, required: false });
  if (want('category')) o.category = str(b.category, 'Category', { max: 40, required: false }) || 'General';
  if (want('barcode')) o.barcode = str(b.barcode, 'Barcode', { max: 20, required: false });
  if (want('description')) o.description = str(b.description, 'Description', { max: 600, required: false });
  if (want('stock')) o.stock = num(b.stock, 'Stock', { int: true, max: 1e6 });
  if (want('daily_sales')) o.daily_sales = num(b.daily_sales ?? 0, 'Daily sales', { max: 1e5 });
  if (want('unit_cost')) o.unit_cost = num(b.unit_cost, 'Cost price', { max: 1e7 });
  if (want('selling_price')) o.selling_price = num(b.selling_price, 'Selling price', { max: 1e7 });
  if (want('mrp')) o.mrp = num(b.mrp, 'MRP', { max: 1e7, required: false });
  if (want('target_days')) o.target_days = num(b.target_days ?? 7, 'Days to stock for', { int: true, min: 1, max: 90 });
  if (want('supplier_id')) o.supplier_id = b.supplier_id ? String(b.supplier_id) : null;
  if ('image_url' in b) o.image_url = imageField(b.image_url);
  if (o.mrp == null && !partial) o.mrp = o.selling_price;
  return o;
};
s.post('/products', async (req, res) => {
  const fields = productFields(req.body, false);
  if (fields.supplier_id) await owned('suppliers', fields.supplier_id, req.store.id);
  const id = randomUUID();
  await db.insert('products', { id, store_id: req.store.id, created_at: now(), ...fields });
  const expiry = isoDate(req.body.expiry_date, 'Expiry date', { required: false });
  if (fields.stock > 0) await db.insert('batches', { id: randomUUID(), store_id: req.store.id, product_id: id, quantity: fields.stock, expiry_date: expiry, received_at: today(), created_at: now() });
  await respond(res, req.store.id, { message: `${fields.name} added.`, id }, 201);
});
s.patch('/products/:id', async (req, res) => {
  const p = await owned('products', req.params.id, req.store.id);
  const fields = productFields(req.body, true);
  if (fields.supplier_id) await owned('suppliers', fields.supplier_id, req.store.id);
  await db.update('products', p.id, fields);
  // Keep batches in step with a manual stock correction.
  if ('stock' in fields && fields.stock !== Number(p.stock)) {
    const diff = fields.stock - Number(p.stock);
    if (diff < 0) await consumeBatches(req.store.id, p.id, -diff);
    else await db.insert('batches', { id: randomUUID(), store_id: req.store.id, product_id: p.id, quantity: diff, expiry_date: null, received_at: today(), created_at: now() });
  }
  await respond(res, req.store.id, { message: 'Product saved.' });
});
s.delete('/products/:id', async (req, res) => {
  const p = await owned('products', req.params.id, req.store.id);
  await archive(req.store.id, 'product', p.name, [['products', { id: p.id }], ['batches', { product_id: p.id }]]);
  await respond(res, req.store.id, { message: `${p.name} moved to Removed items.` });
});
// Add stock with an expiry date (a new batch).
s.post('/products/:id/batches', async (req, res) => {
  const p = await owned('products', req.params.id, req.store.id);
  const quantity = num(req.body.quantity, 'Quantity', { int: true, min: 1, max: 1e6 });
  const expiry = isoDate(req.body.expiry_date, 'Expiry date', { required: false });
  await db.insert('batches', { id: randomUUID(), store_id: req.store.id, product_id: p.id, quantity, expiry_date: expiry, received_at: today(), created_at: now() });
  await db.update('products', p.id, { stock: Number(p.stock) + quantity });
  await respond(res, req.store.id, { message: `${quantity} × ${p.name} added to stock.` });
});
// Remove expired or damaged units; the loss shows in profit & loss as wastage.
s.post('/products/:id/writeoff', async (req, res) => {
  const p = await owned('products', req.params.id, req.store.id);
  let quantity;
  if (req.body.batch_id) {
    const b = await owned('batches', req.body.batch_id, req.store.id);
    quantity = Math.min(Number(b.quantity), Number(p.stock));
    await db.update('batches', b.id, { quantity: Number(b.quantity) - quantity });
  } else {
    quantity = num(req.body.quantity, 'Quantity', { int: true, min: 1, max: Number(p.stock) });
    await consumeBatches(req.store.id, p.id, quantity);
  }
  if (quantity <= 0) throw fail(400, 'Nothing to write off.');
  await db.update('products', p.id, { stock: Math.max(0, Number(p.stock) - quantity) });
  const amount = round2(quantity * Number(p.unit_cost));
  await db.insert('transactions', { id: randomUUID(), store_id: req.store.id, created_at: now(), date: today(), description: `Wrote off ${quantity} × ${p.name}${req.body.reason ? ` (${str(req.body.reason, 'Reason', { max: 60 })})` : ''}`, amount, type: 'expense', channel: 'cash', category: 'wastage' });
  await respond(res, req.store.id, { message: `${quantity} × ${p.name} written off (${inr(amount)} loss).` });
});

// ---------- sales (billing) ----------
s.post('/sales', async (req, res) => {
  const items = Array.isArray(req.body.items) ? req.body.items : [];
  if (!items.length || items.length > 200) throw fail(400, 'Add at least one item to the bill.');
  const payment = oneOf(req.body.payment || 'cash', 'Payment', ['cash', 'upi', 'credit']);
  const products = Object.fromEntries((await db.select('products', { store_id: req.store.id })).map(p => [p.id, p]));
  const lines = new Map();
  for (const it of items) {
    const p = products[it.product_id];
    if (!p) throw fail(404, 'An item on this bill is no longer in your stock list.');
    const qty = num(it.qty, `Quantity of ${p.name}`, { int: true, min: 1, max: 10000 });
    lines.set(p.id, (lines.get(p.id) || 0) + qty);
  }
  const saleItems = [];
  for (const [pid, qty] of lines) {
    const p = products[pid];
    if (qty > Number(p.stock)) throw fail(409, `Only ${p.stock} × ${p.name} in stock. Update the stock count if this is wrong.`);
    saleItems.push({ product_id: pid, name: p.name, qty, price: Number(p.selling_price), cost: Number(p.unit_cost) });
  }
  const discount = num(req.body.discount ?? 0, 'Discount', { max: 1e7 });
  const gross = round2(saleItems.reduce((t, i) => t + i.qty * i.price, 0));
  if (discount > gross) throw fail(400, 'The discount is bigger than the bill.');
  const total = round2(gross - discount);
  let customer = null;
  if (payment === 'credit') {
    if (!req.body.customer_id) throw fail(400, 'Pick the customer to add this bill to their khata.');
    customer = await owned('customers', req.body.customer_id, req.store.id);
  }
  for (const it of saleItems) {
    await db.update('products', it.product_id, { stock: Number(products[it.product_id].stock) - it.qty });
    await consumeBatches(req.store.id, it.product_id, it.qty);
  }
  const sale = {
    id: randomUUID(), store_id: req.store.id, date: today(), created_at: now(), items: saleItems, discount,
    total, cost_total: round2(saleItems.reduce((t, i) => t + i.qty * i.cost, 0)),
    upi_amount: payment === 'upi' ? total : 0, cash_amount: payment === 'cash' ? total : 0, credit_amount: payment === 'credit' ? total : 0,
    customer_id: customer?.id || null, summary: false, note: customer ? `Khata: ${customer.name}` : ''
  };
  await db.insert('sales', sale);
  if (customer) {
    await db.update('customers', customer.id, {
      balance: round2(Number(customer.balance) + total), total_purchases: round2(Number(customer.total_purchases) + total),
      credit_since: Number(customer.balance) > 0 && customer.credit_since ? customer.credit_since : today()
    });
  } else {
    await moveCash(req.store.id, total);
  }
  await respond(res, req.store.id, { message: `Bill of ${inr(total)} saved${customer ? ` to ${customer.name}'s khata` : ''}.`, sale }, 201);
});

// ---------- orders: draft -> placed (adds supplier due) -> received (adds stock + batch) ----------
s.post('/orders', async (req, res) => {
  const product = await owned('products', req.body.product_id, req.store.id);
  const supplierId = req.body.supplier_id || product.supplier_id;
  if (!supplierId) throw fail(400, 'Pick a supplier for this product first.');
  await owned('suppliers', supplierId, req.store.id);
  const quantity = num(req.body.quantity, 'Quantity', { int: true, min: 1, max: 100000 });
  const [offer] = supplierId !== product.supplier_id ? await db.select('supplier_prices', { store_id: req.store.id, product_id: product.id, supplier_id: supplierId }) : [];
  const unitCost = Number(offer?.unit_price ?? product.unit_cost);
  const total = Math.round(quantity * unitCost);
  const snap = await loadSnapshot(req.store.id);
  if (total > snap.metrics.safe_to_spend && !req.body.override) {
    throw fail(409, `This ${inr(total)} order is more than the ${inr(snap.metrics.safe_to_spend)} that is safe to spend today.`, { code: 'OVER_BUDGET' });
  }
  await db.insert('orders', { id: randomUUID(), store_id: req.store.id, product_id: product.id, supplier_id: supplierId, quantity, unit_cost: unitCost, total, status: 'draft', created_at: now() });
  await respond(res, req.store.id, { message: `Draft order for ${quantity} × ${product.name} saved.` }, 201);
});

async function placeOrder(order, storeId) {
  const sup = await owned('suppliers', order.supplier_id, storeId);
  await db.update('suppliers', sup.id, { amount_due: round2((Number(sup.amount_due) || 0) + Number(order.total)), due_date: sup.amount_due > 0 && sup.due_date ? sup.due_date : addDays(today(), 7) });
  await db.update('orders', order.id, { status: 'placed', placed_at: now() });
  return sup;
}
function poMessage(store, supplier, lines) {
  const total = lines.reduce((t, l) => t + l.total, 0);
  return `Namaste ${supplier.contact && supplier.contact !== 'Self-pickup' ? supplier.contact : supplier.name}, order from ${store.name}${store.address ? `, ${store.address}` : ''}:\n${lines.map((l, i) => `${i + 1}. ${l.name}${l.unit ? ` (${l.unit})` : ''} × ${l.quantity}`).join('\n')}\nEstimated total: ${inr(total)}. Please confirm delivery. Thank you!`;
}

s.post('/orders/:id/advance', async (req, res) => {
  const order = await owned('orders', req.params.id, req.store.id);
  if (order.status === 'draft') {
    const sup = await placeOrder(order, req.store.id);
    return respond(res, req.store.id, { message: `Order placed. ${inr(order.total)} added to ${sup.name}'s dues.` });
  }
  if (order.status === 'placed') {
    const [product] = await db.select('products', { id: order.product_id, store_id: req.store.id });
    const received = num(req.body.quantity ?? order.quantity, 'Received quantity', { int: true, min: 0, max: 100000 });
    if (product) {
      await db.update('products', product.id, { stock: (Number(product.stock) || 0) + received });
      if (received > 0) await db.insert('batches', { id: randomUUID(), store_id: req.store.id, product_id: product.id, quantity: received, expiry_date: isoDate(req.body.expiry_date, 'Expiry date', { required: false }), received_at: today(), created_at: now() });
    }
    await db.update('orders', order.id, { status: 'received', received_at: now(), received_quantity: received });
    return respond(res, req.store.id, { message: `Received. Stock went up by ${received}.` });
  }
  throw fail(400, 'This order is already closed.');
});
s.post('/orders/:id/cancel', async (req, res) => {
  const order = await owned('orders', req.params.id, req.store.id);
  if (!['draft', 'placed'].includes(order.status)) throw fail(400, 'Only draft or placed orders can be cancelled.');
  if (order.status === 'placed') {
    const [supplier] = await db.select('suppliers', { id: order.supplier_id, store_id: req.store.id });
    if (supplier) await db.update('suppliers', supplier.id, { amount_due: Math.max(0, round2((Number(supplier.amount_due) || 0) - Number(order.total))) });
  }
  await db.update('orders', order.id, { status: 'cancelled' });
  await respond(res, req.store.id, { message: 'Order cancelled.' });
});
// Message for a placed order, to send to the seller again.
s.get('/orders/:id/message', async (req, res) => {
  const order = await owned('orders', req.params.id, req.store.id);
  const sup = await owned('suppliers', order.supplier_id, req.store.id);
  const lines = (await db.select('orders', { store_id: req.store.id, po_id: order.po_id || '__none__' }));
  const list = (lines.length ? lines : [order]);
  const products = Object.fromEntries((await db.select('products', { store_id: req.store.id })).map(p => [p.id, p]));
  res.json({ phone: sup.phone || '', message: poMessage(req.store, sup, list.map(o => ({ name: products[o.product_id]?.name || 'Item', unit: products[o.product_id]?.unit, quantity: o.quantity, total: Number(o.total) }))) });
});

// Cart checkout: one purchase order per seller, placed with the seller.
s.post('/purchase', async (req, res) => {
  const items = Array.isArray(req.body.items) ? req.body.items : [];
  if (!items.length || items.length > 200) throw fail(400, 'Your cart is empty.');
  const products = Object.fromEntries((await db.select('products', { store_id: req.store.id })).map(p => [p.id, p]));
  const suppliers = Object.fromEntries((await db.select('suppliers', { store_id: req.store.id })).map(x => [x.id, x]));
  const prices = await db.select('supplier_prices', { store_id: req.store.id });
  const groups = new Map();
  for (const it of items) {
    const p = products[it.product_id];
    if (!p) throw fail(404, 'An item in your cart is no longer in your stock list.');
    const supplierId = it.supplier_id || p.supplier_id;
    const sup = suppliers[supplierId];
    if (!sup) throw fail(400, `Pick a seller for ${p.name}.`);
    const quantity = num(it.quantity, `Quantity of ${p.name}`, { int: true, min: 1, max: 100000 });
    const unitCost = supplierId === p.supplier_id ? Number(p.unit_cost) : Number(prices.find(x => x.product_id === p.id && x.supplier_id === supplierId)?.unit_price ?? p.unit_cost);
    if (!groups.has(supplierId)) groups.set(supplierId, []);
    groups.get(supplierId).push({ product: p, quantity, unitCost, total: Math.round(quantity * unitCost) });
  }
  const grand = [...groups.values()].flat().reduce((t, l) => t + l.total, 0);
  const snap = await loadSnapshot(req.store.id);
  if (grand > snap.metrics.safe_to_spend && !req.body.override) {
    throw fail(409, `This cart is ${inr(grand)}, which is ${inr(grand - snap.metrics.safe_to_spend)} more than is safe to spend today (${inr(snap.metrics.safe_to_spend)}).`, { code: 'OVER_BUDGET' });
  }
  const pos = [];
  for (const [supplierId, lines] of groups) {
    const poId = randomUUID();
    const sup = suppliers[supplierId];
    for (const l of lines) {
      const order = { id: randomUUID(), store_id: req.store.id, product_id: l.product.id, supplier_id: supplierId, quantity: l.quantity, unit_cost: l.unitCost, total: l.total, status: 'draft', po_id: poId, created_at: now() };
      await db.insert('orders', order);
      await placeOrder(order, req.store.id);
    }
    pos.push({
      po_id: poId, supplier_id: supplierId, supplier_name: sup.name, phone: sup.phone || '',
      total: lines.reduce((t, l) => t + l.total, 0), items: lines.length,
      message: poMessage(req.store, sup, lines.map(l => ({ name: l.product.name, unit: l.product.unit, quantity: l.quantity, total: l.total })))
    });
  }
  await respond(res, req.store.id, { message: `${pos.length} purchase order${pos.length === 1 ? '' : 's'} placed for ${inr(grand)}.`, pos }, 201);
});

// ---------- customers (khata) ----------
s.post('/customers', async (req, res) => {
  const name = str(req.body.name, 'Name', { max: 60 });
  const balance = num(req.body.balance ?? 0, 'Opening balance', { max: 1e8 });
  await db.insert('customers', {
    id: randomUUID(), store_id: req.store.id, created_at: now(), name,
    phone: str(req.body.phone, 'Phone', { max: 20, required: false }),
    language: req.body.language ? oneOf(req.body.language, 'Language', Object.keys(LANGS)) : 'en',
    balance, credit_since: balance > 0 ? today() : null,
    usual_pay_days: num(req.body.usual_pay_days ?? 7, 'Usual pay days', { int: true, min: 1, max: 365 }),
    total_purchases: balance
  });
  await respond(res, req.store.id, { message: `${name} added to your khata.` }, 201);
});
s.patch('/customers/:id', async (req, res) => {
  await owned('customers', req.params.id, req.store.id);
  const patch = {};
  if ('name' in req.body) patch.name = str(req.body.name, 'Name', { max: 60 });
  if ('phone' in req.body) patch.phone = str(req.body.phone, 'Phone', { max: 20, required: false });
  if ('language' in req.body) patch.language = oneOf(req.body.language, 'Language', Object.keys(LANGS));
  if ('usual_pay_days' in req.body) patch.usual_pay_days = num(req.body.usual_pay_days, 'Usual pay days', { int: true, min: 1, max: 365 });
  await db.update('customers', req.params.id, patch);
  await respond(res, req.store.id, { message: 'Customer saved.' });
});
s.delete('/customers/:id', async (req, res) => {
  const c = await owned('customers', req.params.id, req.store.id);
  await archive(req.store.id, 'customer', c.name, [['customers', { id: c.id }], ['reminders', { customer_id: c.id }]]);
  await respond(res, req.store.id, { message: `${c.name} moved to Removed items.` });
});
s.post('/customers/:id/payment', async (req, res) => {
  const c = await owned('customers', req.params.id, req.store.id);
  const amount = num(req.body.amount, 'Amount', { min: 1, max: Number(c.balance) || 0 });
  const channel = oneOf(req.body.channel || 'upi', 'Channel', ['upi', 'cash', 'bank']);
  const balance = round2((Number(c.balance) || 0) - amount);
  await db.update('customers', c.id, { balance, credit_since: balance > 0 ? c.credit_since : null });
  await moveCash(req.store.id, amount);
  await db.insert('transactions', { id: randomUUID(), store_id: req.store.id, date: today(), description: `Payment from ${c.name}`, amount, type: 'income', channel, category: 'collection', created_at: now() });
  await respond(res, req.store.id, { message: `${inr(amount)} received from ${c.name}.` });
});
s.post('/customers/:id/credit', async (req, res) => {
  const c = await owned('customers', req.params.id, req.store.id);
  const amount = num(req.body.amount, 'Amount', { min: 1, max: 1e7 });
  await db.update('customers', c.id, {
    balance: round2((Number(c.balance) || 0) + amount), total_purchases: round2((Number(c.total_purchases) || 0) + amount),
    credit_since: Number(c.balance) > 0 && c.credit_since ? c.credit_since : today()
  });
  await respond(res, req.store.id, { message: `${inr(amount)} added to ${c.name}'s khata.` });
});

// ---------- suppliers ----------
s.post('/suppliers', async (req, res) => {
  const name = str(req.body.name, 'Supplier name', { max: 80 });
  await db.insert('suppliers', {
    id: randomUUID(), store_id: req.store.id, created_at: now(), name,
    contact: str(req.body.contact, 'Contact', { max: 60, required: false }),
    phone: str(req.body.phone, 'Phone', { max: 20, required: false }),
    amount_due: 0, due_date: null,
    avg_delivery_days: num(req.body.avg_delivery_days ?? 1, 'Delivery days', { int: true, max: 60 }),
    rating: num(req.body.rating ?? 4, 'Rating', { max: 5 }),
    min_order: num(req.body.min_order ?? 0, 'Minimum order', { max: 1e7 }),
    notes: str(req.body.notes, 'Notes', { max: 240, required: false }),
    lat: num(req.body.lat, 'Latitude', { min: -90, max: 90, required: false }),
    lng: num(req.body.lng, 'Longitude', { min: -180, max: 180, required: false })
  });
  await respond(res, req.store.id, { message: `${name} added.` }, 201);
});
s.patch('/suppliers/:id', async (req, res) => {
  await owned('suppliers', req.params.id, req.store.id);
  const patch = {};
  if ('name' in req.body) patch.name = str(req.body.name, 'Supplier name', { max: 80 });
  if ('contact' in req.body) patch.contact = str(req.body.contact, 'Contact', { max: 60, required: false });
  if ('phone' in req.body) patch.phone = str(req.body.phone, 'Phone', { max: 20, required: false });
  if ('avg_delivery_days' in req.body) patch.avg_delivery_days = num(req.body.avg_delivery_days, 'Delivery days', { int: true, max: 60 });
  if ('notes' in req.body) patch.notes = str(req.body.notes, 'Notes', { max: 240, required: false });
  await db.update('suppliers', req.params.id, patch);
  await respond(res, req.store.id, { message: 'Supplier saved.' });
});
s.post('/suppliers/:id/pay', async (req, res) => {
  const sup = await owned('suppliers', req.params.id, req.store.id);
  const amount = num(req.body.amount, 'Amount', { min: 1, max: Number(sup.amount_due) || 0 });
  if (amount > (Number(req.store.cash_available) || 0)) throw fail(409, `You have ${inr(req.store.cash_available)} in hand, not enough to pay ${inr(amount)}.`);
  const left = round2((Number(sup.amount_due) || 0) - amount);
  await db.update('suppliers', sup.id, { amount_due: left, due_date: left > 0 ? sup.due_date : null });
  await moveCash(req.store.id, -amount);
  await db.insert('transactions', { id: randomUUID(), store_id: req.store.id, date: today(), description: `Paid ${sup.name}`, amount, type: 'expense', category: 'supplier', channel: oneOf(req.body.channel || 'bank', 'Channel', ['upi', 'cash', 'bank']), created_at: now() });
  await respond(res, req.store.id, { message: `${inr(amount)} paid to ${sup.name}.` });
});
s.post('/suppliers/switch', async (req, res) => {
  const product = await owned('products', req.body.product_id, req.store.id);
  const supplier = await owned('suppliers', req.body.supplier_id, req.store.id);
  const [offer] = await db.select('supplier_prices', { store_id: req.store.id, product_id: product.id, supplier_id: supplier.id });
  if (!offer) throw fail(400, `${supplier.name} has no price on record for ${product.name}.`);
  if (product.supplier_id) {
    const [old] = await db.select('supplier_prices', { store_id: req.store.id, product_id: product.id, supplier_id: product.supplier_id });
    if (!old) await db.insert('supplier_prices', { id: randomUUID(), store_id: req.store.id, product_id: product.id, supplier_id: product.supplier_id, unit_price: product.unit_cost, created_at: now() });
  }
  await db.update('products', product.id, { supplier_id: supplier.id, unit_cost: offer.unit_price });
  await respond(res, req.store.id, { message: `${product.name} now comes from ${supplier.name} at ${inr(offer.unit_price)}.` });
});
s.post('/supplier-prices', async (req, res) => {
  const product = await owned('products', req.body.product_id, req.store.id);
  const supplier = await owned('suppliers', req.body.supplier_id, req.store.id);
  const unit_price = num(req.body.unit_price, 'Price', { min: 0.01, max: 1e7 });
  if (supplier.id === product.supplier_id) {
    await db.update('products', product.id, { unit_cost: unit_price });
  } else {
    const [existing] = await db.select('supplier_prices', { store_id: req.store.id, product_id: product.id, supplier_id: supplier.id });
    if (existing) await db.update('supplier_prices', existing.id, { unit_price });
    else await db.insert('supplier_prices', { id: randomUUID(), store_id: req.store.id, product_id: product.id, supplier_id: supplier.id, unit_price, created_at: now() });
  }
  await respond(res, req.store.id, { message: `Price saved: ${product.name} at ${inr(unit_price)} from ${supplier.name}.` });
});

// ---------- cash book ----------
s.post('/transactions', async (req, res) => {
  const type = oneOf(req.body.type, 'Type', ['income', 'expense']);
  const amount = num(req.body.amount, 'Amount', { min: 0.01, max: 1e9 });
  const date = isoDate(req.body.date || today(), 'Date');
  const category = oneOf(req.body.category || 'other', 'Category', CATEGORIES);
  await db.insert('transactions', {
    id: randomUUID(), store_id: req.store.id, created_at: now(), date, amount, type, category,
    description: str(req.body.description, 'Description', { max: 120 }),
    channel: oneOf(req.body.channel || 'cash', 'Channel', ['upi', 'cash', 'bank'])
  });
  if (req.body.affects_cash !== false) await moveCash(req.store.id, type === 'income' ? amount : -amount);
  await respond(res, req.store.id, { message: `${type === 'income' ? 'Income' : 'Expense'} of ${inr(amount)} recorded.` }, 201);
});

// ---------- CSV imports (rows parsed in the browser) ----------
s.post('/imports', async (req, res) => {
  const type = oneOf(req.body.type, 'Import type', ['transactions', 'inventory', 'receivables']);
  const rows = req.body.rows;
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 500) throw fail(400, 'Import between 1 and 500 rows at a time.');
  const snap = await loadSnapshot(req.store.id);
  const find = (list, key) => {
    const k = normName(key);
    return list.find(x => x.id === String(key).trim() || normName(x.name) === k || (x.barcode && x.barcode === String(key).trim()));
  };
  const line = i => `Row ${i + 2}`;
  let income = 0;
  let expenses = 0;
  const ops = [];
  rows.forEach((r, i) => {
    if (type === 'transactions') {
      const t = {
        id: randomUUID(), store_id: req.store.id, created_at: now(), date: isoDate(r.date, `${line(i)} date`),
        description: str(r.description, `${line(i)} description`, { max: 120 }),
        amount: num(r.amount, `${line(i)} amount`, { min: 0.01 }),
        type: oneOf(r.type, `${line(i)} type`, ['income', 'expense']),
        channel: oneOf(r.channel, `${line(i)} channel`, ['upi', 'bank', 'cash']),
        category: r.category ? oneOf(r.category, `${line(i)} category`, CATEGORIES) : 'other'
      };
      if (t.type === 'income') income += t.amount; else expenses += t.amount;
      ops.push(() => db.insert('transactions', t));
    } else if (type === 'inventory') {
      const p = find(snap.products, r.product);
      if (!p) throw fail(400, `${line(i)}: no product called "${r.product}". Use the exact name or barcode from your Stock page.`);
      const stock = num(r.stock, `${line(i)} stock`, { int: true });
      const patch = { stock };
      if (r.daily_sales !== undefined && r.daily_sales !== '') patch.daily_sales = num(r.daily_sales, `${line(i)} daily_sales`);
      const expiry = isoDate(r.expiry_date, `${line(i)} expiry_date`, { required: false });
      ops.push(async () => {
        await db.update('products', p.id, patch);
        await archive(req.store.id, 'stock_count', `${p.name}: batches before a stock count`, [['batches', { product_id: p.id }]]);
        if (stock > 0) await db.insert('batches', { id: randomUUID(), store_id: req.store.id, product_id: p.id, quantity: stock, expiry_date: expiry, received_at: today(), created_at: now() });
      });
    } else {
      const c = find(snap.customers, r.customer);
      const balance = num(r.balance, `${line(i)} balance`);
      const days = num(r.days_overdue ?? 0, `${line(i)} days_overdue`, { int: true });
      const patch = { balance, credit_since: balance > 0 ? addDays(today(), -days) : null };
      if (c) ops.push(() => db.update('customers', c.id, patch));
      else {
        const name = str(r.customer, `${line(i)} customer`, { max: 60 });
        ops.push(() => db.insert('customers', { id: randomUUID(), store_id: req.store.id, created_at: now(), name, phone: '', language: 'en', usual_pay_days: 7, total_purchases: balance, ...patch }));
      }
    }
  });
  for (const op of ops) await op();
  await db.insert('import_history', { id: randomUUID(), store_id: req.store.id, type, count: rows.length, income, expenses, created_at: now() });
  await respond(res, req.store.id, { message: `Imported ${rows.length} ${type} rows.` });
});

// ---------- reminders ----------
s.post('/reminders/bulk', async (req, res) => {
  const snap = await loadSnapshot(req.store.id);
  const lang = req.body.lang || 'auto';
  const overdue = snap.customers.filter(c => c.overdue);
  if (!overdue.length) throw fail(400, 'No customers are overdue right now.');
  const rows = overdue.map(c => {
    const language = lang === 'auto' ? (c.language || 'en') : oneOf(lang, 'Language', Object.keys(LANGS));
    return { id: randomUUID(), store_id: req.store.id, customer_id: c.id, customer_name: c.name, phone: c.phone || '', amount: c.balance, language, message: templateReminder(c, req.store.name, language), status: 'draft', source: 'template', created_at: now() };
  });
  await db.insert('reminders', rows);
  await respond(res, req.store.id, { message: `${rows.length} reminder drafts ready to share.` });
});
s.patch('/reminders/:id', async (req, res) => {
  await owned('reminders', req.params.id, req.store.id);
  const patch = {};
  if ('status' in req.body) patch.status = oneOf(req.body.status, 'Status', ['draft', 'shared']);
  if ('message' in req.body) patch.message = str(req.body.message, 'Message', { max: 600 });
  await db.update('reminders', req.params.id, patch);
  await respond(res, req.store.id);
});
s.delete('/reminders/:id', async (req, res) => {
  const r = await owned('reminders', req.params.id, req.store.id);
  await archive(req.store.id, 'reminder', `Reminder for ${r.customer_name}`, [['reminders', { id: r.id }]]);
  await respond(res, req.store.id);
});

// ---------- shop network: ask nearby shops for one item ----------
// Other shops only ever see the single item asked about, never anyone's full stock.
// An owner's demo shop only ever meets the built-in demo neighbours, never a real shop or its phone number.
const canTrade = (mine, other) => other.id !== mine.id && other.network_opt_in && !other.is_trial && (!mine.is_trial || other.is_demo);
s.get('/network/search', async (req, res) => {
  if (!req.store.network_opt_in) throw fail(403, 'Turn on the shop network in Store & location to ask nearby shops.');
  const mine = req.query.product_id ? await owned('products', req.query.product_id, req.store.id) : null;
  const query = mine ? mine.name : str(req.query.q, 'Item name', { max: 80 });
  const key = normName(query);
  if (key.length < 3) throw fail(400, 'Type at least 3 letters of the item name.');
  const shops = (await db.select('stores')).filter(st => canTrade(req.store, st));
  const results = [];
  for (const shop of shops) {
    const products = await db.select('products', { store_id: shop.id });
    const match = products.find(p => (mine?.barcode && p.barcode === mine.barcode) || normName(p.name) === key)
      || products.find(p => normName(p.name).includes(key) || key.includes(normName(p.name)));
    if (!match) continue;
    const keep = Math.ceil((Number(match.daily_sales) || 0) * 7);
    const spare = Math.max(0, Number(match.stock) - keep);
    if (spare <= 0) continue;
    results.push({
      store_id: shop.id, store_name: shop.name, area: shop.address || shop.city || '', distance_km: distanceKm(req.store, shop),
      phone: shop.phone || '', is_demo: Boolean(shop.is_demo),
      product_id: match.id, product_name: match.name, unit: match.unit || '', category: match.category, mrp: Number(match.mrp) || Number(match.selling_price), available: spare
    });
  }
  results.sort((a, b) => (a.distance_km ?? 999) - (b.distance_km ?? 999));
  res.json({ query, results: results.slice(0, 20) });
});
s.post('/network/requests', async (req, res) => {
  if (!req.store.network_opt_in) throw fail(403, 'Turn on the shop network in Store & location first.');
  const [target] = await db.select('stores', { id: String(req.body.to_store_id) });
  if (!target || !canTrade(req.store, target)) throw fail(404, 'That shop is not on the network.');
  const [theirs] = await db.select('products', { id: String(req.body.to_product_id), store_id: target.id });
  if (!theirs) throw fail(404, 'That shop no longer has this item.');
  const mine = req.body.product_id ? await owned('products', req.body.product_id, req.store.id) : null;
  const quantity = num(req.body.quantity, 'Quantity', { int: true, min: 1, max: 10000 });
  const spare = Math.max(0, Number(theirs.stock) - Math.ceil((Number(theirs.daily_sales) || 0) * 7));
  if (quantity > spare) throw fail(409, `${target.name} can spare about ${spare}.`);
  const row = {
    id: randomUUID(), from_store_id: req.store.id, to_store_id: target.id, from_product_id: mine?.id || null, to_product_id: theirs.id,
    product_name: theirs.name, unit: theirs.unit || '', quantity, note: str(req.body.note, 'Note', { max: 240, required: false }),
    offer_price: num(req.body.offer_price, 'Offer price', { max: 1e6, required: false }),
    status: target.is_demo ? 'accepted' : 'pending', created_at: now(), responded_at: target.is_demo ? now() : null,
    reply: target.is_demo ? 'Demo shop: accepted automatically.' : ''
  };
  await db.insert('shop_requests', row);
  invalidate(target.id);
  await respond(res, req.store.id, { message: target.is_demo ? `${target.name} accepted your request (demo shop).` : `Request sent to ${target.name}.` }, 201);
});
s.post('/network/requests/:id/respond', async (req, res) => {
  const [r] = await db.select('shop_requests', { id: req.params.id, to_store_id: req.store.id });
  if (!r) throw fail(404, 'Request not found.');
  if (r.status !== 'pending') throw fail(400, 'You already answered this request.');
  const action = oneOf(req.body.action, 'Answer', ['accept', 'decline']);
  await db.update('shop_requests', r.id, { status: action === 'accept' ? 'accepted' : 'declined', responded_at: now(), reply: str(req.body.reply, 'Reply', { max: 240, required: false }) });
  invalidate(r.from_store_id);
  await respond(res, req.store.id, { message: action === 'accept' ? 'Request accepted. Contact them to hand over the stock.' : 'Request declined.' });
});
s.post('/network/requests/:id/complete', async (req, res) => {
  const [r] = await db.select('shop_requests', { id: req.params.id, from_store_id: req.store.id });
  if (!r) throw fail(404, 'Request not found.');
  if (r.status !== 'accepted') throw fail(400, 'Only accepted requests can be marked as received.');
  const received = num(req.body.quantity ?? r.quantity, 'Received quantity', { int: true, min: 1, max: 10000 });
  if (r.from_product_id) {
    const [mine] = await db.select('products', { id: r.from_product_id, store_id: req.store.id });
    if (mine) {
      await db.update('products', mine.id, { stock: Number(mine.stock) + received });
      await db.insert('batches', { id: randomUUID(), store_id: req.store.id, product_id: mine.id, quantity: received, expiry_date: isoDate(req.body.expiry_date, 'Expiry date', { required: false }), received_at: today(), created_at: now() });
    }
  }
  const [theirs] = await db.select('products', { id: r.to_product_id, store_id: r.to_store_id });
  if (theirs) {
    await db.update('products', theirs.id, { stock: Math.max(0, Number(theirs.stock) - received) });
    await consumeBatches(r.to_store_id, theirs.id, received);
  }
  await db.update('shop_requests', r.id, { status: 'completed', completed_at: now(), quantity: received });
  invalidate(r.to_store_id);
  await respond(res, req.store.id, { message: `${received} × ${r.product_name} added to your stock.` });
});
s.post('/network/requests/:id/cancel', async (req, res) => {
  const [r] = await db.select('shop_requests', { id: req.params.id, from_store_id: req.store.id });
  if (!r) throw fail(404, 'Request not found.');
  if (!['pending', 'accepted'].includes(r.status)) throw fail(400, 'This request is already closed.');
  await db.update('shop_requests', r.id, { status: 'cancelled' });
  invalidate(r.to_store_id);
  await respond(res, req.store.id, { message: 'Request cancelled.' });
});

// ---------- AI ----------
const briefCache = new Map();
s.post('/ai/ask', aiLimit, async (req, res) => {
  const question = str(req.body.question, 'Question', { max: 600 });
  const history = Array.isArray(req.body.history) ? req.body.history.slice(-8) : [];
  const lang = LANGS[req.body.lang] ? req.body.lang : 'en';
  res.json(await ask({ question, history, lang, snap: await loadSnapshot(req.store.id) }));
});
s.get('/ai/brief', aiLimit, async (req, res) => {
  const lang = LANGS[req.query.lang] ? req.query.lang : 'en';
  const key = `${req.store.id}:${lang}:${versions.get(req.store.id) || 0}`;
  const hit = briefCache.get(key);
  if (hit && !req.query.refresh && Date.now() - hit.at < 15 * 60_000) return res.json(hit.data);
  const data = await brief({ snap: await loadSnapshot(req.store.id), lang });
  briefCache.set(key, { at: Date.now(), data });
  if (briefCache.size > 500) briefCache.delete(briefCache.keys().next().value);
  res.json(data);
});
s.post('/ai/report', aiLimit, async (req, res) => {
  const month = /^\d{4}-\d{2}$/.test(String(req.body.month)) ? String(req.body.month) : null;
  const lang = LANGS[req.body.lang] ? req.body.lang : 'en';
  res.json(await report({ snap: await loadSnapshot(req.store.id), month, lang }));
});
s.post('/ai/reminder', aiLimit, async (req, res) => {
  const snap = await loadSnapshot(req.store.id);
  const c = snap.customers.find(x => x.id === String(req.body.customer_id));
  if (!c) throw fail(404, 'That customer was not found in your store.');
  const lang = LANGS[req.body.lang] ? req.body.lang : (c.language || 'en');
  const { message, source } = await writeReminder({ customer: c, store: req.store, lang, tone: req.body.tone === 'firm' ? 'firm' : 'friendly' });
  await db.insert('reminders', { id: randomUUID(), store_id: req.store.id, customer_id: c.id, customer_name: c.name, phone: c.phone || '', amount: c.balance, language: lang, message, status: 'draft', source, created_at: now() });
  await respond(res, req.store.id, { message: `Reminder for ${c.name} is ready.`, source });
});

// ---------- admin ----------
const admin = express.Router();
admin.use(auth, requireAdmin);
admin.get('/overview', async (req, res) => {
  const [allUsers, allStores] = await Promise.all([db.select('users'), db.select('stores')]);
  const users = allUsers;
  const stores = allStores.filter(st => !st.is_trial); // owners' demo shops are not real shops
  const storeRows = [];
  for (const st of stores) {
    const snap = await loadSnapshot(st.id);
    const owner = users.find(u => u.id === st.owner_id);
    const month = snap.months[snap.months.length - 1];
    storeRows.push({
      id: st.id, name: st.name, city: st.city, address: st.address, phone: st.phone, lat: st.lat, lng: st.lng, created_at: st.created_at, is_demo: Boolean(st.is_demo),
      owner_name: owner?.name || st.owner_name || '—', owner_email: owner?.email || owner?.phone || (st.is_demo ? 'Demo shop' : '—'),
      health: snap.metrics.health, cash: snap.metrics.cash_available, safe_to_spend: snap.metrics.safe_to_spend,
      overdue_total: snap.metrics.overdue_total, reorder_count: snap.metrics.reorder_count, alerts: snap.alerts.filter(a => a.level === 'critical').length,
      month_revenue: month.revenue, month_net: month.net_profit, products: snap.products.length, customers: snap.customers.length
    });
  }
  storeRows.sort((a, b) => Number(a.is_demo) - Number(b.is_demo) || a.health - b.health);
  const real = storeRows.filter(r => !r.is_demo);
  res.json({
    totals: {
      stores: real.length, demo_stores: storeRows.length - real.length, users: users.length, admins: users.filter(u => u.role === 'admin').length,
      cash: real.reduce((t, r) => t + r.cash, 0), overdue: real.reduce((t, r) => t + r.overdue_total, 0),
      revenue: real.reduce((t, r) => t + r.month_revenue, 0),
      avg_health: real.length ? Math.round(real.reduce((t, r) => t + r.health, 0) / real.length) : 0
    },
    stores: storeRows,
    users: users.map(publicUser)
      .sort((a, b) => String(b.last_login_at).localeCompare(String(a.last_login_at)))
  });
});
const shopDetails = body => {
  const fields = storeFields(body || {});
  return Object.fromEntries(['name', 'city', 'address', 'phone'].filter(k => k in fields).map(k => [k, fields[k]]));
};
async function owner(id) {
  const [user] = await db.select('users', { id });
  if (!user) throw fail(404, 'Owner not found.');
  if (user.role === 'admin') throw fail(403, 'Admin accounts are set in the server settings, not here.');
  return user;
}
admin.post('/owners', async (req, res) => {
  const { user, password } = await createOwner(db, req.body || {});
  res.status(201).json({ user: publicUser(user), password, message: `${user.name} added.` });
});
admin.patch('/owners/:id', async (req, res) => {
  const target = await owner(req.params.id);
  const shop = shopDetails(req.body?.shop); // checked before anything is saved
  const { user, password } = await updateOwner(db, target, req.body || {});
  if (user.store_id && Object.keys(shop).length) {
    await db.update('stores', user.store_id, shop);
    invalidate(user.store_id);
  }
  res.json({ user: publicUser(user), password, message: `${user.name} saved.` });
});
api.use('/admin', admin);
api.use(s); // store routes after admin, so admin paths never hit the store middleware

api.use((req, res) => res.status(404).json({ error: 'API route not found.' }));
app.use('/api', api);

// ---------- static app ----------
const pub = path.join(here, '..', '..', 'frontend');
app.use(express.static(pub, {
  index: 'index.html',
  setHeaders(res, file) {
    // Code and styles always revalidate (cheap 304s); the service worker makes repeat loads instant.
    if (/\.(png|svg|jpg|jpeg|webp|woff2?)$/.test(file)) res.setHeader('Cache-Control', 'public, max-age=604800');
    else res.setHeader('Cache-Control', 'no-cache');
  }
}));
app.get('/admin', (req, res) => res.sendFile(path.join(pub, 'admin.html'), { headers: { 'Cache-Control': 'no-cache' } }));
app.get('/{*path}', (req, res) => res.sendFile(path.join(pub, 'index.html')));

// Errors
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Send a valid JSON body.' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'That request is too large.' });
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 && !err.status ? 'Something went wrong on the server.' : err.message, ...(err.extra || {}) });
});

await databaseReady().catch(e => console.error('[database]', e.message));
app.listen(PORT, '0.0.0.0', () => {
  console.log(`DukaanFlow running at http://localhost:${PORT}  (storage: ${db.kind}, groq: ${aiStatus().groq}, gemini: ${aiStatus().gemini}, ${isProd ? 'production' : 'development'})`);
});
