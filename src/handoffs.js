// Questions the bot could not answer, kept in Postgres for the owner to read in the dashboard.
'use strict';
const { q, T } = require('./db');

const MAX = 300;

async function readAll() {
  const r = await q(
    `select id, created_at as time, channel, customer_id, body as text from ${T('handoffs')}
      order by created_at asc, id asc limit ${MAX}`
  );
  return r.rows;
}

async function logHandoff(entry) {
  try {
    await q(
      `insert into ${T('handoffs')} (channel, customer_id, body) values ($1,$2,$3)`,
      [String(entry.channel || 'web').slice(0, 20), String(entry.customerId || '').slice(0, 60),
        String(entry.text || '').slice(0, 400)]
    );
    // Keep the newest MAX rows so the table cannot grow without limit.
    await q(`delete from ${T('handoffs')} where id not in
              (select id from ${T('handoffs')} order by created_at desc, id desc limit ${MAX})`);
  } catch { /* never break a reply because logging failed */ }
}

async function clear() {
  try { await q('delete from ' + T('handoffs')); } catch { /* ignore */ }
}

module.exports = { logHandoff, readAll, clear };
