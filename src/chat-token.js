// Short-lived tokens for the demo chat page.
//
// They stop a script from posting straight to /api/chat without ever loading the page,
// and every message is also rate limited per address. The secret is made at start-up
// unless CHAT_SECRET is set, so tokens do not survive a restart.
'use strict';
const crypto = require('crypto');

const SECRET = process.env.CHAT_SECRET || crypto.randomBytes(32).toString('hex');
const TTL_MS = 30 * 60 * 1000;

function sign(payload) {
  return crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
}

function issue(now = Date.now()) {
  const payload = String(now);
  return payload + '.' + sign(payload);
}

function valid(token, now = Date.now()) {
  const [payload, mac] = String(token || '').split('.');
  if (!payload || !mac || !/^\d+$/.test(payload)) return false;
  const expected = sign(payload);
  if (mac.length !== expected.length) return false;
  if (!crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return false;
  return now - Number(payload) <= TTL_MS;
}

module.exports = { issue, valid, TTL_MS };
