// Shop data (products, prices, delivery, hours) with validation, stored in Postgres.
// The bot reads the in-memory copy, and every save reloads it, so admin edits take
// effect on the next message without a restart.
'use strict';
const { q, tx, T } = require('./db');

// The live shop object. It is filled from the database by load() and updated in place,
// so anything holding a reference (the bot) sees the new prices immediately.
const shop = {
  name: '', currency: '', hours: '', location: '', payment: '', returns: '',
  delivery: { default: { fee: 0, days: '' }, cities: {} },
  products: []
};

const isStr = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const strArr = v => Array.isArray(v) ? v.filter(x => typeof x === 'string' && x.trim()).map(x => x.trim().slice(0, 40)) : [];

function cleanProduct(p, i) {
  const errs = [];
  if (!isStr(p?.name, 80)) errs.push(`Product ${i + 1}: a name is required.`);
  const price = Number(p?.price);
  if (!Number.isFinite(price) || price <= 0) errs.push(`Product ${i + 1}: the price must be a number above zero.`);
  const id = String(p?.id || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'p' + (i + 1);
  const stock = {};
  const rawStock = (p?.stock && typeof p.stock === 'object') ? p.stock : {};
  for (const [k, v] of Object.entries(rawStock)) {
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) { errs.push(`Product ${i + 1}: stock must be zero or more.`); continue; }
    stock[String(k).slice(0, 20)] = Math.floor(n);
  }
  if (!Object.keys(stock).length) stock.default = 0;
  return {
    errs,
    value: {
      id,
      name: String(p?.name || '').trim().slice(0, 80),
      aliases: strArr(p?.aliases),
      price: Math.round(price * 100) / 100,
      sizes: strArr(p?.sizes),
      colors: strArr(p?.colors),
      stock
    }
  };
}

function cleanDelivery(d) {
  const fee = v => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null; };
  const row = (r, fallback) => ({
    fee: fee(r?.fee) ?? fallback.fee,
    days: isStr(r?.days, 60) ? r.days.trim() : fallback.days
  });
  const base = { fee: 0, days: '' };
  const def = row(d?.default || base, base);
  const cities = {};
  for (const [city, v] of Object.entries(d?.cities || {})) {
    if (!isStr(city, 40)) continue;
    cities[city.trim()] = row(v, def);
  }
  return { default: def, cities };
}

// Validate a whole shop object; returns { errors, value }.
function validate(input) {
  const errors = [];
  if (!isStr(input?.name, 80)) errors.push('The shop name is required.');
  const products = [];
  const seen = new Set();
  (Array.isArray(input?.products) ? input.products : []).forEach((p, i) => {
    const { errs, value } = cleanProduct(p, i);
    errs.forEach(e => errors.push(e));
    if (seen.has(value.id)) errors.push(`Two products share the code ${value.id}.`);
    seen.add(value.id);
    products.push(value);
  });
  if (!products.length) errors.push('Keep at least one product.');
  return {
    errors,
    value: {
      name: String(input?.name || '').trim().slice(0, 80),
      currency: isStr(input?.currency, 20) ? input.currency.trim() : 'EGP',
      hours: isStr(input?.hours, 120) ? input.hours.trim() : '',
      location: isStr(input?.location, 200) ? input.location.trim() : '',
      payment: isStr(input?.payment, 200) ? input.payment.trim() : '',
      returns: isStr(input?.returns, 300) ? input.returns.trim() : '',
      delivery: cleanDelivery(input?.delivery),
      products
    }
  };
}

// Read the shop and its products from the database into the live object.
async function load() {
  const [s, p] = await Promise.all([
    q(`select name, currency, hours, location, payment, returns, delivery from ${T('shop')} where id = 1`),
    q(`select id, name, aliases, price::float8 as price, sizes, colors, stock from ${T('products')} order by position asc, id asc`)
  ]);
  const row = s.rows[0] || {};
  const next = {
    name: row.name || '',
    currency: row.currency || '',
    hours: row.hours || '',
    location: row.location || '',
    payment: row.payment || '',
    returns: row.returns || '',
    delivery: row.delivery && typeof row.delivery === 'object' ? row.delivery : { default: { fee: 0, days: '' }, cities: {} },
    products: p.rows.map(r => ({
      id: r.id,
      name: r.name,
      aliases: r.aliases || [],
      price: Number(r.price),
      sizes: r.sizes || [],
      colors: r.colors || [],
      stock: r.stock && typeof r.stock === 'object' ? r.stock : {}
    }))
  };
  Object.keys(shop).forEach(k => { delete shop[k]; });
  Object.assign(shop, next);
  return shop;
}

// Save: validate, write both tables in one transaction, then reload the live object.
async function save(input) {
  const { errors, value } = validate(input);
  if (errors.length) return { errors };
  await tx(async c => {
    await c.query(
      `insert into ${T('shop')} (id, name, currency, hours, location, payment, returns, delivery, updated_at)
       values (1, $1, $2, $3, $4, $5, $6, $7, now())
       on conflict (id) do update set name = excluded.name, currency = excluded.currency, hours = excluded.hours,
         location = excluded.location, payment = excluded.payment, returns = excluded.returns,
         delivery = excluded.delivery, updated_at = now()`,
      [value.name, value.currency, value.hours, value.location, value.payment, value.returns,
        JSON.stringify(value.delivery)]
    );
    await c.query('delete from ' + T('products'));
    for (let i = 0; i < value.products.length; i += 1) {
      const p = value.products[i];
      await c.query(
        `insert into ${T('products')} (id, name, aliases, price, sizes, colors, stock, position)
         values ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [p.id, p.name, p.aliases, p.price, p.sizes, p.colors, JSON.stringify(p.stock), i]
      );
    }
  });
  await load();
  return { shop };
}

module.exports = { shop, load, save, validate };
