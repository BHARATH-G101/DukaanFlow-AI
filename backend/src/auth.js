// Email-or-phone + password accounts, signed session cookies and roles.
// Passwords are stored only as salted scrypt hashes; nobody, admins included, can read them.
import { createHash, createHmac, randomBytes, randomInt, randomUUID, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb);
const COOKIE = 'df_session';
const MAX_AGE_S = 60 * 60 * 24 * 30; // 30 days
const isProd = process.env.NODE_ENV === 'production';
const fail = (status, message, extra) => Object.assign(new Error(message), { status, extra });

let secret = process.env.SESSION_SECRET;
if (!secret && process.env.SUPABASE_SERVICE_ROLE_KEY) {
  // Stable across restarts and deploys, so nobody is signed out by one.
  secret = createHmac('sha256', process.env.SUPABASE_SERVICE_ROLE_KEY).update('dukaanflow-session').digest('hex');
}
if (!secret) {
  secret = randomBytes(32).toString('hex');
  if (isProd) console.warn('[auth] SESSION_SECRET is not set: people are signed out whenever the server restarts.');
}

// ---------- login names ----------
// Accepts an email or a phone number. 10-digit Indian mobiles get +91.
export function parseLogin(value) {
  const raw = String(value ?? '').trim();
  if (!raw) throw fail(400, 'Enter your email or phone number.');
  if (raw.includes('@')) {
    const email = raw.toLowerCase();
    if (email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw fail(400, 'That email address does not look right.');
    return { field: 'email', value: email };
  }
  const digits = raw.replace(/[\s().-]/g, '');
  if (/^(?:\+?91|0)?[6-9]\d{9}$/.test(digits)) return { field: 'phone', value: '+91' + digits.slice(-10) };
  if (/^\+[1-9]\d{7,14}$/.test(digits)) return { field: 'phone', value: digits };
  throw fail(400, 'Enter a valid email or a 10-digit mobile number.');
}
const findByLogin = async (store, login) => (await store.select('users', { [login.field]: login.value }))[0];

// ADMIN_EMAILS may hold emails or phone numbers.
function adminLogins() {
  return (process.env.ADMIN_EMAILS || '').split(',').map(x => x.trim()).filter(Boolean).flatMap(x => {
    try { return [parseLogin(x)]; } catch { console.warn(`[auth] ADMIN_EMAILS entry ignored: ${x}`); return []; }
  });
}
const isReserved = login => adminLogins().some(a => a.field === login.field && a.value === login.value);

// ---------- passwords ----------
const COMMON = new Set(['password', 'password1', 'password123', '12345678', '123456789', '1234567890', 'qwertyuiop', 'qwerty123', '11111111', '00000000', 'iloveyou', 'dukaanflow', 'admin123', 'admin1234']);
export function checkPassword(password) {
  const p = String(password ?? '');
  if (p.length < 8) throw fail(400, 'Use at least 8 characters for the password.');
  if (p.length > 128) throw fail(400, 'Use 128 characters or fewer for the password.');
  if (COMMON.has(p.toLowerCase()) || /^(.)\1+$/.test(p)) throw fail(400, 'That password is too easy to guess. Pick another one.');
  return p;
}
async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString('base64url')}$${key.toString('base64url')}`;
}
async function passwordMatches(password, stored) {
  const [, salt, key] = String(stored || '').split('$');
  if (!salt || !key) return false;
  const expected = Buffer.from(key, 'base64url');
  const actual = await scrypt(String(password ?? '').slice(0, 128), Buffer.from(salt, 'base64url'), expected.length);
  return timingSafeEqual(actual, expected);
}
const dummyHash = hashPassword(randomUUID());

// Recovery codes replace "email me a link": no email or SMS service is needed.
const ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';
const randomText = n => Array.from({ length: n }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
const newRecoveryCode = () => randomText(16).match(/.{4}/g).join('-');
const hashCode = code => createHash('sha256').update(String(code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')).digest('hex');

// ---------- brute-force protection ----------
const WINDOW_MS = 15 * 60_000;
const failures = new Map();
const limits = (login, ip) => [[`${login.value}|${ip}`, 8], [`login:${login.value}`, 40], [`ip:${ip}`, 60]];
function guard(login, ip) {
  const t = Date.now();
  if (failures.size > 5000) for (const [k, f] of failures) if (f.reset < t) failures.delete(k);
  for (const [key, max] of limits(login, ip)) {
    const f = failures.get(key);
    if (f && f.reset > t && f.n >= max) throw fail(429, `Too many wrong attempts. Try again in ${Math.ceil((f.reset - t) / 60_000)} minutes.`);
  }
}
function recordFailure(login, ip) {
  const t = Date.now();
  for (const [key] of limits(login, ip)) {
    const f = failures.get(key);
    if (f && f.reset > t) f.n += 1; else failures.set(key, { n: 1, reset: t + WINDOW_MS });
  }
}
const signups = new Map();
function guardSignup(ip) {
  const t = Date.now();
  const s = signups.get(ip);
  if (s && s.reset > t && s.n >= 20) throw fail(429, 'Too many new accounts from this connection. Try again in an hour.');
  if (s && s.reset > t) s.n += 1; else signups.set(ip, { n: 1, reset: t + 60 * 60_000 });
}

// ---------- accounts ----------
// An account has its own shop and, if it ever asked for one, a separate demo shop.
// use_demo says which of the two is open; switching never touches the other one's data.
export const activeStoreId = u => (u.use_demo && u.demo_store_id ? u.demo_store_id : u.store_id) || null;

// Everything the browser may know about a user. Hashes never leave the server.
export const publicUser = u => ({
  id: u.id, name: u.name, email: u.email || null, phone: u.phone || null, picture: u.picture || null,
  role: u.role, status: u.status, store_id: activeStoreId(u), own_store_id: u.store_id || null, use_demo: Boolean(u.use_demo && u.demo_store_id), must_change_password: Boolean(u.must_change_password),
  created_at: u.created_at, last_login_at: u.last_login_at
});

export async function signUp(store, { name, login: rawLogin, password }, ip) {
  const login = parseLogin(rawLogin);
  const cleanName = String(name ?? '').trim();
  if (!cleanName || cleanName.length > 60) throw fail(400, 'Enter your name (up to 60 characters).');
  checkPassword(password);
  // Sign-up does not prove who owns an email or phone, so admin logins can never be claimed here.
  if (isReserved(login)) throw fail(403, 'This login is reserved for the platform admin. Sign in instead.');
  guardSignup(ip);
  const taken = `An account with this ${login.field === 'email' ? 'email' : 'phone number'} already exists. Sign in instead.`;
  if (await findByLogin(store, login)) throw fail(409, taken);
  const code = newRecoveryCode();
  const now = new Date().toISOString();
  const [user] = await store.insert('users', {
    id: randomUUID(), email: null, phone: null, [login.field]: login.value, name: cleanName, picture: null,
    role: 'merchant', status: 'active', store_id: null, password_hash: await hashPassword(password), recovery_hash: hashCode(code),
    token_version: 1, must_change_password: false, created_at: now, last_login_at: now
  }).catch(e => { throw e.status === 409 ? fail(409, taken) : e; });
  return { user, recoveryCode: code };
}

export async function signIn(store, { login: rawLogin, password }, ip) {
  const login = parseLogin(rawLogin);
  guard(login, ip);
  const user = await findByLogin(store, login);
  if (user && !user.password_hash) throw fail(403, 'This account has no password yet. Ask the platform admin to set one for you.');
  // Always do the hashing work, so response time does not reveal which accounts exist.
  const ok = await passwordMatches(password, user?.password_hash || await dummyHash);
  if (!user || !ok) {
    recordFailure(login, ip);
    throw fail(401, 'Wrong email, phone number or password.');
  }
  if (user.status === 'blocked') throw fail(403, 'Your account has been blocked by an admin.');
  failures.delete(`${login.value}|${ip}`);
  return store.update('users', user.id, { last_login_at: new Date().toISOString() });
}

// Sets a password and signs out every other device.
async function storePassword(store, user, password, extra = {}) {
  const updated = await store.update('users', user.id, {
    password_hash: await hashPassword(password), token_version: (Number(user.token_version) || 0) + 1, must_change_password: false, ...extra
  });
  forgetUser(user.id);
  return updated;
}

export async function recoverAccount(store, { login: rawLogin, code, password }, ip) {
  const login = parseLogin(rawLogin);
  guard(login, ip);
  checkPassword(password);
  const user = await findByLogin(store, login);
  if (!user?.recovery_hash || !timingSafeEqual(Buffer.from(user.recovery_hash), Buffer.from(hashCode(code)))) {
    recordFailure(login, ip);
    throw fail(401, 'That recovery code does not match this account.');
  }
  if (user.status === 'blocked') throw fail(403, 'Your account has been blocked by an admin.');
  const next = newRecoveryCode();
  return { user: await storePassword(store, user, password, { recovery_hash: hashCode(next) }), recoveryCode: next };
}

async function confirmPassword(user, password, ip) {
  const login = { value: `confirm:${user.id}` };
  guard(login, ip);
  if (!(await passwordMatches(password, user.password_hash))) {
    recordFailure(login, ip);
    throw fail(400, 'Your current password is wrong.');
  }
}
export async function changePassword(store, user, { current, password }, ip) {
  await confirmPassword(user, current, ip);
  checkPassword(password);
  if (current === password) throw fail(400, 'Pick a password you are not using now.');
  return storePassword(store, user, password);
}
export async function renewRecoveryCode(store, user, { current }, ip) {
  await confirmPassword(user, current, ip);
  const code = newRecoveryCode();
  await store.update('users', user.id, { recovery_hash: hashCode(code) });
  forgetUser(user.id);
  return code;
}
// ---------- owners, managed by the admin ----------
async function ownerLogins(store, { email, phone }, selfId) {
  const out = {};
  for (const [field, value] of [['email', email], ['phone', phone]]) {
    if (value === undefined) continue;
    if (!String(value ?? '').trim()) { out[field] = null; continue; }
    const login = parseLogin(value);
    if (login.field !== field) throw fail(400, field === 'email' ? 'That email address does not look right.' : 'Enter a valid 10-digit mobile number.');
    if (isReserved(login)) throw fail(409, 'That login belongs to the platform admin.');
    const other = await findByLogin(store, login);
    if (other && other.id !== selfId) throw fail(409, `Another account already uses this ${field === 'email' ? 'email' : 'phone number'}.`);
    out[field] = login.value;
  }
  return out;
}
const ownerName = v => {
  const name = String(v ?? '').trim();
  if (!name || name.length > 60) throw fail(400, 'Enter a name (up to 60 characters).');
  return name;
};
const generatedPassword = () => `${randomText(5)}-${randomText(5)}`;

// Returns the password once, so the admin can hand it over. It cannot be read back later.
export async function createOwner(store, { name, email, phone, password, must_change_password: mustChange }) {
  const logins = { email: null, phone: null, ...(await ownerLogins(store, { email, phone })) };
  if (!logins.email && !logins.phone) throw fail(400, 'Enter an email or a phone number for the owner to sign in with.');
  const chosen = password ? checkPassword(password) : generatedPassword();
  const [user] = await store.insert('users', {
    id: randomUUID(), ...logins, name: ownerName(name), picture: null, role: 'merchant', status: 'active', store_id: null,
    password_hash: await hashPassword(chosen), recovery_hash: null, token_version: 1, must_change_password: mustChange !== false,
    created_at: new Date().toISOString(), last_login_at: null
  });
  return { user, password: chosen };
}

export async function updateOwner(store, user, body) {
  const patch = await ownerLogins(store, body, user.id);
  if ('name' in body) patch.name = ownerName(body.name);
  if ('status' in body) {
    if (!['active', 'blocked'].includes(body.status)) throw fail(400, 'Status must be active or blocked.');
    patch.status = body.status;
  }
  const next = { ...user, ...patch };
  if (!next.email && !next.phone) throw fail(400, 'Keep an email or a phone number, or the owner cannot sign in.');
  let password = null;
  if (body.password || body.generate_password) {
    password = body.password ? checkPassword(body.password) : generatedPassword();
    Object.assign(patch, { password_hash: await hashPassword(password), token_version: (Number(user.token_version) || 0) + 1, must_change_password: body.must_change_password !== false });
  }
  const updated = Object.keys(patch).length ? await store.update('users', user.id, patch) : user;
  forgetUser(user.id);
  return { user: updated, password };
}

// Admin accounts come only from the server's own settings: ADMIN_EMAILS + ADMIN_PASSWORD.
export async function ensureAdmins(store) {
  const logins = adminLogins();
  if (!logins.length) return;
  // Only the logins listed in ADMIN_EMAILS are admins. Anyone else loses admin access here.
  for (const u of await store.select('users', { role: 'admin' })) {
    if (logins.some(l => u[l.field] === l.value)) continue;
    await store.update('users', u.id, { role: 'merchant', token_version: (Number(u.token_version) || 0) + 1 });
    forgetUser(u.id);
    console.log(`[auth] No longer an admin: ${u.email || u.phone}`);
  }
  const password = process.env.ADMIN_PASSWORD;
  for (const login of logins) {
    const existing = await findByLogin(store, login);
    if (existing?.role === 'admin' && existing.password_hash) continue; // never overwrite a password they chose
    if (!password) { console.warn(`[auth] Set ADMIN_PASSWORD to create the admin account for ${login.value}.`); continue; }
    checkPassword(password);
    if (existing) {
      await storePassword(store, existing, password, { role: 'admin' });
    } else {
      await store.insert('users', {
        id: randomUUID(), email: null, phone: null, [login.field]: login.value, name: 'Admin', picture: null, role: 'admin', status: 'active', store_id: null,
        password_hash: await hashPassword(password), recovery_hash: null, token_version: 1, must_change_password: false, created_at: new Date().toISOString(), last_login_at: null
      });
    }
    console.log(`[auth] Admin account ready: ${login.value}`);
  }
}

// ---------- sessions ----------
const b64 = s => Buffer.from(s).toString('base64url');
const sign = data => createHmac('sha256', secret).update(data).digest('base64url');

function readToken(token) {
  if (!token || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  const a = Buffer.from(sig || '');
  const b = Buffer.from(sign(payload));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return data.exp > Date.now() / 1000 ? data : null;
  } catch {
    return null;
  }
}
function readCookie(header = '') {
  const part = header.split(';').map(p => p.trim()).find(p => p.startsWith(COOKIE + '='));
  return part ? part.slice(COOKIE.length + 1) : '';
}
export function setSession(res, user) {
  const payload = b64(JSON.stringify({ uid: user.id, v: Number(user.token_version) || 0, exp: Math.floor(Date.now() / 1000) + MAX_AGE_S }));
  res.cookie(COOKIE, `${payload}.${sign(payload)}`, { httpOnly: true, secure: isProd, sameSite: 'lax', maxAge: MAX_AGE_S * 1000, path: '/' });
}
export function clearSession(res) {
  res.clearCookie(COOKIE, { path: '/' });
}

const userCache = new Map();
export function forgetUser(id) { userCache.delete(id); }

export function requireUser(store) {
  return async (req, res, next) => {
    const session = readToken(readCookie(req.headers.cookie));
    const signedOut = () => res.status(401).json({ error: 'Sign in to continue.', code: 'AUTH' });
    if (!session) return signedOut();
    let cached = userCache.get(session.uid);
    if (!cached || Date.now() - cached.at > 30_000) {
      const [user] = await store.select('users', { id: session.uid });
      cached = { user, at: Date.now() };
      userCache.set(session.uid, cached);
    }
    const user = cached.user;
    if (!user || (Number(user.token_version) || 0) !== session.v) return signedOut();
    if (user.status === 'blocked') return res.status(403).json({ error: 'Your account has been blocked by an admin.', code: 'BLOCKED' });
    if (user.must_change_password && !['/me', '/account/password'].includes(req.path)) {
      return res.status(403).json({ error: 'Choose a new password to continue.', code: 'MUST_CHANGE_PASSWORD' });
    }
    req.user = user;
    next();
  };
}

export function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Only admins can do that.' });
  next();
}
