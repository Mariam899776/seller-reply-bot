// Zero-dependency server: web demo + /api/chat + Meta (Instagram/Messenger) webhook + owner dashboard.
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { reply } = require('./bot');
const admin = require('./admin');
const chatToken = require('./chat-token');
const orders = require('./orders');
const shopStore = require('./shop-store');
const handoffs = require('./handoffs');

const PORT = process.env.PORT || 3000;
const VERIFY_TOKEN = process.env.VERIFY_TOKEN || 'change-me';
const PAGE_TOKEN = process.env.PAGE_ACCESS_TOKEN || '';
const APP_SECRET = process.env.META_APP_SECRET || '';
const PUBLIC = path.join(__dirname, '..', 'public');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8'
};

function body(req) {
  return new Promise(r => {
    let d = '';
    req.on('data', c => {
      d += c;
      if (d.length > 1e6) { d = ''; req.destroy(); }
    });
    req.on('end', () => { try { r(JSON.parse(d || '{}')); } catch { r({}); } });
  });
}

// Meta signs the exact bytes it sent, so the check has to run on the raw body
// before it is parsed. With no META_APP_SECRET and no page token there is nothing
// to check against, which is the local demo case.
function bodyRaw(req) {
  return new Promise(r => {
    let d = '';
    req.on('data', c => {
      d += c;
      if (d.length > 1e6) { d = ''; req.destroy(); }
    });
    req.on('end', () => r(d));
  });
}

function signatureOk(raw, header) {
  if (!APP_SECRET) return !PAGE_TOKEN;
  if (!header || !header.startsWith('sha256=')) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', APP_SECRET).update(raw).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(header);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function send(res, code, obj, headers) {
  res.writeHead(code, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, headers || {}));
  res.end(JSON.stringify(obj));
}

// The address the proxy appended. A caller can type anything into x-forwarded-for, and
// the proxy puts the real address at the end, so only the last entry is used.
const ipOf = req => {
  const parts = String(req.headers['x-forwarded-for'] || '').split(',').map(p => p.trim()).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : (req.socket.remoteAddress || '');
};

// The demo chat is public, so each address gets a fixed number of messages per window.
const chatBuckets = new Map(); // ip -> {count, reset}
function chatLimited(ip, limit = 20, windowMs = 5 * 60 * 1000) {
  const now = Date.now();
  let b = chatBuckets.get(ip);
  if (!b || now > b.reset) { b = { count: 0, reset: now + windowMs }; chatBuckets.set(ip, b); }
  b.count++;
  if (chatBuckets.size > 5000) for (const [k, v] of chatBuckets) if (now > v.reset) chatBuckets.delete(k);
  return b.count > limit;
}

async function sendToMeta(psid, text) {
  if (!PAGE_TOKEN) return console.log('[no PAGE_ACCESS_TOKEN] would send to', psid, ':', text);
  await fetch(`https://graph.facebook.com/v19.0/me/messages?access_token=${PAGE_TOKEN}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ recipient: { id: psid }, message: { text } })
  });
}

// ---- owner dashboard API (everything under /api/admin except state/login is guarded) ----
async function adminApi(req, res, url, m) {
  const p = url.pathname;

  if (p === '/api/admin/state' && m === 'GET') return send(res, 200, admin.state(req));

  if (p === '/api/admin/login' && m === 'POST') {
    if (admin.loginLimited(ipOf(req))) return send(res, 429, { error: 'Too many attempts. Wait 5 minutes and try again.' });
    const b = await body(req);
    const pw = String(b.password || '');
    if (!admin.isSet()) {
      // A fresh deployment: the first password only counts with ADMIN_SETUP_TOKEN.
      if (!admin.setupAllowed(ipOf(req), b.setup_token)) {
        return send(res, 403, { error: 'This deployment has no owner yet. Set ADMIN_SETUP_TOKEN and enter it to create one.' });
      }
      const err = admin.setPassword(pw);
      if (err) return send(res, 400, { error: err });
    } else if (!admin.passwordOk(pw)) {
      return send(res, 401, { error: 'Wrong password.' });
    }
    return send(res, 200, { ok: true }, { 'Set-Cookie': admin.cookieHeader(req, admin.issue(), 43200) });
  }

  if (p === '/api/admin/logout' && m === 'POST') {
    admin.logout(req);
    return send(res, 200, { ok: true }, { 'Set-Cookie': admin.cookieHeader(req, '', 0) });
  }

  if (!admin.authed(req)) return send(res, 401, { error: 'Please sign in.' });

  if (p === '/api/admin/password' && m === 'POST') {
    const b = await body(req);
    if (!admin.passwordOk(String(b.current || ''))) return send(res, 401, { error: 'The current password is wrong.' });
    const err = admin.setPassword(String(b.next || ''));
    if (err) return send(res, 400, { error: err });
    return send(res, 200, { ok: true });
  }

  if (p === '/api/admin/stats' && m === 'GET') {
    return send(res, 200, { stats: orders.stats(), handoffs: handoffs.readAll().length, shop: shopStore.shop.name, currency: shopStore.shop.currency });
  }

  if (p === '/api/admin/orders' && m === 'GET') {
    const status = url.searchParams.get('status') || '';
    const q = (url.searchParams.get('q') || '').trim().toLowerCase();
    let rows = orders.readAll().slice().reverse();
    if (status) rows = rows.filter(o => o.status === status);
    if (q) rows = rows.filter(o => [o.id, o.name, o.phone, o.city, o.product, o.address]
      .join(' ').toLowerCase().includes(q));
    return send(res, 200, { orders: rows, statuses: orders.STATUSES });
  }

  const statusMatch = /^\/api\/admin\/orders\/([^/]+)\/status$/.exec(p);
  if (statusMatch && m === 'POST') {
    const b = await body(req);
    const r = orders.setStatus(decodeURIComponent(statusMatch[1]), String(b.status || ''));
    return r.error ? send(res, 400, r) : send(res, 200, r);
  }

  const orderMatch = /^\/api\/admin\/orders\/([^/]+)$/.exec(p);
  if (orderMatch && m === 'DELETE') {
    const r = orders.remove(decodeURIComponent(orderMatch[1]));
    return r.error ? send(res, 404, r) : send(res, 200, r);
  }

  if (p === '/api/admin/orders.csv' && m === 'GET') {
    const rows = orders.readAll();
    const cols = orders.COLS;
    const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
    const csv = '\uFEFF' + cols.join(',') + '\n' + rows.map(o => cols.map(c => q(o[c])).join(',')).join('\n') + '\n';
    res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="orders-' + new Date().toISOString().slice(0, 10) + '.csv"'
    });
    return res.end(csv);
  }

  if (p === '/api/admin/shop' && m === 'GET') return send(res, 200, { shop: shopStore.shop });

  if (p === '/api/admin/shop' && m === 'PUT') {
    const b = await body(req);
    const r = shopStore.save(b.shop || b);
    return r.errors ? send(res, 400, { errors: r.errors }) : send(res, 200, { shop: r.shop });
  }

  if (p === '/api/admin/handoffs' && m === 'GET') return send(res, 200, { handoffs: handoffs.readAll().slice().reverse() });

  if (p === '/api/admin/handoffs' && m === 'DELETE') { handoffs.clear(); return send(res, 200, { ok: true }); }

  return send(res, 404, { error: 'not found' });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const m = req.method;

  if (url.pathname.startsWith('/api/admin')) return adminApi(req, res, url, m);

  if (m === 'GET' && url.pathname === '/webhook') {          // Meta verification handshake
    return url.searchParams.get('hub.verify_token') === VERIFY_TOKEN
      ? (res.writeHead(200), res.end(url.searchParams.get('hub.challenge'))) : (res.writeHead(403), res.end());
  }
  if (m === 'POST' && url.pathname === '/webhook') {         // incoming IG/Messenger messages
    const raw = await bodyRaw(req);
    if (!signatureOk(raw, req.headers['x-hub-signature-256'])) {
      // Either the secret is missing on a connected page, or the request did not come from Meta.
      console.error('[webhook] rejected a request with a bad or missing signature');
      return send(res, 403, { error: 'bad_signature' });
    }
    let b = {};
    try { b = JSON.parse(raw || '{}'); } catch { b = {}; }
    res.writeHead(200); res.end('ok');
    for (const e of b.entry || []) for (const msg of e.messaging || []) {
      if (msg.message?.text && !msg.message.is_echo) {
        const r = reply(msg.sender.id, msg.message.text, b.object === 'instagram' ? 'instagram' : 'facebook');
        await sendToMeta(msg.sender.id, r.text);
        if (r.handoff) console.log('[HANDOFF] customer', msg.sender.id, 'asked:', msg.message.text);
      }
    }
    return;
  }
  if (m === 'GET' && url.pathname === '/api/chat/token') {
    return send(res, 200, { token: chatToken.issue(), ttl_ms: chatToken.TTL_MS });
  }
  if (m === 'POST' && url.pathname === '/api/chat') {
    // The page asks for a token when it loads, and every address is limited, so the demo
    // cannot be used as a free reply engine by a script.
    if (chatLimited(ipOf(req))) return send(res, 429, { error: 'Too many messages. Try again in a few minutes.' });
    const auth = String(req.headers.authorization || '');
    if (!chatToken.valid(auth.startsWith('Bearer ') ? auth.slice(7) : '')) {
      return send(res, 401, { error: 'Open the demo page to chat.' });
    }
    const b = await body(req);
    const text = String(b.text || '');
    if (text.length > 500) return send(res, 413, { error: 'That message is too long.' });
    return send(res, 200, reply(String(b.id || 'web'), text, 'web'));
  }

  let file = url.pathname === '/' ? '/index.html' : url.pathname;
  if (file === '/admin' || file === '/admin/') file = '/admin.html';
  const full = path.join(PUBLIC, path.normalize(file).replace(/^([.][.][/\\])+/, ''));
  if (!full.startsWith(PUBLIC) || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('not found');
  }
  res.writeHead(200, {
    'Content-Type': TYPES[path.extname(full)] || 'application/octet-stream',
    'Cache-Control': file === '/admin.html' ? 'no-store' : 'public, max-age=300',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer'
  });
  res.end(fs.readFileSync(full));
});

if (require.main === module) {
  server.listen(PORT, () => console.log('http://localhost:' + PORT +
    (admin.isSet() ? '' : ' (first password you set in /admin becomes the owner password)')));
}

module.exports = server;
