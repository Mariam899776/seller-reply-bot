const { shop } = require('./shop-store');
const { normalize, has } = require('./arabic');
const { saveOrder } = require('./orders');
const { logHandoff } = require('./handoffs');

// One conversation state per customer, kept in memory. It holds what they picked so far
// (product, size, city) until the order is finished or they go quiet.
const sessions = new Map(); // customerId -> state

// People type city names in different spellings, and one city is known by its districts.
// Mapping them here means the delivery fee lookup always gets a real city name.
const CITY_ALIASES = {
  'القاهره': 'القاهرة', 'القاهرة': 'القاهرة', 'مدينة نصر': 'القاهرة', 'التجمع': 'القاهرة', 'مدينتي': 'القاهرة',
  'الجيزه': 'الجيزة', 'الجيزة': 'الجيزة', 'الهرم': 'الجيزة', '6 اكتوبر': 'الجيزة', 'اكتوبر': 'الجيزة',
  'اسكندريه': 'الاسكندرية', 'الاسكندريه': 'الاسكندرية', 'اسكندرية': 'الاسكندرية',
  'الشرقيه': 'الشرقية', 'الزقازيق': 'الشرقية', 'العاشر': 'الشرقية', 'بلبيس': 'الشرقية'
};

function findCity(text) {
  const t = normalize(text);
  for (const [k, v] of Object.entries(CITY_ALIASES)) if (t.includes(normalize(k))) return v;
  return null;
}
function deliveryFor(city) {
  return (city && shop.delivery.cities[city]) || shop.delivery.default;
}
function findProduct(text) {
  return shop.products.find(p => has(text, [p.name, ...p.aliases])) || null;
}
// Sizes arrive as "XL", "اكس لارج" or just "L" in a sentence, so the text is padded with
// spaces and matched that way to avoid hitting the letter inside another word.
function findSize(text, p) {
  const t = ' ' + normalize(text).replace(/[^a-z0-9 ]/g, ' ') + ' ';
  const map = { ' xl ': 'XL', ' l ': 'L', ' m ': 'M', ' s ': 'S' };
  for (const [k, v] of Object.entries(map)) if (t.includes(k) && (!p || p.sizes.includes(v))) return v;
  if (has(text, ['اكس لارج'])) return 'XL';
  if (has(text, ['لارج'])) return 'L';
  if (has(text, ['ميديم', 'وسط'])) return 'M';
  return null;
}
function findColor(text, p) {
  return (p?.colors || []).find(c => has(text, [c])) || null;
}
function stockOf(p, size) {
  const s = p.stock;
  if (s.default !== undefined) return s.default;
  return size ? (s[size] ?? 0) : Object.values(s).reduce((a, b) => a + b, 0);
}
function menu() {
  return shop.products.map(p => `• ${p.name} - ${p.price} ${shop.currency}`).join('\n');
}
function productInfo(p) {
  let m = `${p.name} بسعر ${p.price} ${shop.currency}.`;
  if (p.sizes.length) m += `\nالمقاسات: ${p.sizes.join(' / ')}`;
  if (p.colors.length) m += `\nالألوان: ${p.colors.join(' / ')}`;
  return m + '\nتحبي أعملك أوردر؟';
}

const ORDER_STEPS = ['product', 'size', 'color', 'name', 'phone', 'city', 'address'];

function nextQuestion(o) {
  const p = o.productObj;
  if (!p) return 'تحبي أنهي منتج؟\n' + menu();
  if (p.sizes.length && !o.size) return `المقاس المطلوب إيه؟ (${p.sizes.filter(s => stockOf(p, s) > 0).join(' / ')})`;
  if (p.colors.length && !o.color) return `اللون إيه؟ (${p.colors.join(' / ')})`;
  if (!o.name) return 'تمام. اسم حضرتك إيه؟';
  if (!o.phone) return 'رقم موبايل للتواصل مع المندوب؟';
  if (!o.city) return 'المحافظة أو المنطقة إيه؟';
  if (!o.address) return 'العنوان بالتفصيل (الشارع ورقم العمارة والدور)؟';
  return null;
}

function summary(o) {
  const d = deliveryFor(o.city);
  const total = o.productObj.price * o.qty + d.fee;
  return { d, total, text:
`ملخص الأوردر:
${o.qty} × ${o.productObj.name}${o.size ? ' - ' + o.size : ''}${o.color ? ' - ' + o.color : ''}
الاسم: ${o.name}
الموبايل: ${o.phone}
العنوان: ${o.address}، ${o.city}
سعر المنتج: ${o.productObj.price * o.qty} ${shop.currency}
الشحن: ${d.fee} ${shop.currency}
الإجمالي: ${total} ${shop.currency}
التوصيل ${d.days}.
اكتبي "تأكيد" لتأكيد الأوردر أو "إلغاء".` };
}

async function reply(customerId, text, channel = 'web') {
  let s = sessions.get(customerId);
  if (!s) { s = { order: null, awaiting: null, confirm: false }; sessions.set(customerId, s); }
  const t = normalize(text);

  // 1. Active order flow
  if (s.order) {
    const o = s.order;
    if (has(t, ['الغاء', 'الغي', 'cancel', 'مش عايز', 'مش عايزه'])) { s.order = null; return { text: 'تمام، لغيت الأوردر. لو احتجتي أي حاجة أنا هنا 🌷', handoff: false }; }
    if (s.confirm) {
      if (has(t, ['تاكيد', 'اكد', 'تمام', 'ok', 'اوكي', 'موافق', 'ايوه', 'اه'])) {
        const { total } = summary(o);
        await saveOrder({ channel, customerId, product: o.productObj.name, size: o.size, color: o.color, qty: o.qty,
          name: o.name, phone: o.phone, city: o.city, address: o.address, total });
        s.order = null; s.confirm = false;
        return { text: `تم تأكيد الأوردر ✅ المندوب هيكلمك قبل التوصيل. شكراً ليكي 💛`, handoff: false, orderSaved: true };
      }
      return { text: 'اكتبي "تأكيد" أو "إلغاء" من فضلك.', handoff: false };
    }
    const p = o.productObj;
    if (!p) { const np = findProduct(text); if (np) { o.productObj = np; } }
    else {
      if (p.sizes.length && !o.size) { o.size = findSize(text, p); if (o.size && stockOf(p, o.size) <= 0) { const bad = o.size; o.size = null; return { text: `للأسف مقاس ${bad} خلص. المتاح: ${p.sizes.filter(x => stockOf(p, x) > 0).join(' / ')}`, handoff: false }; } }
      else if (p.colors.length && !o.color) o.color = findColor(text, p);
      else if (!o.name) o.name = text.trim();
      else if (!o.phone) { const m = t.replace(/\s/g, '').match(/01[0125]\d{8}/); if (!m) return { text: 'الرقم ده مش صح. اكتبي رقم موبايل مصري من 11 رقم.', handoff: false }; o.phone = m[0]; }
      else if (!o.city) o.city = findCity(text) || text.trim();
      else if (!o.address) o.address = text.trim();
    }
    const q = nextQuestion(o);
    if (q) return { text: q, handoff: false };
    s.confirm = true;
    return { text: summary(o).text, handoff: false };
  }

  // 2. Intents
  if (has(t, ['شكرا', 'تسلم', 'ميرسي', 'thanks'])) return { text: 'العفو 🌷 في أي وقت.', handoff: false };
  if (has(t, ['سلام عليكم', 'السلام عليكم', 'هاي', 'hello', 'hi', 'اهلا', 'مرحبا', 'صباح', 'مساء', 'هلا']) && t.split(' ').length <= 4)
    return { text: `أهلاً بيكي في ${shop.name} 🌷\nتحبي تعرفي سعر ولا تعملي أوردر؟\n${menu()}`, handoff: false };

  const p = findProduct(text);
  const size = findSize(text, p);
  const city = findCity(text);

  if (has(t, ['عايز اطلب', 'عايزه اطلب', 'اطلب', 'احجز', 'اوردر', 'order', 'خدلي', 'هاخد', 'عايزه اشتري', 'عايز اشتري', 'عاوزه', 'عايزه', 'عايز'])) {
    s.order = { productObj: p, size, color: findColor(text, p), qty: 1 };
    const q = nextQuestion(s.order);
    return { text: q, handoff: false };
  }
  if (has(t, ['شحن', 'توصيل', 'ديليفري', 'delivery', 'توصلوا', 'بتوصلوا'])) {
    const d = deliveryFor(city);
    return { text: city ? `الشحن لـ${city}: ${d.fee} ${shop.currency}، والتوصيل ${d.days}.` : `الشحن بيبدأ من 45 ${shop.currency} حسب المحافظة (القاهرة والجيزة 45، الشرقية 50، الاسكندرية 55، باقي المحافظات ${shop.delivery.default.fee}).\nقوليلي محافظتك أحسبهالك.`, handoff: false };
  }
  if (p && has(t, ['مقاس', 'مقاسات', 'size', 'متاح', 'موجود', 'فيه'])) {
    if (size) return { text: stockOf(p, size) > 0 ? `${p.name} مقاس ${size} متاح ✅` : `للأسف ${p.name} مقاس ${size} خلص. المتاح: ${p.sizes.filter(x => stockOf(p, x) > 0).join(' / ')}`, handoff: false };
    return { text: p.sizes.length ? `${p.name} متاح بمقاسات: ${p.sizes.filter(x => stockOf(p, x) > 0).join(' / ')}` : `${p.name} متاحة ✅`, handoff: false };
  }
  if (p && has(t, ['لون', 'الوان', 'ألوان'])) return { text: `ألوان ${p.name}: ${p.colors.join(' / ')}`, handoff: false };
  if (p && has(t, ['سعر', 'بكام', 'بكم', 'كام', 'price', 'تمن', 'ثمن', 'اسعار'])) return { text: productInfo(p), handoff: false };
  if (has(t, ['سعر', 'بكام', 'بكم', 'اسعار', 'price', 'كاتلوج', 'منتجات', 'عندكم ايه', 'المتاح']))
    return { text: `دي منتجاتنا:\n${menu()}\nاسألي عن أي منتج بالتفصيل.`, handoff: false };
  if (has(t, ['دفع', 'فودافون', 'كاش', 'انستا باي', 'instapay', 'عند الاستلام'])) return { text: `طرق الدفع: ${shop.payment}.`, handoff: false };
  if (has(t, ['استبدال', 'استرجاع', 'ارجاع', 'return', 'اغير'])) return { text: shop.returns, handoff: false };
  if (has(t, ['مواعيد', 'فاتحين', 'ساعات', 'امتى'])) return { text: `مواعيدنا: ${shop.hours}.`, handoff: false };
  if (has(t, ['فين', 'عنوان', 'لوكيشن', 'فرع'])) return { text: shop.location + '.', handoff: false };
  if (p) return { text: productInfo(p), handoff: false };

  // 3. Unknown -> hand off to the owner instead of guessing (and keep it for the dashboard)
  await logHandoff({ channel, customerId, text });
  return { text: 'خليني أحول سؤالك لصاحب المحل يرد عليكي في أقرب وقت 🙏', handoff: true };
}

module.exports = { reply, sessions };
