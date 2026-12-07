// Owner dashboard. Talks to /api/admin/* on the same server; no build step, no libraries.
'use strict';

const $ = id => document.getElementById(id);
const api = async (path, opts = {}) => {
  const res = await fetch(path, Object.assign({ credentials: 'same-origin', headers: { 'Content-Type': 'application/json' } }, opts));
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'خطأ'), { data, status: res.status });
  return data;
};
const el = (tag, props, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined) n.setAttribute(k, v);
  }
  kids.flat().forEach(k => { if (k === null || k === undefined) return; n.append(k.nodeType ? k : document.createTextNode(String(k))); });
  return n;
};
const STATUS_AR = { new: 'جديد', confirmed: 'متأكد', shipped: 'اتشحن', done: 'اتسلّم', cancelled: 'ملغي' };
const fmt = n => { const v = Number(n); return Number.isFinite(v) ? v.toLocaleString('ar-EG', { maximumFractionDigits: 2 }) : '0'; };
let CUR = 'جنيه';
const when = iso => {
  const d = new Date(iso);
  if (isNaN(d)) return '';
  return d.toLocaleString('ar-EG', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};
let toastTimer;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), 2600);
}

let draft = null;      // working copy of the shop while editing
let orderFilter = '';
let orderQuery = '';

/* ---------- boot ---------- */
async function boot() {
  const s = await api('/api/admin/state');
  if (!s.passwordSet) {
    $('loginTitle').textContent = 'أول مرة: اختاري كلمة سر';
    $('loginHint').textContent = 'كلمة السر دي بتاعتك لوحدك. أول واحدة تكتبيها هي اللي هتفتح اللوحة بعد كده.';
  }
  if (s.authed) return openApp();
  showLogin();
}
function showLogin() {
  $('app').classList.add('hidden');
  $('login').classList.remove('hidden');
  setTimeout(() => $('password').focus(), 50);
}
async function openApp() {
  $('login').classList.add('hidden');
  $('app').classList.remove('hidden');
  await loadShop();
  await loadOverview();
}

$('loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  $('loginErr').textContent = '';
  try {
    await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ password: $('password').value }) });
    $('password').value = '';
    openApp();
  } catch (err) {
    $('loginErr').textContent = err.message;
  }
});

$('logout').addEventListener('click', async () => {
  await api('/api/admin/logout', { method: 'POST' }).catch(() => {});
  showLogin();
});

document.querySelectorAll('.nav').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
function showTab(name) {
  document.querySelectorAll('.nav').forEach(n => n.classList.toggle('on', n.dataset.tab === name));
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('on', t.id === 'tab-' + name));
  if (name === 'orders') loadOrders();
  if (name === 'handoffs') loadHandoffs();
  if (name === 'overview') loadOverview();
}

/* ---------- overview ---------- */
async function loadOverview() {
  const d = await api('/api/admin/stats');
  const st = d.stats;
  if (d.currency) CUR = d.currency;
  $('shopName').textContent = d.shop || 'المحل';
  const newN = st.byStatus.new || 0;
  const pill = $('newCount');
  pill.textContent = fmt(newN);
  pill.classList.toggle('hidden', !newN);
  const hpill = $('handoffCount');
  hpill.textContent = fmt(d.handoffs);
  hpill.classList.toggle('hidden', !d.handoffs);

  const cards = [
    ['أوردرات جديدة', newN],
    ['أوردرات النهاردة', st.today],
    ['إجمالي الأوردرات', st.total],
    ['إجمالي المبيعات (' + CUR + ')', st.revenue]
  ];
  $('statCards').replaceChildren(...cards.map(([label, val]) => el('div', { class: 'stat' },
    el('b', { text: fmt(val) }), el('span', { text: label }))));

  $('topProducts').replaceChildren(...(st.top.length
    ? st.top.map(p => el('div', { class: 'item' },
        el('div', { class: 'top' }, el('span', { class: 'title', text: p.product }),
          el('span', { class: 'meta', text: fmt(p.qty) + ' قطعة' }))))
    : [el('p', { class: 'hint', text: 'لسه مفيش أوردرات.' })]));

  const recent = await api('/api/admin/orders');
  $('recentOrders').replaceChildren(...(recent.orders.slice(0, 5).map(orderCard).length
    ? recent.orders.slice(0, 5).map(orderCard)
    : [el('p', { class: 'hint', text: 'لسه مفيش أوردرات.' })]));
}

/* ---------- orders ---------- */
function orderCard(o) {
  const next = { new: 'confirmed', confirmed: 'shipped', shipped: 'done' }[o.status];
  return el('div', { class: 'item' },
    el('div', { class: 'top' },
      el('span', { class: 'title', text: `${o.qty} × ${o.product || '—'}${o.size ? ' - ' + o.size : ''}${o.color ? ' - ' + o.color : ''}` }),
      el('span', { class: 'tag ' + o.status, text: STATUS_AR[o.status] || o.status })),
    el('div', { class: 'meta' },
      `${o.name || '—'} · `, el('a', { href: 'tel:' + o.phone, text: o.phone || '—' }),
      ` · ${o.city || '—'} · ${o.address || '—'}`, el('br'),
      `${fmt(o.total)} ${CUR} · ${when(o.time)} · ${o.channel || 'web'} · ${o.id}`),
    el('div', { class: 'acts' },
      next ? el('button', { class: 'btn sm', text: 'علّمي: ' + STATUS_AR[next], onclick: () => setStatus(o.id, next) }) : null,
      o.status !== 'cancelled' ? el('button', { class: 'btn sm danger', text: 'إلغاء', onclick: () => setStatus(o.id, 'cancelled') }) : null,
      el('button', { class: 'btn sm danger', text: 'حذف', onclick: () => removeOrder(o.id) })));
}

async function loadOrders() {
  const qs = new URLSearchParams();
  if (orderFilter) qs.set('status', orderFilter);
  if (orderQuery) qs.set('q', orderQuery);
  const d = await api('/api/admin/orders?' + qs.toString());
  const chips = [['', 'الكل'], ...Object.entries(STATUS_AR)].map(([k, label]) =>
    el('button', { class: 'chip' + (orderFilter === k ? ' on' : ''), text: label, onclick: () => { orderFilter = k; loadOrders(); } }));
  $('statusChips').replaceChildren(...chips);
  $('ordersList').replaceChildren(...(d.orders.length
    ? d.orders.map(orderCard)
    : [el('p', { class: 'hint', text: 'مفيش أوردرات في القسم ده.' })]));
}

async function setStatus(id, status) {
  try {
    await api('/api/admin/orders/' + encodeURIComponent(id) + '/status', { method: 'POST', body: JSON.stringify({ status }) });
    toast('اتحدث');
    loadOrders();
    loadOverview();
  } catch (e) { toast(e.message); }
}
async function removeOrder(id) {
  if (!confirm('تحذفي الأوردر نهائي؟')) return;
  try {
    await api('/api/admin/orders/' + encodeURIComponent(id), { method: 'DELETE' });
    toast('اتحذف');
    loadOrders();
    loadOverview();
  } catch (e) { toast(e.message); }
}
let searchTimer;
$('orderSearch').addEventListener('input', e => {
  clearTimeout(searchTimer);
  const v = e.target.value.trim();
  searchTimer = setTimeout(() => { orderQuery = v; loadOrders(); }, 250);
});

/* ---------- shop + products ---------- */
async function loadShop() {
  const d = await api('/api/admin/shop');
  draft = JSON.parse(JSON.stringify(d.shop));
  renderProducts();
  renderSettings();
}
function renderProducts() {
  $('productsList').replaceChildren(...draft.products.map((p, i) => {
    const stockStr = Object.entries(p.stock || {}).map(([k, v]) => k + ':' + v).join(', ');
    return el('div', { class: 'item' },
      el('div', { class: 'mini' },
        el('label', {}, 'الاسم', el('input', { class: 'input', value: p.name, oninput: e => { p.name = e.target.value; } })),
        el('label', {}, 'السعر', el('input', { class: 'input', type: 'number', min: '0', step: '1', value: p.price, oninput: e => { p.price = e.target.value; } })),
        el('label', {}, 'المقاسات (بفاصلة)', el('input', { class: 'input', value: p.sizes.join(', '), oninput: e => { p.sizes = split(e.target.value); } })),
        el('label', {}, 'الألوان (بفاصلة)', el('input', { class: 'input', value: p.colors.join(', '), oninput: e => { p.colors = split(e.target.value); } })),
        el('label', {}, 'الكميات (مثال M:5, L:3)', el('input', { class: 'input', value: stockStr, oninput: e => { p.stock = parseStock(e.target.value); } }))),
      el('div', { class: 'meta', text: 'كود المنتج: ' + p.id }),
      el('div', { class: 'acts' },
        el('button', { class: 'btn sm danger', text: 'حذف المنتج', onclick: () => { draft.products.splice(i, 1); renderProducts(); } })));
  }));
}
const split = v => String(v || '').split(/[,،]/).map(s => s.trim()).filter(Boolean);
function parseStock(v) {
  const out = {};
  String(v || '').split(/[,،]/).forEach(part => {
    const [k, n] = part.split(':').map(s => (s || '').trim());
    if (k) out[k] = Number(n) || 0;
  });
  return Object.keys(out).length ? out : { default: 0 };
}
function renderSettings() {
  $('sName').value = draft.name || '';
  $('sCurrency').value = draft.currency || '';
  $('sHours').value = draft.hours || '';
  $('sLocation').value = draft.location || '';
  $('sPayment').value = draft.payment || '';
  $('sReturns').value = draft.returns || '';
  $('dFee').value = draft.delivery.default.fee;
  $('dDays').value = draft.delivery.default.days || '';
  renderCities();
}
function renderCities() {
  const entries = Object.entries(draft.delivery.cities);
  $('citiesList').replaceChildren(...entries.map(([city, v], i) => el('div', { class: 'city' },
    el('label', {}, 'المحافظة', el('input', { class: 'input', value: city, oninput: e => renameCity(city, e.target.value) })),
    el('label', {}, 'الشحن', el('input', { class: 'input', type: 'number', min: '0', value: v.fee, oninput: e => { v.fee = Number(e.target.value) || 0; } })),
    el('label', {}, 'المدة', el('input', { class: 'input', value: v.days || '', oninput: e => { v.days = e.target.value; } })),
    el('button', { class: 'btn sm danger', text: 'حذف', onclick: () => { delete draft.delivery.cities[city]; renderCities(); } }))));
}
function renameCity(from, to) {
  const cities = draft.delivery.cities;
  const v = cities[from];
  delete cities[from];
  if (to.trim()) cities[to.trim()] = v;
}
$('addCity').addEventListener('click', () => {
  const name = prompt('اسم المحافظة؟');
  if (!name || !name.trim()) return;
  draft.delivery.cities[name.trim()] = { fee: draft.delivery.default.fee, days: draft.delivery.default.days };
  renderCities();
});
$('addProduct').addEventListener('click', () => {
  draft.products.push({ id: 'p' + Date.now().toString(36), name: '', aliases: [], price: 0, sizes: [], colors: [], stock: { default: 0 } });
  renderProducts();
});
$('saveShop').addEventListener('click', saveAll);
$('saveSettings').addEventListener('click', saveAll);
async function saveAll() {
  $('productsErr').textContent = '';
  $('shopErr').textContent = '';
  draft.name = $('sName').value;
  draft.currency = $('sCurrency').value;
  draft.hours = $('sHours').value;
  draft.location = $('sLocation').value;
  draft.payment = $('sPayment').value;
  draft.returns = $('sReturns').value;
  draft.delivery.default.fee = Number($('dFee').value) || 0;
  draft.delivery.default.days = $('dDays').value;
  try {
    const d = await api('/api/admin/shop', { method: 'PUT', body: JSON.stringify({ shop: draft }) });
    draft = JSON.parse(JSON.stringify(d.shop));
    renderProducts();
    renderSettings();
    $('shopName').textContent = draft.name;
    toast('اتحفظ');
  } catch (e) {
    const msg = (e.data && e.data.errors ? e.data.errors.join(' ') : e.message);
    $('productsErr').textContent = msg;
    $('shopErr').textContent = msg;
    toast('محتاج تصحيح');
  }
}

/* ---------- handoffs ---------- */
async function loadHandoffs() {
  const d = await api('/api/admin/handoffs');
  $('handoffsList').replaceChildren(...(d.handoffs.length
    ? d.handoffs.map(h => el('div', { class: 'item' },
        el('div', { class: 'top' }, el('span', { class: 'title', text: h.text }), el('span', { class: 'tag', text: h.channel })),
        el('div', { class: 'meta', text: when(h.time) + ' · ' + h.customerId })))
    : [el('p', { class: 'hint', text: 'مفيش أسئلة محتاجة رد.' })]));
}
$('clearHandoffs').addEventListener('click', async () => {
  if (!confirm('تفضّي القائمة؟')) return;
  await api('/api/admin/handoffs', { method: 'DELETE' });
  loadHandoffs();
  loadOverview();
});

/* ---------- account ---------- */
$('changePw').addEventListener('click', async () => {
  $('pwErr').textContent = '';
  $('pwOk').textContent = '';
  try {
    await api('/api/admin/password', { method: 'POST', body: JSON.stringify({ current: $('curPw').value, next: $('newPw').value }) });
    $('curPw').value = '';
    $('newPw').value = '';
    $('pwOk').textContent = 'اتغيرت. استخدمي الجديدة بعد كده.';
  } catch (e) {
    $('pwErr').textContent = e.message;
  }
});

boot().catch(err => {
  $('login').classList.remove('hidden');
  $('loginErr').textContent = 'تعذر التحميل: ' + err.message;
});
