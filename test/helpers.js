// Tests run against a real Postgres in their own schema, so a test run can never see
// or delete the shop's real orders. Set DATABASE_URL (a database this app may use) and
// leave SRB_SCHEMA alone unless you want a different schema name.
'use strict';
process.env.SRB_SCHEMA = process.env.SRB_SCHEMA || 'srb_test';
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set: these tests need a Postgres database.');
  process.exit(1);
}
const db = require('../src/db');
const shopStore = require('../src/shop-store');

// Empty every table and put the demo shop back, for one test file.
async function fresh() {
  await db.init();
  await db.wipe();
  await db.seed();
  await shopStore.load();
}

module.exports = { db, shopStore, fresh };
