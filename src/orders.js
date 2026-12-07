// Orders store: one CSV on disk (opens in Excel) with an id and a status per order.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const COLS = ['id', 'time', 'channel', 'customer_id', 'product', 'size', 'color', 'qty',
  'name', 'phone', 'city', 'address', 'total', 'status'];
const STATUSES = ['new', 'confirmed', 'shipped', 'done', 'cancelled'];
const LEGACY = ['time', 'channel', 'customer_id', 'product', 'size', 'color', 'qty',
  'name', 'phone', 'city', 'address', 'total'];

const file = () => process.env.ORDERS_FILE || path.join(__dirname, '..', 'orders.csv');
const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';

// Parse one CSV line into fields (handles quoted commas and "" escapes).
function splitLine(line) {
  const out = [];
  let cur = '', inQ = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQ) {
      if (c === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; } else inQ = false;
      } else cur += c;
    } else if (c === '"') inQ = true;
    else if (c === ',') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

function newId() {
  const t = Date.now().toString(36).toUpperCase();
  return 'ORD-' + t + '-' + crypto.randomBytes(2).toString('hex').toUpperCase();
}

// Read every order. Older files (before ids and statuses) are migrated in memory.
function readAll() {
  const f = file();
  if (!fs.existsSync(f)) return [];
  const text = fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '');
  const lines = text.split(/\r?\n/).filter(l => l.trim() !== '');
  if (!lines.length) return [];
  const head = splitLine(lines[0]).map(h => h.trim());
  const legacy = head.join(',') === LEGACY.join(',');
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const f2 = splitLine(lines[i]);
    const o = {};
    head.forEach((h, idx) => { o[h] = f2[idx] ?? ''; });
    if (legacy) {
      o.id = 'ORD-' + (Date.parse(o.time) || 0).toString(36).toUpperCase() + '-' + i;
      o.status = 'new';
    }
    o.qty = Number(o.qty) || 1;
    o.total = Number(o.total) || 0;
    o.status = STATUSES.includes(o.status) ? o.status : 'new';
    rows.push(o);
  }
  return rows;
}

function writeAll(rows) {
  const f = file();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const body = rows.map(o => COLS.map(c => q(o[c])).join(',')).join('\n');
  fs.writeFileSync(f, '\uFEFF' + COLS.join(',') + '\n' + (body ? body + '\n' : ''));
}

// Called by the bot when a customer confirms an order.
function saveOrder(o) {
  const order = {
    id: newId(),
    time: new Date().toISOString(),
    channel: o.channel || 'web',
    customer_id: o.customerId || '',
    product: o.product || '',
    size: o.size || '',
    color: o.color || '',
    qty: Number(o.qty) || 1,
    name: o.name || '',
    phone: o.phone || '',
    city: o.city || '',
    address: o.address || '',
    total: Number(o.total) || 0,
    status: 'new'
  };
  const rows = readAll();
  rows.push(order);
  writeAll(rows);
  return order;
}

function setStatus(id, status) {
  if (!STATUSES.includes(status)) return { error: 'حالة غير معروفة.' };
  const rows = readAll();
  const row = rows.find(o => o.id === id);
  if (!row) return { error: 'الأوردر مش موجود.' };
  row.status = status;
  writeAll(rows);
  return { order: row };
}

function remove(id) {
  const rows = readAll();
  const left = rows.filter(o => o.id !== id);
  if (left.length === rows.length) return { error: 'الأوردر مش موجود.' };
  writeAll(left);
  return { ok: true };
}

function stats() {
  const rows = readAll();
  const byStatus = {};
  STATUSES.forEach(s => { byStatus[s] = 0; });
  let revenue = 0;
  const products = new Map();
  for (const o of rows) {
    byStatus[o.status] = (byStatus[o.status] || 0) + 1;
    if (o.status !== 'cancelled') revenue += o.total;
    const k = o.product || '—';
    products.set(k, (products.get(k) || 0) + o.qty);
  }
  const top = [...products.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)
    .map(([product, qty]) => ({ product, qty }));
  const today = new Date().toISOString().slice(0, 10);
  return {
    total: rows.length,
    today: rows.filter(o => String(o.time).slice(0, 10) === today).length,
    revenue,
    byStatus,
    top
  };
}

module.exports = { saveOrder, readAll, writeAll, setStatus, remove, stats, STATUSES, COLS, file };
