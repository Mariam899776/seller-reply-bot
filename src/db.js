// Postgres: the one place the shop, its orders, the owner password and the
// unanswered questions are stored. Nothing lives on the deployment's disk, so a
// serverless host works and a restart or a redeploy loses nothing.
'use strict';
const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');

const URL = process.env.DATABASE_URL || '';
if (!URL) {
  throw new Error('DATABASE_URL is not set. Point it at a Postgres database before starting.');
}

// The tests use their own schema on the same server, so a test run can never see or
// delete the shop's real orders.
const SCHEMA = String(process.env.SRB_SCHEMA || '').trim();
if (SCHEMA && !/^[a-z_][a-z0-9_]{0,40}$/.test(SCHEMA)) {
  throw new Error('SRB_SCHEMA must be a simple lowercase name.');
}

const local = /@(localhost|127\.0\.0\.1)[:/]/.test(URL);
const pool = new Pool({
  connectionString: URL,
  max: Number(process.env.PG_POOL_MAX || 4),
  ssl: local ? undefined : { rejectUnauthorized: false },
  idleTimeoutMillis: 30000
});

// Every table name goes through here, so the tests can live in their own schema.
const T = name => (SCHEMA ? SCHEMA + '.' : 'public.') + name;
const q = (text, params) => pool.query(text, params);

const DDL = [
  `create table if not exists ${T('shop')} (
     id integer primary key default 1 check (id = 1),
     name text not null,
     currency text not null default '',
     hours text not null default '',
     location text not null default '',
     payment text not null default '',
     returns text not null default '',
     delivery jsonb not null default '{}'::jsonb,
     updated_at timestamptz not null default now()
   )`,
  `create table if not exists ${T('products')} (
     id text primary key,
     name text not null,
     aliases text[] not null default '{}',
     price numeric(10,2) not null check (price > 0),
     sizes text[] not null default '{}',
     colors text[] not null default '{}',
     stock jsonb not null default '{}'::jsonb,
     position integer not null default 0
   )`,
  `create table if not exists ${T('orders')} (
     id text primary key,
     created_at timestamptz not null default now(),
     channel text not null default 'web',
     customer_id text not null default '',
     product text not null default '',
     size text not null default '',
     color text not null default '',
     qty integer not null default 1,
     name text not null default '',
     phone text not null default '',
     city text not null default '',
     address text not null default '',
     total numeric(10,2) not null default 0,
     status text not null default 'new',
     constraint orders_status_check check (status in ('new','confirmed','shipped','done','cancelled'))
   )`,
  `create table if not exists ${T('admin_user')} (
     id integer primary key default 1 check (id = 1),
     salt text not null,
     hash text not null,
     set_at timestamptz not null default now()
   )`,
  `create table if not exists ${T('handoffs')} (
     id bigserial primary key,
     created_at timestamptz not null default now(),
     channel text not null default 'web',
     customer_id text not null default '',
     body text not null
   )`,
  `create index if not exists ${SCHEMA ? SCHEMA + '_' : ''}orders_created_idx on ${T('orders')} (created_at desc)`,
  `create index if not exists ${SCHEMA ? SCHEMA + '_' : ''}handoffs_created_idx on ${T('handoffs')} (created_at desc)`
];

// The shop the demo starts with is the one in data/shop.json. It is inserted once, on a
// database that has no shop yet; after that the dashboard is the only thing that writes it.
function seedShop() {
  try {
    return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'shop.json'), 'utf8'));
  } catch {
    return null;
  }
}

async function seed() {
  const has = await q(`select 1 from ${T('shop')} where id = 1`);
  if (has.rowCount) return;
  const shop = seedShop();
  if (!shop) return;
  await tx(async c => {
    await c.query(
      `insert into ${T('shop')} (id, name, currency, hours, location, payment, returns, delivery)
       values (1, $1, $2, $3, $4, $5, $6, $7) on conflict (id) do nothing`,
      [shop.name || '', shop.currency || '', shop.hours || '', shop.location || '', shop.payment || '',
        shop.returns || '', JSON.stringify(shop.delivery || {})]
    );
    const products = Array.isArray(shop.products) ? shop.products : [];
    for (let i = 0; i < products.length; i += 1) {
      const p = products[i];
      await c.query(
        `insert into ${T('products')} (id, name, aliases, price, sizes, colors, stock, position)
         values ($1, $2, $3, $4, $5, $6, $7, $8) on conflict (id) do nothing`,
        [String(p.id), String(p.name), p.aliases || [], Number(p.price) || 0, p.sizes || [], p.colors || [],
          JSON.stringify(p.stock || {}), i]
      );
    }
  });
}

let ready = null;
// Runs once per process: creates the tables if they are missing and seeds the demo shop.
function init() {
  if (!ready) {
    ready = (async () => {
      if (SCHEMA) await q('create schema if not exists ' + SCHEMA);
      for (const sql of DDL) await q(sql);
      await seed();
      return true;
    })().catch(err => { ready = null; throw err; });
  }
  return ready;
}

// A transaction, for the writes that touch more than one table.
async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const out = await fn(client);
    await client.query('commit');
    return out;
  } catch (err) {
    try { await client.query('rollback'); } catch { /* the rollback error hides the real one */ }
    throw err;
  } finally {
    client.release();
  }
}

// Used by the tests: empty everything without dropping the tables.
async function wipe() {
  for (const name of ['orders', 'handoffs', 'admin_user', 'products', 'shop']) {
    await q('delete from ' + T(name));
  }
}

async function close() { await pool.end(); }

module.exports = { q, tx, init, wipe, seed, close, T, pool };
