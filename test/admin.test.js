const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'srb-admin-'));
process.env.ORDERS_FILE = path.join(tmp, 'orders.csv');
process.env.DATA_DIR = tmp;
process.env.SHOP_FILE = path.join(tmp, 'shop.json');
process.env.HANDOFFS_FILE = path.join(tmp, 'handoffs.json');
fs.copyFileSync(path.join(__dirname, '..', 'data', 'shop.json'), process.env.SHOP_FILE);

const admin = require('../src/admin');
const orders = require('../src/orders');
const shopStore = require('../src/shop-store');
const server = require('../src/server');

test('first password becomes the owner password', () => {
  assert.strictEqual(admin.isSet(), false);
  assert.strictEqual(admin.setPassword('123'), 'The password needs at least 6 characters.');
  assert.strictEqual(admin.setPassword('shop-pass-1'), null);
  assert.strictEqual(admin.isSet(), true);
  assert.strictEqual(admin.passwordOk('shop-pass-1'), true);
  assert.strictEqual(admin.passwordOk('wrong-pass'), false);
  assert.strictEqual(admin.passwordOk(''), false);
});

test('orders get an id and a status, and the CSV keeps the Arabic fields', () => {
  const o = orders.saveOrder({ channel: 'instagram', customerId: 'u1', product: 'هودي قطن', size: 'L', color: 'أسود', qty: 2, name: 'سارة, أحمد', phone: '01012345678', city: 'القاهرة', address: 'شارع 9، عمارة 3', total: 945 });
  assert.match(o.id, /^ORD-/);
  assert.strictEqual(o.status, 'new');
  const rows = orders.readAll();
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].name, 'سارة, أحمد');
  assert.strictEqual(rows[0].total, 945);
});

test('status change, stats and delete', () => {
  orders.saveOrder({ product: 'تيشيرت أوفر سايز', qty: 1, name: 'منى', phone: '01099998888', city: 'الجيزة', address: 'الدقي', total: 265 });
  const all = orders.readAll();
  assert.strictEqual(orders.setStatus(all[0].id, 'shipped').order.status, 'shipped');
  assert.match(orders.setStatus(all[0].id, 'nonsense').error, /Unknown status/);
  const st = orders.stats();
  assert.strictEqual(st.total, 2);
  assert.strictEqual(st.byStatus.shipped, 1);
  assert.strictEqual(st.byStatus.new, 1);
  assert.strictEqual(st.revenue, 945 + 265);
  assert.strictEqual(orders.remove(all[0].id).ok, true);
  assert.strictEqual(orders.readAll().length, 1);
});

test('a CSV from the old version (no id, no status) still loads', () => {
  const old = '\uFEFF' + 'time,channel,customer_id,product,size,color,qty,name,phone,city,address,total\n' +
    '"2026-12-01T10:00:00.000Z","web","x","هودي","M","أسود","1","نور","01000000000","القاهرة","عباس","510"\n';
  const f = path.join(tmp, 'legacy.csv');
  fs.writeFileSync(f, old);
  const prev = process.env.ORDERS_FILE;
  process.env.ORDERS_FILE = f;
  const rows = orders.readAll();
  process.env.ORDERS_FILE = prev;
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].name, 'نور');
  assert.strictEqual(rows[0].status, 'new');
  assert.ok(rows[0].id);
});

test('shop validation rejects bad prices and duplicate ids, and saves good edits', () => {
  const bad = { name: 'ستايل مريم', products: [{ id: 'a', name: 'هودي', price: 0 }, { id: 'a', name: 'تيشيرت', price: 200 }] };
  const r = shopStore.validate(bad);
  assert.ok(r.errors.some(e => /price/.test(e)));
  assert.ok(r.errors.some(e => /share the code/.test(e)));
  assert.match(shopStore.save(bad).errors.join(' '), /price/);

  const good = JSON.parse(fs.readFileSync(process.env.SHOP_FILE, 'utf8'));
  good.products[0].price = 480;
  const saved = shopStore.save(good);
  assert.ok(saved.shop);
  assert.strictEqual(shopStore.shop.products[0].price, 480);
  assert.strictEqual(JSON.parse(fs.readFileSync(process.env.SHOP_FILE, 'utf8')).products[0].price, 480);
});

test('the dashboard API guards every route and works after login', async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    let res = await fetch(base + '/api/admin/state');
    assert.deepStrictEqual(await res.json(), { passwordSet: true, authed: false });

    res = await fetch(base + '/api/admin/orders');
    assert.strictEqual(res.status, 401);

    res = await fetch(base + '/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'nope-nope' }) });
    assert.strictEqual(res.status, 401);

    res = await fetch(base + '/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'shop-pass-1' }) });
    assert.strictEqual(res.status, 200);
    const raw = res.headers.getSetCookie ? res.headers.getSetCookie()[0] : res.headers.get('set-cookie');
    const cookie = raw.split(';')[0];
    assert.match(cookie, /^srb_admin=/);
    const h = { 'Content-Type': 'application/json', cookie };

    res = await fetch(base + '/api/admin/orders', { headers: h });
    const list = await res.json();
    assert.strictEqual(list.orders.length, 1);
    assert.ok(list.statuses.includes('shipped'));

    res = await fetch(base + '/api/admin/orders/' + list.orders[0].id + '/status', { method: 'POST', headers: h, body: JSON.stringify({ status: 'done' }) });
    assert.strictEqual((await res.json()).order.status, 'done');

    res = await fetch(base + '/api/admin/orders.csv', { headers: h });
    assert.match(res.headers.get('content-type'), /text\/csv/);
    assert.match(await res.text(), /تيشيرت/);

    res = await fetch(base + '/api/admin/shop', { method: 'PUT', headers: h, body: JSON.stringify({ shop: { name: 'ستايل مريم', products: [] } }) });
    assert.strictEqual(res.status, 400);

    res = await fetch(base + '/admin.html');
    assert.strictEqual(res.status, 200);
    assert.match(await res.text(), /Shop dashboard/);
  } finally {
    server.close();
  }
});
