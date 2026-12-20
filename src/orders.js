// Orders store: one row per order in Postgres, with an id and a status.
// The dashboard can still download everything as a CSV that opens in Excel.
'use strict';
const crypto = require('crypto');
const { q, T } = require('./db');

const COLS = ['id', 'time', 'channel', 'customer_id', 'product', 'size', 'color', 'qty',
  'name', 'phone', 'city', 'address', 'total', 'status'];
const STATUSES = ['new', 'confirmed', 'shipped', 'done', 'cancelled'];

const SELECT = `select id, created_at as time, channel, customer_id, product, size, color,
  qty, name, phone, city, address, total::float8 as total, status from ${T('orders')}`;

function newId() {
  const t = Date.now().toString(36).toUpperCase();
  return 'ORD-' + t + '-' + crypto.randomBytes(2).toString('hex').toUpperCase();
}

// Every order, oldest first. The dashboard reverses this for display.
async function readAll() {
  const r = await q(SELECT + ' order by created_at asc, id asc');
  return r.rows;
}

// Called by the bot when a customer confirms an order.
async function saveOrder(o) {
  const id = newId();
  const r = await q(
    `insert into ${T('orders')} (id, channel, customer_id, product, size, color, qty, name, phone, city, address, total, status)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'new')
     returning id, created_at as time, channel, customer_id, product, size, color, qty, name, phone, city, address, total::float8 as total, status`,
    [id, String(o.channel || 'web').slice(0, 20), String(o.customerId || '').slice(0, 60),
      String(o.product || '').slice(0, 120), String(o.size || '').slice(0, 20), String(o.color || '').slice(0, 40),
      Math.max(1, Number(o.qty) || 1), String(o.name || '').slice(0, 120), String(o.phone || '').slice(0, 30),
      String(o.city || '').slice(0, 60), String(o.address || '').slice(0, 300), Number(o.total) || 0]
  );
  return r.rows[0];
}

async function setStatus(id, status) {
  if (!STATUSES.includes(status)) return { error: 'Unknown status.' };
  const r = await q(
    `update ${T('orders')} set status = $2 where id = $1
     returning id, created_at as time, channel, customer_id, product, size, color, qty, name, phone, city, address, total::float8 as total, status`,
    [String(id), status]
  );
  return r.rowCount ? { order: r.rows[0] } : { error: 'Order not found.' };
}

async function remove(id) {
  const r = await q(`delete from ${T('orders')} where id = $1`, [String(id)]);
  return r.rowCount ? { ok: true } : { error: 'Order not found.' };
}

async function stats() {
  const [totals, byStatus, top] = await Promise.all([
    q(`select count(*)::int as total,
              count(*) filter (where (created_at at time zone 'UTC')::date = (now() at time zone 'UTC')::date)::int as today,
              coalesce(sum(total) filter (where status <> 'cancelled'), 0)::float8 as revenue
         from ${T('orders')}`),
    q(`select status, count(*)::int as n from ${T('orders')} group by status`),
    q(`select coalesce(nullif(product, ''), '—') as product, sum(qty)::int as qty
         from ${T('orders')} group by 1 order by qty desc, 1 asc limit 5`)
  ]);
  const counts = {};
  STATUSES.forEach(s => { counts[s] = 0; });
  for (const row of byStatus.rows) counts[row.status] = row.n;
  const t = totals.rows[0] || { total: 0, today: 0, revenue: 0 };
  return { total: t.total, today: t.today, revenue: t.revenue, byStatus: counts, top: top.rows };
}

module.exports = { saveOrder, readAll, setStatus, remove, stats, STATUSES, COLS };
