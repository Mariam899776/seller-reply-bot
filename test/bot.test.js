const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
process.env.ORDERS_FILE = path.join(os.tmpdir(), 'orders-test-' + Date.now() + '.csv');
const { reply } = require('../src/bot');

test('price question', () => assert.match(reply('a', 'بكام الهودي؟').text, /450/));
test('spelling variants', () => assert.match(reply('b', 'سعر التيشرت ايه').text, /220/));
test('sold out size', () => assert.match(reply('c', 'الهودي مقاس XL موجود؟').text, /خلص/));
test('delivery city', () => assert.match(reply('d', 'الشحن للزقازيق كام؟').text, /50/));
test('unknown goes to owner', () => assert.strictEqual(reply('e', 'عندكم ماكينة قهوة؟').handoff, true));
test('full order flow saves CSV', () => {
  const id = 'f';
  reply(id, 'عايزه اطلب هودي');
  reply(id, 'L');
  reply(id, 'اسود');
  reply(id, 'سارة أحمد');
  assert.match(reply(id, '123').text, /مش صح/);
  reply(id, '01012345678');
  reply(id, 'الزقازيق');
  const sum = reply(id, 'شارع الجلاء عمارة 5');
  assert.match(sum.text, /500/); // 450 + 50 shipping
  const done = reply(id, 'تأكيد');
  assert.ok(done.orderSaved);
  assert.match(fs.readFileSync(process.env.ORDERS_FILE, 'utf8'), /01012345678/);
});
test('cancel mid order', () => {
  reply('g', 'عايز اطلب شنطة'); assert.match(reply('g', 'الغاء').text, /لغيت/);
});
