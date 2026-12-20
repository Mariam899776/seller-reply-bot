const readline = require('readline');
const { reply } = require('./bot');
const db = require('./db');
const shopStore = require('./shop-store');
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
console.log('اكتبي رسالة (Ctrl+C للخروج)');
db.init().then(() => shopStore.load()).then(() => {
  rl.on('line', async l => {
    const r = await reply('cli', l, 'cli');
    console.log('🤖', r.text, r.handoff ? '\n[تحويل للمالك]' : '');
  });
}).catch(err => { console.error('Database error:', err.message); process.exit(1); });
