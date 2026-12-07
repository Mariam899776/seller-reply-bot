// Questions the bot could not answer, kept for the owner to read in the dashboard.
'use strict';
const fs = require('fs');
const path = require('path');

const MAX = 300;
const file = () => process.env.HANDOFFS_FILE || path.join(__dirname, '..', 'data', 'handoffs.json');

function readAll() {
  try {
    const rows = JSON.parse(fs.readFileSync(file(), 'utf8'));
    return Array.isArray(rows) ? rows : [];
  } catch { return []; }
}

function logHandoff(entry) {
  const rows = readAll();
  rows.push({
    time: new Date().toISOString(),
    channel: String(entry.channel || 'web').slice(0, 20),
    customerId: String(entry.customerId || '').slice(0, 60),
    text: String(entry.text || '').slice(0, 400)
  });
  const kept = rows.slice(-MAX);
  try {
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    fs.writeFileSync(file(), JSON.stringify(kept, null, 2));
  } catch { /* never break a reply because logging failed */ }
  return kept;
}

function clear() {
  try { fs.writeFileSync(file(), '[]'); } catch { /* ignore */ }
}

module.exports = { logHandoff, readAll, clear };
