const test = require('node:test');
const assert = require('node:assert');
const { fresh } = require('./helpers');
const { reply } = require('../src/bot');
const orders = require('../src/orders');

test.before(fresh);

test('price question', async () => assert.match((await reply('a', 'بكام الهودي؟')).text, /450/));
test('spelling variants', async () => assert.match((await reply('b', 'سعر التيشرت ايه')).text, /220/));
test('sold out size', async () => assert.match((await reply('c', 'الهودي مقاس XL موجود؟')).text, /خلص/));
test('delivery city', async () => assert.match((await reply('d', 'الشحن للزقازيق كام؟')).text, /50/));
test('unknown goes to owner', async () => assert.strictEqual((await reply('e', 'عندكم ماكينة قهوة؟')).handoff, true));

test('full order flow saves the order in the database', async () => {
  const id = 'f';
  await reply(id, 'عايزه اطلب هودي');
  await reply(id, 'L');
  await reply(id, 'اسود');
  await reply(id, 'سارة أحمد');
  assert.match((await reply(id, '123')).text, /مش صح/);
  await reply(id, '01012345678');
  await reply(id, 'الزقازيق');
  const sum = await reply(id, 'شارع الجلاء عمارة 5');
  assert.match(sum.text, /500/); // 450 + 50 shipping
  const done = await reply(id, 'تأكيد');
  assert.ok(done.orderSaved);
  const rows = await orders.readAll();
  assert.ok(rows.some(o => o.phone === '01012345678' && o.total === 500 && o.status === 'new'));
});

test('cancel mid order', async () => {
  await reply('g', 'عايز اطلب شنطة');
  assert.match((await reply('g', 'الغاء')).text, /لغيت/);
});
