// Shop data (products, prices, delivery, hours) with validation and a safe save.
// The bot reads this same object, so admin edits take effect without a restart.
'use strict';
const fs = require('fs');
const path = require('path');

const FILE = () => process.env.SHOP_FILE || path.join(__dirname, '..', 'data', 'shop.json');

let shop = JSON.parse(fs.readFileSync(FILE(), 'utf8'));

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

// Save: validate, write atomically, then update the shared object in place.
function save(input) {
  const { errors, value } = validate(input);
  if (errors.length) return { errors };
  const f = FILE();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = f + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n');
  fs.renameSync(tmp, f);
  Object.keys(shop).forEach(k => { if (!(k in value)) delete shop[k]; });
  Object.assign(shop, value);
  return { shop };
}

module.exports = { shop, save, validate, FILE };
