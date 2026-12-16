const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'srb-chat-'));
process.env.ORDERS_FILE = path.join(tmp, 'orders.csv');
process.env.DATA_DIR = tmp;
process.env.SHOP_FILE = path.join(tmp, 'shop.json');
process.env.HANDOFFS_FILE = path.join(tmp, 'handoffs.json');
process.env.ADMIN_SETUP_TOKEN = 'test-setup-token';
delete process.env.ADMIN_PASSWORD;
fs.copyFileSync(path.join(__dirname, '..', 'data', 'shop.json'), process.env.SHOP_FILE);

const server = require('../src/server');

let base;
test.before(async () => {
  await new Promise((r) => server.listen(0, r));
  base = 'http://127.0.0.1:' + server.address().port;
});
test.after(() => server.close());

const chat = (body, headers = {}) => fetch(base + '/api/chat', {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
});

test('the chat needs a token from the page, and is limited per address', async () => {
  const noToken = await chat({ id: 'w1', text: 'مرحبا' });
  assert.strictEqual(noToken.status, 401);

  const { token } = await (await fetch(base + '/api/chat/token')).json();
  assert.ok(token.length > 20);

  const withToken = await chat({ id: 'w1', text: 'مرحبا' }, { Authorization: 'Bearer ' + token });
  assert.strictEqual(withToken.status, 200);
  assert.ok((await withToken.json()).text.length > 0);

  const forged = await chat({ id: 'w1', text: 'hi' }, { Authorization: 'Bearer 1700000000000.abc' });
  assert.strictEqual(forged.status, 401);

  // 20 messages per address per five minutes. The three requests above already count, so
  // seventeen more are allowed and the next one is refused.
  let last = 200;
  for (let i = 0; i < 17; i += 1) {
    last = (await chat({ id: 'w1', text: 'hi' }, { Authorization: 'Bearer ' + token })).status;
  }
  assert.strictEqual(last, 200);
  assert.strictEqual((await chat({ id: 'w1', text: 'hi' }, { Authorization: 'Bearer ' + token })).status, 429);
});

test('a caller from this machine creates the first owner password with no token', async () => {
  const login = (body) => fetch(base + '/api/admin/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  // The test talks to the server from the machine itself.
  assert.strictEqual((await login({ password: 'owner-pass-1' })).status, 200);
  // Once it exists, the token is no longer part of signing in.
  assert.strictEqual((await login({ password: 'owner-pass-1' })).status, 200);
});

test('a caller from anywhere else needs the setup token', () => {
  const { setupAllowed } = require('../src/admin');
  assert.strictEqual(setupAllowed('127.0.0.1', ''), true);
  assert.strictEqual(setupAllowed('::ffff:127.0.0.1', ''), true);
  assert.strictEqual(setupAllowed('203.0.113.9', ''), false);
  assert.strictEqual(setupAllowed('203.0.113.9', 'wrong'), false);
  assert.strictEqual(setupAllowed('203.0.113.9', 'test-setup-token'), true);
});
