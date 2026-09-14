import crypto from 'node:crypto';

/**
 * Single-password gate for hosted deployments.
 *
 * Enabled when CRATE_PASSWORD is set. Sessions are a signed, expiring token
 * in an HttpOnly cookie — no server-side session store, so restarts don't
 * log anyone out. Login attempts are rate-limited per IP.
 */

const PASSWORD = process.env.CRATE_PASSWORD || '';
const SECRET = process.env.CRATE_SECRET || (PASSWORD && crypto.createHash('sha256').update(`crate:${PASSWORD}`).digest());
const COOKIE = 'crate_session';
const SESSION_DAYS = 30;
const MAX_ATTEMPTS = 5;
const WINDOW_MS = 60_000;

export const authRequired = Boolean(PASSWORD);

const attempts = new Map(); // ip -> { count, resetAt }

function sign(payload) {
  return crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
}

function issueToken() {
  const expires = String(Date.now() + SESSION_DAYS * 86_400_000);
  return `${expires}.${sign(expires)}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string') return false;
  const [expires, sig] = token.split('.');
  if (!expires || !sig) return false;
  const expected = sign(expires);
  if (sig.length !== expected.length) return false;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return false;
  return Number(expires) > Date.now();
}

function readCookie(req) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === COOKIE) return decodeURIComponent(v.join('='));
  }
  return null;
}

function passwordMatches(candidate) {
  const a = crypto.createHash('sha256').update(String(candidate ?? '')).digest();
  const b = crypto.createHash('sha256').update(PASSWORD).digest();
  return crypto.timingSafeEqual(a, b);
}

function tooManyAttempts(ip) {
  const now = Date.now();
  const entry = attempts.get(ip);
  if (!entry || entry.resetAt < now) {
    attempts.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return false;
  }
  entry.count += 1;
  return entry.count > MAX_ATTEMPTS;
}

export function isAuthenticated(req) {
  if (!authRequired) return true;
  return verifyToken(readCookie(req));
}

/** Express middleware: everything under /api except auth + health needs a session. */
export function requireAuth(req, res, next) {
  if (!authRequired) return next();
  if (req.path === '/auth' || req.path.startsWith('/auth/') || req.path === '/health') return next();
  if (isAuthenticated(req)) return next();
  res.status(401).json({ error: 'Sign in to use this crate.', authRequired: true });
}

export function login(req, res) {
  if (!authRequired) return res.json({ ok: true });
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  if (tooManyAttempts(ip)) {
    return res.status(429).json({ error: 'Too many tries. Wait a minute and try again.' });
  }
  if (!passwordMatches(req.body?.password)) {
    return res.status(401).json({ error: 'That password isn’t right.' });
  }
  attempts.delete(ip);
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.setHeader(
    'Set-Cookie',
    `${COOKIE}=${encodeURIComponent(issueToken())}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86_400}${secure ? '; Secure' : ''}`,
  );
  res.json({ ok: true });
}

export function logout(_req, res) {
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  res.json({ ok: true });
}
