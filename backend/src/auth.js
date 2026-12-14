// Google sign-in + signed session cookies + roles.
// The browser gets a Google ID token from Google Identity Services; the server verifies it
// against GOOGLE_CLIENT_ID, then issues its own httpOnly session cookie.
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';

const COOKIE = 'df_session';
const MAX_AGE_S = 60 * 60 * 24 * 14; // 14 days
const isProd = process.env.NODE_ENV === 'production';

let secret = process.env.SESSION_SECRET;
if (!secret) {
  secret = randomBytes(32).toString('hex');
  if (isProd) console.warn('[auth] SESSION_SECRET is not set: sessions will reset when the server restarts.');
}

const googleClient = process.env.GOOGLE_CLIENT_ID ? new OAuth2Client(process.env.GOOGLE_CLIENT_ID) : null;
export const authConfig = {
  googleClientId: process.env.GOOGLE_CLIENT_ID || null,
  devLogin: !isProd
};

const adminEmails = () => new Set((process.env.ADMIN_EMAILS || '').split(',').map(e => e.trim().toLowerCase()).filter(Boolean));

const b64 = s => Buffer.from(s).toString('base64url');
const sign = data => createHmac('sha256', secret).update(data).digest('base64url');

function makeToken(uid) {
  const payload = b64(JSON.stringify({ uid, exp: Math.floor(Date.now() / 1000) + MAX_AGE_S }));
  return `${payload}.${sign(payload)}`;
}

function readToken(token) {
  if (!token || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  const expected = sign(payload);
  const a = Buffer.from(sig || '');
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return data.exp > Date.now() / 1000 ? data : null;
  } catch {
    return null;
  }
}

function parseCookies(header = '') {
  return Object.fromEntries(header.split(';').map(p => p.trim().split('=')).filter(p => p[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
}

export function setSession(res, uid) {
  res.cookie(COOKIE, makeToken(uid), { httpOnly: true, secure: isProd, sameSite: 'lax', maxAge: MAX_AGE_S * 1000, path: '/' });
}
export function clearSession(res) {
  res.clearCookie(COOKIE, { path: '/' });
}

export async function verifyGoogleCredential(credential) {
  if (!googleClient) throw Object.assign(new Error('Google sign-in is not configured on the server.'), { status: 501 });
  try {
    const ticket = await googleClient.verifyIdToken({ idToken: credential, audience: process.env.GOOGLE_CLIENT_ID });
    const p = ticket.getPayload();
    if (!p?.email || !p.email_verified) throw new Error('Unverified email');
    return { google_sub: p.sub, email: p.email.toLowerCase(), name: p.name || p.email.split('@')[0], picture: p.picture || null };
  } catch {
    throw Object.assign(new Error('Google sign-in could not be verified. Try again.'), { status: 401 });
  }
}

// Create or update the user row on every sign-in. ADMIN_EMAILS always get the admin role.
export async function upsertUser(store, profile) {
  const now = new Date().toISOString();
  const isAdmin = adminEmails().has(profile.email);
  const [existing] = await store.select('users', { email: profile.email });
  if (existing) {
    const patch = { name: profile.name, picture: profile.picture ?? existing.picture, last_login_at: now };
    if (isAdmin && existing.role !== 'admin') patch.role = 'admin';
    return store.update('users', existing.id, patch);
  }
  const [created] = await store.insert('users', {
    id: randomUUID(), email: profile.email, name: profile.name, picture: profile.picture ?? null,
    role: isAdmin ? 'admin' : 'merchant', status: 'active', store_id: null, created_at: now, last_login_at: now
  });
  return created;
}

const userCache = new Map();
export function forgetUser(id) { userCache.delete(id); }

export function requireUser(store) {
  return async (req, res, next) => {
    const session = readToken(parseCookies(req.headers.cookie)[COOKIE]);
    if (!session) return res.status(401).json({ error: 'Sign in to continue.', code: 'AUTH' });
    let cached = userCache.get(session.uid);
    if (!cached || Date.now() - cached.at > 30_000) {
      const [user] = await store.select('users', { id: session.uid });
      cached = { user, at: Date.now() };
      userCache.set(session.uid, cached);
    }
    const user = cached.user;
    if (!user) return res.status(401).json({ error: 'Sign in to continue.', code: 'AUTH' });
    if (user.status === 'blocked') return res.status(403).json({ error: 'Your account has been blocked by an admin.', code: 'BLOCKED' });
    req.user = user;
    next();
  };
}

export function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Only admins can do that.' });
  next();
}
