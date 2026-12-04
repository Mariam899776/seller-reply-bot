const fs = require('fs');
const path = require('path');
const FILE = process.env.ORDERS_FILE || path.join(__dirname, '..', 'orders.csv');
const HEAD = 'time,channel,customer_id,product,size,color,qty,name,phone,city,address,total\n';

const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';

function saveOrder(o) {
  if (!fs.existsSync(FILE)) fs.writeFileSync(FILE, '\uFEFF' + HEAD); // BOM so Excel reads Arabic
  const row = [new Date().toISOString(), o.channel, o.customerId, o.product, o.size, o.color,
    o.qty, o.name, o.phone, o.city, o.address, o.total].map(q).join(',') + '\n';
  fs.appendFileSync(FILE, row);
  return row;
}
module.exports = { saveOrder, FILE };
