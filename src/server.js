// Zero-dependency server: web demo + /api/chat + Meta (Instagram/Messenger) webhook.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { reply } = require('./bot');

const PORT = process.env.PORT || 3000;
const VERIFY_TOKEN = process.env.VERIFY_TOKEN || 'change-me';
const PAGE_TOKEN = process.env.PAGE_ACCESS_TOKEN || '';

function body(req) {
  return new Promise(r => { let d = ''; req.on('data', c => (d += c)); req.on('end', () => { try { r(JSON.parse(d || '{}')); } catch { r({}); } }); });
}
const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); };

async function sendToMeta(psid, text) {
  if (!PAGE_TOKEN) return console.log('[no PAGE_ACCESS_TOKEN] would send to', psid, ':', text);
  await fetch(`https://graph.facebook.com/v19.0/me/messages?access_token=${PAGE_TOKEN}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ recipient: { id: psid }, message: { text } })
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'GET' && url.pathname === '/webhook') {          // Meta verification handshake
    return url.searchParams.get('hub.verify_token') === VERIFY_TOKEN
      ? (res.writeHead(200), res.end(url.searchParams.get('hub.challenge'))) : (res.writeHead(403), res.end());
  }
  if (req.method === 'POST' && url.pathname === '/webhook') {         // incoming IG/Messenger messages
    const b = await body(req);
    res.writeHead(200); res.end('ok');
    for (const e of b.entry || []) for (const m of e.messaging || []) {
      if (m.message?.text && !m.message.is_echo) {
        const r = reply(m.sender.id, m.message.text, b.object === 'instagram' ? 'instagram' : 'facebook');
        await sendToMeta(m.sender.id, r.text);
        if (r.handoff) console.log('[HANDOFF] customer', m.sender.id, 'asked:', m.message.text);
      }
    }
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/chat') {
    const b = await body(req);
    return json(res, 200, reply(String(b.id || 'web'), String(b.text || ''), 'web'));
  }
  const file = path.join(__dirname, '..', 'public', url.pathname === '/' ? 'index.html' : url.pathname);
  if (file.startsWith(path.join(__dirname, '..', 'public')) && fs.existsSync(file)) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(fs.readFileSync(file));
  }
  res.writeHead(404); res.end('not found');
});
if (require.main === module) server.listen(PORT, () => console.log('http://localhost:' + PORT));
module.exports = server;
