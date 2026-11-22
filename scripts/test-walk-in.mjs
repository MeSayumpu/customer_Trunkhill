// Walk-in bookings made by the admin or manager at the camp (lib/walk-in.js), called directly against the local MariaDB:
// confirmed at once with no payment window, phone optional, cash / transfer with slip / collected at check-out,
// check-in now only on the arrival day, same prices and stock checks as the booking page.
//   node --env-file=.env.local scripts/test-walk-in.mjs
import assert from 'node:assert/strict'
import { register } from 'node:module'
import { randomBytes, randomUUID, createHash } from 'node:crypto'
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
const { createWalkIn, walkInDue } = await import('../lib/walk-in.js')
const { catalog, today } = await import('../lib/camp.js')
const { stayPricing } = await import('../lib/pricing.js')
const { addonCheckoutAmount } = await import('../lib/addon-store.js')
const { database } = await import('../lib/db.js')

const suffix = randomBytes(3).toString('hex').toUpperCase()
const [p1, p2, p3, room] = ['TEST-WA-', 'TEST-WB-', 'TEST-WC-', 'TEST-WR-'].map(prefix => prefix + suffix)
const shift = (date, days) => new Date(Date.parse(date) + days * 86400000).toISOString().slice(0,10)
const date = today(), departure = shift(date,1)
const rejects = async (work, pattern) => { await assert.rejects(work,error => { assert.match(error.message,pattern); return true }) }
const made = [], assets = []
// A booking body priced the way the walk-in form prices it.
async function body(codes, { arrival = date, leave = shift(arrival,1), adults = 2, extra = {} } = {}) {
  const data = await catalog(arrival, leave)
  const rows = data.inventory.filter(row => codes.includes(row.code)).map(row => ({ ...row, quantity:1 }))
  const { total } = stayPricing(rows, data.settings, adults, data.rates, null, 0, [])
  return { arrival, departure:leave, adults, children:0, seniors:0, pets:0, items:codes.map(code => ({ code, quantity:1 })),
    expectedTotal:total, requestKey:randomUUID(), guest:'TEST walk-in ' + suffix, phone:'', ...extra }
}
async function walkIn(data, options) { const result = await createWalkIn(data, { who:'manager', ...options }); made.push(result.id); return result }
// An uploaded slip as the admin's upload form leaves it (storage_assets owned by 'admin').
async function slip() {
  const id = randomUUID(), bytes = randomBytes(64)
  assets.push(id)
  await db.execute(`INSERT INTO storage_assets (id,owner,bytes,received,mime,file_hash,claimed,expires_at) VALUES (?,'admin',?,?,'image/png',?,0,UTC_TIMESTAMP() + INTERVAL 1 HOUR)`,
    [id,bytes.length,bytes.length,createHash('sha256').update(bytes).digest('hex')])
  await db.execute('INSERT INTO storage_chunks (asset,part,content) VALUES (?,0,?)',[id,bytes])
  return '@storage:' + id
}
try {
  await db.query('INSERT INTO inventory (code,kind,zone,name,detail,price,stock,active,is_tent) VALUES ?',[[
    [p1,'plot','A',p1,'',500,1,1,0],[p2,'plot','A',p2,'',500,1,1,0],[p3,'plot','A',p3,'',500,1,1,0],[room,'room','TRUNKBOX',room,'',1500,1,1,0]]])

  // Cash, no phone, check-in now: confirmed at once, no payment window, checked in, nothing left to collect.
  const cash = await walkIn(await body([p1]), { pay:'cash', checkin:true })
  assert.equal(cash.status,'confirmed')
  const [[saved]] = await db.execute('SELECT status,phone FROM bookings WHERE id=?',[cash.id])
  assert.deepEqual(saved,{ status:'confirmed', phone:'-' })
  assert.equal((await db.execute('SELECT COUNT(*) AS n FROM booking_payments WHERE booking=?',[cash.id]))[0][0].n,0,'no payment window')
  assert.equal((await db.execute('SELECT COUNT(*) AS n FROM booking_checkins WHERE booking=?',[cash.id]))[0][0].n,1,'checked in')
  const [[walk]] = await db.execute('SELECT who,pay,amount_due FROM booking_walkins WHERE booking=?',[cash.id])
  assert.deepEqual(walk,{ who:'manager', pay:'cash', amount_due:0 })

  // The plot is taken now: a second walk-in on it is refused like a customer booking.
  await rejects(walkIn(await body([p1]), { pay:'cash' }),/ไม่ว่าง|ถูกจอง|เหลือ/)
  // A price the form worked out wrongly is refused.
  await rejects(walkIn({ ...(await body([p2])), expectedTotal:1 }, { pay:'cash' }),/ราคาเปลี่ยน/)
  // A phone, when given, has to be a phone number.
  await rejects(walkIn(await body([p2], { extra:{ phone:'12ab' } }), { pay:'cash' }),/เบอร์โทร/)
  // Check-in now only on the arrival day.
  await rejects(walkIn(await body([p2], { arrival:shift(date,3) }), { pay:'cash', checkin:true }),/วันนี้/)
  await rejects(walkIn(await body([p2]), { pay:'card' }),/วิธีรับเงิน/)
  // Trunkbox rooms take no pets: a stay of rooms only with pets is refused.
  await rejects(walkIn({ ...(await body([p2])), items:[{ code:room, quantity:1, guests:{ adults:2, seniors:0, children:0 } }], pets:1, petKinds:['dog'] }, { pay:'cash' }),/Trunkbox/)
  // Pets need a kind (dog / cat), and a kind needs pets; an unknown kind is refused.
  await rejects(walkIn(await body([p2], { extra:{ pets:1 } }), { pay:'cash' }),/สุนัขหรือแมว/)
  await rejects(walkIn(await body([p2], { extra:{ petKinds:['dog'] } }), { pay:'cash' }),/สุนัขหรือแมว/)
  await rejects(walkIn(await body([p2], { extra:{ pets:1, petKinds:['bird'] } }), { pay:'cash' }),/สุนัขหรือแมว/)

  // Collected at check-out: the whole total is added to what the check-out bill collects.
  const later = await walkIn(await body([p2], { extra:{ phone:'0899999999', pets:2, petKinds:['cat','dog'] } }), { pay:'checkout', checkin:true })
  const [[pet]] = await db.execute('SELECT pets,pet_kinds FROM bookings WHERE id=?',[later.id])
  assert.deepEqual(pet,{ pets:2, pet_kinds:'dog,cat' },'kinds kept in the fixed order')
  const [[due]] = await db.execute(`SELECT ci.added_amount + ${addonCheckoutAmount('ci.booking')} + ${walkInDue('ci.booking')} AS unpaid FROM booking_checkins ci WHERE ci.booking=?`,[later.id])
  assert.equal(Number(due.unpaid),later.total,'check-out collects the booking total')

  // The same request sent twice saves one booking.
  const twice = await body([p3], { arrival:shift(date,5) })
  const transfer = await walkIn(twice, { pay:'transfer', slip:await slip() })
  assert.equal((await createWalkIn(twice, { who:'manager', pay:'transfer' })).id,transfer.id,'a resend is the same booking')
  const [[payment]] = await db.execute('SELECT submitted_at IS NOT NULL AS sent,mime FROM booking_payments WHERE booking=?',[transfer.id])
  assert.deepEqual(payment,{ sent:1, mime:'image/png' },'the slip is kept like a customer slip')
  // A slip already used by another booking is refused, and nothing is booked.
  const used = await db.execute('SELECT file_hash FROM storage_assets WHERE id=?',[assets[0]])
  const copy = await slip()
  await db.execute('UPDATE storage_assets SET file_hash=? WHERE id=?',[used[0][0].file_hash,assets.at(-1)])
  await rejects(walkIn(await body([p3], { arrival:shift(date,8) }), { pay:'transfer', slip:copy }),/สลิปนี้เคยใช้/)
  assert.equal((await db.execute('SELECT COUNT(*) AS n FROM allocations WHERE code=? AND night=?',[p3,shift(date,8)]))[0][0].n,0,'refused walk-in holds nothing')
  console.log('walk-in: all checks passed')
} finally {
  const [rows] = await db.execute('SELECT id FROM bookings WHERE guest=?',['TEST walk-in ' + suffix])
  for (const { id } of rows) {
    for (const table of ['booking_walkins','booking_checkins','booking_payments','payment_file_claims','allocations','booking_rentals','booking_lines','booking_references'])
      await db.execute(`DELETE FROM ${table} WHERE booking=?`,[id])
    await db.execute('DELETE FROM bookings WHERE id=?',[id])
  }
  if (assets.length) await db.query('DELETE FROM storage_assets WHERE id IN (?)',[assets])
  await db.query('DELETE FROM inventory WHERE code IN (?)',[[p1,p2,p3,room]])
  await db.end()
  await database().end()
}
