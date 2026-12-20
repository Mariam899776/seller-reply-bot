// Owner dashboard auth: owner password hashed with PBKDF2 and stored in Postgres,
// a signed session cookie, and a login rate limit per address.
'use strict';
const crypto = require('crypto');
const { q, T } = require('./db');

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const loginBuckets = new Map(); // ip -> { count, reset }

function hash(password, salt) {
  const s = salt || crypto.randomBytes(16).toString('hex');
  return { salt: s, hash: crypto.pbkdf2Sync(String(password), s, 120000, 32, 'sha256').toString('hex') };
}

async function readAuth() {
  try {
    const r = await q(`select salt, hash from ${T('admin_user')} where id = 1`);
    return r.rows[0] || {};
  } catch { return {}; }
}

async function isSet() {
  if (process.env.ADMIN_PASSWORD) return true;
  return Boolean((await readAuth()).hash);
}

async function passwordOk(password) {
  const given = String(password || '');
  if (!given || given.length > 200) return false;
  if (process.env.ADMIN_PASSWORD) {
    const a = crypto.createHash('sha256').update(given).digest();
    const b = crypto.createHash('sha256').update(process.env.ADMIN_PASSWORD).digest();
    return crypto.timingSafeEqual(a, b);
  }
  const saved = await readAuth();
  if (!saved.hash) return false;
  const got = hash(given, saved.salt).hash;
  return crypto.timingSafeEqual(Buffer.from(got, 'hex'), Buffer.from(saved.hash, 'hex'));
}

// The first password may only be created when the deployment's ADMIN_SETUP_TOKEN is
// presented with it, so the first visitor of a fresh deployment cannot claim the dashboard.
function setupTokenOk(given) {
  const expected = process.env.ADMIN_SETUP_TOKEN || '';
  if (!expected) return false;
  const a = crypto.createHash('sha256').update(String(given || '')).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

// First password set becomes the owner password; later calls change it.
async function setPassword(password) {
  if (typeof password !== 'string' || password.length < 6) return 'The password needs at least 6 characters.';
  if (password.length > 200) return 'That password is too long.';
  const { salt, hash: h } = hash(password);
  await q(
    `insert into ${T('admin_user')} (id, salt, hash, set_at) values (1, $1, $2, now())
     on conflict (id) do update set salt = excluded.salt, hash = excluded.hash, set_at = now()`,
    [salt, h]
  );
  return null;
}

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

// A request from this machine may create the first password with no setup, so a clone run
// locally works out of the box; anything else needs ADMIN_SETUP_TOKEN.
function setupAllowed(ip, given) {
  if (LOOPBACK.has(String(ip || ''))) return true;
  return setupTokenOk(given);
}

function loginLimited(ip) {
  const now = Date.now();
  let b = loginBuckets.get(ip);
  if (!b || now > b.reset) { b = { count: 0, reset: now + 5 * 60 * 1000 }; loginBuckets.set(ip, b); }
  b.count++;
  return b.count > 10;
}

// The cookie carries its own expiry and signature instead of a server-side session, so a
// host that runs several instances (or restarts one) still accepts a signed-in browser.
// SESSION_SECRET can pin the key; otherwise it is derived from the stored password hash,
// which changes whenever the password does and signs out every old cookie.
async function secret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const row = await readAuth();
  if (!row.hash) return null;
  return crypto.createHash('sha256').update(row.salt + ':' + row.hash).digest('hex');
}

const sign = (payload, key) => crypto.createHmac('sha256', key).update(payload).digest('base64url');

async function issue(now = Date.now()) {
  const key = await secret();
  if (!key) return '';
  const exp = String(now + SESSION_TTL_MS);
  return exp + '.' + sign(exp, key);
}

function cookies(req) {
  const out = {};
  String(req.headers.cookie || '').split(';').forEach(part => {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}

function isSecure(req) {
  return Boolean(req.socket && req.socket.encrypted) || String(req.headers['x-forwarded-proto'] || '') === 'https';
}

function cookieHeader(req, value, maxAge) {
  return 'srb_admin=' + encodeURIComponent(value) + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=' + maxAge +
    (isSecure(req) ? '; Secure' : '');
}

async function authed(req, now = Date.now()) {
  const token = cookies(req).srb_admin;
  if (!token) return false;
  const [exp, mac] = String(token).split('.');
  if (!exp || !mac || !/^\d+$/.test(exp)) return false;
  if (Number(exp) < now) return false;
  const key = await secret();
  if (!key) return false;
  const expected = sign(exp, key);
  return mac.length === expected.length && crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected));
}

// Nothing is stored server-side, so signing out is the browser dropping the cookie.
function logout() {}

async function state(req) {
  return { passwordSet: await isSet(), authed: await authed(req) };
}

module.exports = { state, authed, passwordOk, setPassword, issue, logout, loginLimited, cookieHeader, isSet, setupTokenOk, setupAllowed };
