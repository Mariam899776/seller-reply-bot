// Owner dashboard auth: first-run password (PBKDF2), signed session cookie, login rate limit.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = () => process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const AUTH_FILE = () => path.join(DATA_DIR(), 'admin.json');
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const sessions = new Map();   // token -> expiresAt
const loginBuckets = new Map(); // ip -> { count, reset }

function readAuth() {
  try { return JSON.parse(fs.readFileSync(AUTH_FILE(), 'utf8')); } catch { return {}; }
}

function writeAuth(obj) {
  const dir = DATA_DIR();
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(AUTH_FILE(), JSON.stringify(obj, null, 2));
}

function hash(password, salt) {
  const s = salt || crypto.randomBytes(16).toString('hex');
  return { salt: s, hash: crypto.pbkdf2Sync(String(password), s, 120000, 32, 'sha256').toString('hex') };
}

function isSet() {
  return Boolean(process.env.ADMIN_PASSWORD) || Boolean(readAuth().hash);
}

function passwordOk(password) {
  const given = String(password || '');
  if (!given || given.length > 200) return false;
  if (process.env.ADMIN_PASSWORD) {
    const a = crypto.createHash('sha256').update(given).digest();
    const b = crypto.createHash('sha256').update(process.env.ADMIN_PASSWORD).digest();
    return crypto.timingSafeEqual(a, b);
  }
  const saved = readAuth();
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
function setPassword(password) {
  if (typeof password !== 'string' || password.length < 6) return 'The password needs at least 6 characters.';
  if (password.length > 200) return 'That password is too long.';
  const { salt, hash: h } = hash(password);
  writeAuth({ salt, hash: h, setAt: new Date().toISOString() });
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

function issue() {
  const t = crypto.randomBytes(24).toString('hex');
  sessions.set(t, Date.now() + SESSION_TTL_MS);
  return t;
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

function authed(req) {
  const t = cookies(req).srb_admin;
  if (!t) return false;
  const exp = sessions.get(t);
  if (!exp) return false;
  if (exp < Date.now()) { sessions.delete(t); return false; }
  return true;
}

function logout(req) {
  const t = cookies(req).srb_admin;
  if (t) sessions.delete(t);
}

function state(req) {
  return { passwordSet: isSet(), authed: authed(req) };
}

module.exports = { state, authed, passwordOk, setPassword, issue, logout, loginLimited, cookieHeader, isSet, setupTokenOk, setupAllowed };
