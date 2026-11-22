// Moving a booking to another plot at check-in (lib/plot-move.js), called directly against the local MariaDB:
// same price, nights and rentals follow, added-equipment hosts follow, a taken plot is refused, before arrival is refused.
// Also checks the pets flag the camp map reads (lib/camp.js catalog → row.pets).
//   node --env-file=.env.local scripts/test-plot-move.mjs
import assert from 'node:assert/strict'
import { register } from 'node:module'
import { randomBytes } from 'node:crypto'
import { createConnection } from 'mysql2/promise'

register('data:text/javascript,' + encodeURIComponent(`
export async function resolve(specifier, context, next) {
  if (/^\\.\\.?\\//.test(specifier) && !/\\.[cm]?js$/.test(specifier)) {
    try { return await next(specifier + '.js', context) } catch {}
  }
  return next(specifier, context)
}`))

const dbUrl = new URL(process.env.DATABASE_URL)
assert.equal(dbUrl.hostname, '127.0.0.1', 'Run this script against a local database')
assert.equal(dbUrl.port, '33316', 'Use the isolated MariaDB container')
const db = await createConnection({ uri:process.env.DATABASE_URL, dateStrings:true })
const { movePlot, plotMoveBlock } = await import('../lib/plot-move.js')
const { catalog, today } = await import('../lib/camp.js')
const { plotPets } = await import('../lib/pet-kinds.js')
const { transaction, database } = await import('../lib/db.js')

const suffix = randomBytes(3).toString('hex').toUpperCase()
const [p1, p2, p3, gear] = ['TEST-MA-', 'TEST-MB-', 'TEST-MC-', 'TEST-MG-'].map(prefix => prefix + suffix)
const shift = (date, days) => new Date(Date.parse(date) + days * 86400000).toISOString().slice(0,10)
const date = today(), departure = shift(date,2)
const rejects = async (work, pattern) => { await assert.rejects(work,error => { assert.match(error.message,pattern); return true }) }
const move = (id, from, to) => transaction(connection => movePlot(connection,id,from,to,'manager'))
const ids = []
async function booking({ code, pets = 0, petKinds = null, arrival = date, rentals = [] }) {
  const id = randomBytes(10).toString('hex').toUpperCase()
  ids.push(id)
  await db.execute(`INSERT INTO bookings (id,request_key,request_hash,guest,phone,arrival,departure,adults,children,seniors,pets,pet_kinds,total,status)
    VALUES (?,UUID(),REPEAT('0',64),'TEST plot move','0999000333',?,?,2,0,0,?,?,1000,'confirmed')`,[id,arrival,shift(arrival,2),pets,petKinds])
  await db.execute('INSERT INTO booking_lines (booking,code,name,quantity,amount) VALUES (?,?,?,1,1000)',[id,code,code])
  for (const night of [arrival,shift(arrival,1)]) await db.execute('INSERT INTO allocations (code,night,booking,quantity) VALUES (?,?,?,1)',[code,night,id])
  for (const rental of rentals) {
    await db.execute('INSERT INTO booking_lines (booking,code,name,quantity,amount) VALUES (?,?,?,?,0)',[id,rental.code,rental.code,rental.quantity])
    await db.execute('INSERT INTO booking_rentals (booking,host,code,quantity) VALUES (?,?,?,?)',[id,code,rental.code,rental.quantity])
    for (const night of [arrival,shift(arrival,1)]) await db.execute('INSERT INTO allocations (code,night,booking,quantity) VALUES (?,?,?,?)',[rental.code,night,id,rental.quantity])
  }
  return id
}
try {
  await db.query('INSERT INTO inventory (code,kind,zone,name,detail,price,stock,active,is_tent) VALUES ?',[[
    [p1,'plot','A',p1,'',500,1,1,0],[p2,'plot','A',p2,'',700,1,1,0],[p3,'plot','A',p3,'',500,1,1,0],[gear,'gear','GEAR','Lamp ' + suffix,'',40,5,1,0]]])
  const guest = await booking({ code:p1, pets:2, petKinds:'dog,cat', rentals:[{ code:gear, quantity:2 }] })
  const other = await booking({ code:p3 })
  await db.execute(`INSERT INTO booking_addons (booking,source,pay,status,revision,items,amount,discount_change,created_at)
    VALUES (?,'admin','checkout','confirmed',0,?,80,0,UTC_TIMESTAMP())`,[guest,JSON.stringify([{ host:p1, code:gear, quantity:1, amount:80 }])])

  // The map flags the plot held by a booking with pets, with the kinds it brings (lib/pet-kinds.js plotPets).
  const shown = await catalog(date,departure)
  assert.deepEqual(plotPets(shown.inventory.find(row => row.code === p1).pets),{ any:true, dog:true, cat:true, unknown:false },'plot with a dog and a cat')
  assert.equal(plotPets(shown.inventory.find(row => row.code === p3).pets).any,false,'plot without pets is not flagged')

  await rejects(move(guest,p1,p3),/ไม่ว่าง/)
  await rejects(move(guest,p1,p1),/ไม่ใช่ล็อกเดิม/)
  await rejects(move(guest,p1,gear),/อยู่ในการจองนี้อยู่แล้ว/)
  await rejects(move(other,p3,gear),/ล็อกลาน/)
  const moved = await move(guest,p1,p2)
  assert.deepEqual(moved,{ from:p1, to:p2 })
  const [[line]] = await db.execute('SELECT code,amount FROM booking_lines WHERE booking=? AND code IN (?,?)',[guest,p1,p2])
  assert.deepEqual(line,{ code:p2, amount:1000 },'same price on the new plot')
  const [nights] = await db.execute('SELECT DISTINCT code FROM allocations WHERE booking=? AND code IN (?,?)',[guest,p1,p2])
  assert.deepEqual(nights.map(row => row.code),[p2],'every night moved')
  const [[rental]] = await db.execute('SELECT host FROM booking_rentals WHERE booking=?',[guest])
  assert.equal(rental.host,p2,'rentals follow the plot')
  const [[addon]] = await db.execute('SELECT items FROM booking_addons WHERE booking=?',[guest])
  assert.equal(JSON.parse(addon.items)[0].host,p2,'added equipment follows the plot')
  const [[log]] = await db.execute('SELECT from_code,to_code,who FROM booking_plot_moves WHERE booking=?',[guest])
  assert.deepEqual(log,{ from_code:p1, to_code:p2, who:'manager' })
  // The old plot is free again; the paw moved with the guests.
  const after = await catalog(date,departure)
  assert.equal(Number(after.inventory.find(row => row.code === p1).available),1)
  assert.equal(plotPets(after.inventory.find(row => row.code === p2).pets).dog,true,'the dog moved with the guests')

  // Not before the arrival day, and not after check-out.
  const later = await booking({ code:p1, arrival:shift(date,5) })
  await rejects(move(later,p1,p3),/ตั้งแต่วันเช็กอิน/)
  assert.match(plotMoveBlock({ status:'confirmed', arrival:date, departure, checked_out:true },[{ code:p1, kind:'plot' }],date),/Check-out/)
  console.log('plot move: all checks passed')
} finally {
  for (const id of ids) for (const table of ['booking_plot_moves','booking_addons','allocations','booking_rentals','booking_lines'])
    await db.execute(`DELETE FROM ${table} WHERE booking=?`,[id])
  if (ids.length) await db.query('DELETE FROM bookings WHERE id IN (?)',[ids])
  await db.query('DELETE FROM inventory WHERE code IN (?)',[[p1,p2,p3,gear]])
  await db.end()
  await database().end()
}
