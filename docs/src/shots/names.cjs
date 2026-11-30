const mysql = require('D:/customer_Trunkhill/node_modules/mysql2/promise')
const fs = require('fs')
;(async () => {
  const c = await mysql.createConnection(process.env.DATABASE_URL)
  const [rows] = await c.query('SELECT DISTINCT guest AS name, phone FROM bookings')
  const names = [...new Set(rows.map(r => (r.name || '').trim()).filter(n => n.length >= 2 && n !== 'สมชาย ใจดี'))].sort((a, b) => b.length - a.length)
  const phones = [...new Set(rows.map(r => (r.phone || '').trim()).filter(p => p.replace(/[^0-9]/g, '').length >= 8 && p !== '0812345678'))]
  fs.writeFileSync(__dirname + '/names.json', JSON.stringify({ names, phones }))
  console.log('names', names.length, 'phones', phones.length)
  const [st] = await c.query('SELECT status, COUNT(*) n FROM bookings GROUP BY status')
  console.log(JSON.stringify(st))
  const [t] = await c.query('SHOW TABLES'); console.log(t.map(r => Object.values(r)[0]).join(' '))
  await c.end()
})().catch(e => { console.error(e.message); process.exit(1) })
