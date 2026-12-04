const readline = require('readline');
const { reply } = require('./bot');
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
console.log('اكتبي رسالة (Ctrl+C للخروج)');
rl.on('line', l => { const r = reply('cli', l, 'cli'); console.log('🤖', r.text, r.handoff ? '\n[تحويل للمالك]' : ''); });
