// Equipment added after booking (lib/booking-addons.js), against a local app and the local MariaDB container.
// Uses its own TEST-* plot, tent and gear and two bookings made for the test; everything is removed at the end
// unless --keep is given (then run again with --cleanup <suffix> to remove it).
//   node --env-file=.env.local scripts/test-booking-addons.mjs [http://127.0.0.1:3001] [--keep]
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { createConnection } from 'mysql2/promise'
import { stayPricing } from '../lib/pricing.js'

const args = process.argv.slice(2)
const base = args.find(arg => arg.startsWith('http')) || 'http://127.0.0.1:3001'
const keep = args.includes('--keep')
const dbUrl = new URL(process.env.DATABASE_URL)
assert.equal(new URL(base).hostname, '127.0.0.1', 'Run this script against a local app')
assert.equal(dbUrl.hostname, '127.0.0.1', 'Run this script against a local database')
assert.equal(dbUrl.port, '33316', 'Use the isolated MariaDB container')
const db = await createConnection({ uri:process.env.DATABASE_URL, dateStrings:true })

async function cleanup(suffix) {
  const like = '%' + suffix
  const [bookings] = await db.execute("SELECT id FROM bookings WHERE guest LIKE ?",['Addon test ' + suffix + '%'])
  for (const { id } of bookings) {
    await db.execute('DELETE FROM booking_addons WHERE booking=?',[id])
    await db.execute('DELETE FROM payment_file_claims WHERE booking=?',[id])
    await db.execute('DELETE FROM booking_phone_guards WHERE phone=(SELECT phone FROM bookings WHERE id=?)',[id])
    await db.execute('DELETE FROM allocations WHERE booking=?',[id])
    await db.execute('DELETE FROM booking_rentals WHERE booking=?',[id])
    await db.execute('DELETE FROM booking_lines WHERE booking=?',[id])
    await db.execute('DELETE FROM booking_checkins WHERE booking=?',[id])
    await db.execute('DELETE FROM bookings WHERE id=?',[id])
  }
  await db.execute("DELETE FROM storage_assets WHERE owner LIKE 'addon:%' AND claimed=0")
  await db.execute('DELETE FROM inventory WHERE code LIKE ?',['TEST-%' + like])
}
if (args.includes('--cleanup')) {
  await cleanup(args[args.indexOf('--cleanup') + 1])
  console.log('cleaned up'); await db.end(); process.exit(0)
}

const suffix = randomBytes(3).toString('hex').toUpperCase()
const plot = 'TEST-AP-' + suffix, tent = 'TEST-AT-' + suffix, gear = 'TEST-AG-' + suffix
const phone = '07' + String(Math.floor(Math.random() * 1e8)).padStart(8,'0')
// Two nights about 12 days ahead, moved later past any night the camp is closed or booked as a whole camp (on those
// nights the booking page shows nothing free, which this test is not about).
const date = n => new Date(Date.now() + 7 * 3600000 + n * 86400000).toISOString().slice(0,10)
let start = 12
for (;; start++) {
  const [[{ blocked }]] = await db.execute(
    `SELECT EXISTS(SELECT 1 FROM allocations WHERE code='WHOLE-CAMP' AND night IN (?,?))
       OR EXISTS(SELECT 1 FROM camp_calendar WHERE kind='closed' AND start_date <= ? AND end_date >= ?) AS blocked`,
    [date(start),date(start + 1),date(start + 1),date(start)])
  if (!Number(blocked)) break
}
const day = n => date(start - 12 + n)
const arrival = day(12), departure = day(14)

async function call(body) {
  const response = await fetch(base + '/api/camp',{ method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(body) })
  return { status:response.status, data:await response.json() }
}
const ok = (result, label) => { assert.equal(result.status,200,label + ': ' + JSON.stringify(result.data)); return result.data }
async function booking(name, adults) {
  const id = randomBytes(10).toString('hex').toUpperCase()
  await db.execute(`INSERT INTO bookings (id,request_key,request_hash,guest,phone,arrival,departure,adults,children,seniors,total,status)
    VALUES (?,?,?,?,?,?,?,?,0,0,1000,'confirmed')`,[id,randomUUID(),'0'.repeat(64),'Addon test ' + suffix + ' ' + name,phone,arrival,departure,adults])
  return id
}
const row = async (sql, values) => (await db.execute(sql,values))[0][0]
async function upload(addon, bytes) {
  const headers = { Origin:base, 'X-Booking-Phone':phone }
  const url = base + '/api/uploads?addon=' + addon
  const send = async (target, init) => {
    const response = await fetch(target,{ ...init, headers:{ ...headers, ...init.headers } })
    const data = await response.json()
    assert.ok(response.ok,'upload: ' + JSON.stringify(data))
    return data
  }
  const session = await send(url,{ method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ bytes:bytes.length }) })
  await send(url + '&id=' + session.id + '&part=0',{ method:'PUT', body:bytes })
  return (await send(url,{ method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ id:session.id }) })).value
}
const png = () => Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),randomBytes(64)])

let a, b
try {
  // A tent discounted once per booking (100 baht for each of up to 2 adults per night) and plain equipment with stock 2.
  await db.query(`INSERT INTO inventory (code,kind,zone,name,detail,price,stock,active,is_tent,tent_discount_tiers) VALUES ?`,[[
    [plot,'plot','A',plot,'',500,1,1,0,null],
    [tent,'gear','GEAR','Test tent ' + suffix,'',400,5,1,1,'[[2,100]]'],
    [gear,'gear','GEAR','Test chair ' + suffix,'',50,2,1,0,null]]])
  a = await booking('A',2)
  b = await booking('B',1)
  // A holds the test plot, B holds nothing but a lock of its own is needed: give B the same plot code? No — one plot, one booking.
  // B gets a second plot made for it.
  await db.execute("INSERT INTO inventory (code,kind,zone,name,detail,price,stock,active) VALUES (?,'plot','A',?,'',500,1,1)",['TEST-AQ-' + suffix,'TEST-AQ-' + suffix])
  for (const [id,code] of [[a,plot],[b,'TEST-AQ-' + suffix]]) {
    await db.execute('INSERT INTO booking_lines (booking,code,name,quantity,amount) VALUES (?,?,?,1,1000)',[id,code,code])
    await db.query('INSERT INTO allocations (code,night,booking,quantity) VALUES ?',[[[code,arrival,id,1],[code,day(13),id,1]]])
  }

  // 1. The booking page offers the add-on, with the booking's own lock and the equipment that is free.
  let found = ok(await call({ action:'lookup', id:a, phone }),'lookup')
  assert.equal(found.addon_block,'')
  assert.deepEqual(found.addons,[])
  const options = ok(await call({ action:'addonOptions', id:a, phone }),'options')
  assert.deepEqual(options.hosts.map(row => row.code),[plot])
  assert.equal(options.catalog[gear].available,2)
  assert.equal(options.pricing.nights,2)
  assert.equal((await call({ action:'addonOptions', id:a, phone:'0000000000' })).status,404)

  // 2. The price is the booking page's own: (plot + tent + chair) − (plot) with the same rates, discount included.
  const catalog = ok(await call({ action:'lookup', id:a, phone }),'lookup')
  const page = await (await fetch(base + '/api/camp?' + new URLSearchParams({ arrival, departure }))).json()
  const item = code => ({ ...options.catalog[code], quantity:1 })
  const rentals = [{ host:plot, code:tent, quantity:1 },{ host:plot, code:gear, quantity:1 }]
  const withItems = stayPricing([item(plot),item(tent),item(gear)],page.settings,2,page.rates,null,0,rentals)
  const without = stayPricing([item(plot)],page.settings,2,page.rates,null,0,[])
  const expected = withItems.total - without.total
  assert.equal(expected,400 * 2 + 50 * 2 - 200 * 2,'tent 800 + chair 100 − discount 2 adults × 100 × 2 nights')
  const items = rentals
  assert.equal((await call({ action:'createAddon', id:a, phone, items, expectedAmount:expected + 1, requestKey:randomUUID() })).status,409,'stale price')
  assert.equal((await call({ action:'createAddon', id:a, phone, items:[{ host:'A01', code:gear, quantity:1 }], expectedAmount:100, requestKey:randomUUID() })).status,400,'foreign lock')
  assert.equal((await call({ action:'createAddon', id:a, phone, items:[{ host:plot, code:gear, quantity:3 }], expectedAmount:300, requestKey:randomUUID() })).status,409,'over stock')

  // 3. Added: lines, lock, stock for both nights, total and discount move together; the payment window is open.
  const key = randomUUID()
  found = ok(await call({ action:'createAddon', id:a, phone, items, expectedAmount:expected, requestKey:key }),'create')
  assert.equal(found.total,1000 + expected)
  assert.equal(found.tent_discount,withItems.discount - without.discount)
  assert.equal(found.addons.length,1)
  assert.equal(found.addons[0].status,'pending')
  // The payment window is the admin's setting (lib/payment-time.js), 5 minutes when never set.
  const [[setting]] = await db.query("SELECT value_json FROM camp_options WHERE option_key='paymentMinutes'")
  const windowSeconds = Number(setting ? JSON.parse(setting.value_json) : 5) * 60
  assert.ok(found.addons[0].remaining > windowSeconds - 100 && found.addons[0].remaining <= windowSeconds,'add-on payment window: ' + found.addons[0].remaining + 's of ' + windowSeconds + 's')
  assert.ok(found.addon_payment !== undefined)
  assert.ok(found.reschedule_block.includes('เพิ่มอุปกรณ์'),'reschedule held while the addition is open')
  assert.ok(found.addon_block,'one open addition at a time')
  const again = ok(await call({ action:'createAddon', id:a, phone, items, expectedAmount:expected, requestKey:key }),'retry')
  assert.equal(again.total,found.total,'same request twice adds once')
  assert.equal((await call({ action:'createAddon', id:a, phone, items, expectedAmount:expected, requestKey:randomUUID() })).status,409)
  const [allocations] = await db.execute('SELECT code,night,quantity FROM allocations WHERE booking=? AND code IN (?,?) ORDER BY code,night',[a,tent,gear])
  assert.equal(allocations.length,4)
  assert.ok(allocations.every(row => row.quantity === 1))
  assert.equal((await row('SELECT quantity FROM booking_rentals WHERE booking=? AND host=? AND code=?',[a,plot,tent])).quantity,1)

  // 4. Stock is shared: booking B on the same nights sees one chair left and cannot take two.
  const optionsB = ok(await call({ action:'addonOptions', id:b, phone }),'options B')
  assert.equal(optionsB.catalog[gear].available,1)
  const overB = await call({ action:'createAddon', id:b, phone, items:[{ host:'TEST-AQ-' + suffix, code:gear, quantity:2 }], expectedAmount:200, requestKey:randomUUID() })
  assert.equal(overB.status,409,JSON.stringify(overB.data))
  // The booking page's own catalog counts the held items too.
  assert.equal(Number(page.inventory.find(row => row.code === gear)?.available ?? 2),2,'catalog read before the addition')
  const pageAfter = await (await fetch(base + '/api/camp?' + new URLSearchParams({ arrival, departure }))).json()
  assert.equal(Number(pageAfter.inventory.find(row => row.code === gear).available),1)

  // 5. The customer cancels before paying: the booking is exactly as before.
  found = ok(await call({ action:'cancelAddon', id:a, phone, addon:found.addons[0].id }),'cancel')
  assert.equal(found.total,1000)
  assert.equal(found.tent_discount,0)
  assert.equal(found.addons.length,0)
  assert.equal((await row('SELECT COUNT(*) AS n FROM allocations WHERE booking=? AND code IN (?,?)',[a,tent,gear])).n,0)
  assert.equal((await row('SELECT COUNT(*) AS n FROM booking_lines WHERE booking=? AND code IN (?,?)',[a,tent,gear])).n,0)
  assert.equal((await row('SELECT COUNT(*) AS n FROM booking_rentals WHERE booking=?',[a])).n,0)
  assert.equal(found.reschedule_block.includes('เพิ่มอุปกรณ์'),false)

  // 6. Nobody pays within the window: the next stock read frees it, and nothing is kept (no money moved).
  found = ok(await call({ action:'createAddon', id:a, phone, items:[{ host:plot, code:gear, quantity:2 }], expectedAmount:200, requestKey:randomUUID() }),'create 2')
  await db.execute('UPDATE booking_addons SET expires_at=UTC_TIMESTAMP() - INTERVAL 1 SECOND WHERE id=?',[found.addons[0].id])
  const freed = await (await fetch(base + '/api/camp?' + new URLSearchParams({ arrival, departure }))).json()
  assert.equal(Number(freed.inventory.find(row => row.code === gear).available),2)
  assert.equal(await row('SELECT status FROM booking_addons WHERE id=?',[found.addons[0].id]),undefined,'expired addition deleted')
  assert.equal((await row('SELECT total FROM bookings WHERE id=?',[a])).total,1000)
  assert.equal((await row('SELECT COUNT(*) AS n FROM booking_addons WHERE booking=?',[a])).n,0,'cancelled before paying: deleted too')

  // 7. Paid with a slip: the upload belongs to this addition only. A slip file sent before is treated like a duplicate
  // booking slip (lib/payment.js): the addition is rejected, its equipment released, the file kept, the phone counted.
  const [[config]] = await db.query('SELECT id FROM payment_config WHERE id=1')
  found = ok(await call({ action:'createAddon', id:a, phone, items, expectedAmount:expected, requestKey:randomUUID() }),'create 3')
  const addonA = found.addons[0].id
  if (config) {
    const bytes = png()
    const slip = await upload(addonA,bytes)
    found = ok(await call({ action:'submitAddonSlip', id:a, phone, addon:addonA, slip }),'slip')
    assert.ok(found.addons[0].submitted_at)
    assert.equal(found.addon_notice,undefined)
    assert.equal((await call({ action:'cancelAddon', id:a, phone, addon:addonA })).status,409,'cannot cancel after the slip')
    const guardCount = async () => Number((await row('SELECT duplicate_count FROM booking_phone_guards WHERE phone=?',[phone]))?.duplicate_count ?? 0)
    const before = await guardCount()
    // B reuses A's file for its own addition: rejected, its chair goes back, the file is kept, the phone is counted.
    const madeB = ok(await call({ action:'createAddon', id:b, phone, items:[{ host:'TEST-AQ-' + suffix, code:gear, quantity:1 }], expectedAmount:100, requestKey:randomUUID() }),'create B')
    const addonB = madeB.addons[0].id
    assert.equal(madeB.total,1100)
    const reused = ok(await call({ action:'submitAddonSlip', id:b, phone, addon:addonB, slip:await upload(addonB,bytes) }),'duplicate')
    assert.equal(reused.addon_notice,'ปฏิเสธ: พบไฟล์สลิปซ้ำ')
    assert.equal(reused.total,1000,'rejected addition taken off the booking')
    assert.equal(reused.addons.find(row => row.id === addonB).status,'cancelled','kept on record with its slip')
    const keptB = await row('SELECT status,note,slip IS NOT NULL AS has_slip FROM booking_addons WHERE id=?',[addonB])
    assert.deepEqual({ ...keptB, has_slip:Number(keptB.has_slip) },{ status:'cancelled', note:'ปฏิเสธ: พบไฟล์สลิปซ้ำ', has_slip:1 })
    assert.equal((await row('SELECT COUNT(*) AS n FROM allocations WHERE booking=? AND code=?',[b,gear])).n,0)
    assert.equal(await guardCount(),before + 1)
    // The booking's own earlier slip is a duplicate as well (same booking, same file).
    const ownFile = png()
    await db.execute('INSERT INTO payment_file_claims (file_hash,booking) VALUES (SHA2(?,256),?)',[ownFile,b])
    const madeB2 = ok(await call({ action:'createAddon', id:b, phone, items:[{ host:'TEST-AQ-' + suffix, code:gear, quantity:1 }], expectedAmount:100, requestKey:randomUUID() }),'create B2')
    const addonB2 = madeB2.addons.find(row => row.status === 'pending').id
    const own = ok(await call({ action:'submitAddonSlip', id:b, phone, addon:addonB2, slip:await upload(addonB2,ownFile) }),'own duplicate')
    assert.equal(own.addon_notice,'ปฏิเสธ: พบไฟล์สลิปซ้ำ')
    assert.equal(await guardCount(),before + 2)
    // Another addition's upload cannot be claimed for B.
    const madeB3 = ok(await call({ action:'createAddon', id:b, phone, items:[{ host:'TEST-AQ-' + suffix, code:gear, quantity:1 }], expectedAmount:100, requestKey:randomUUID() }),'create B3')
    const addonB3 = madeB3.addons.find(row => row.status === 'pending').id
    const foreign = await call({ action:'submitAddonSlip', id:b, phone, addon:addonB3, slip:await upload(addonA,png()).catch(() => '@storage:00000000-0000-0000-0000-000000000000') })
    assert.notEqual(foreign.status,200)
    ok(await call({ action:'cancelAddon', id:b, phone, addon:addonB3 }),'cancel B3')
    // More than 3 duplicates block the phone, as for bookings.
    await db.execute('UPDATE booking_phone_guards SET duplicate_count=3 WHERE phone=?',[phone])
    const madeB4 = ok(await call({ action:'createAddon', id:b, phone, items:[{ host:'TEST-AQ-' + suffix, code:gear, quantity:1 }], expectedAmount:100, requestKey:randomUUID() }),'create B4')
    const addonB4 = madeB4.addons.find(row => row.status === 'pending').id
    const blocked = ok(await call({ action:'submitAddonSlip', id:b, phone, addon:addonB4, slip:await upload(addonB4,bytes) }),'fourth duplicate')
    assert.equal(blocked.phone_blocked,true)
    assert.equal((await call({ action:'createAddon', id:b, phone, items:[{ host:'TEST-AQ-' + suffix, code:gear, quantity:1 }], expectedAmount:100, requestKey:randomUUID() })).status,403)
    await db.execute('UPDATE booking_phone_guards SET duplicate_count=0,blocked_at=NULL WHERE phone=?',[phone])
  } else console.log('No payment QR set up locally: slip steps skipped')

  // 8. Check-out counts admin additions to collect then: same SQL as app/admin/checkout-data.js.
  await db.execute(`INSERT INTO booking_addons (booking,source,pay,status,revision,items,amount,discount_change,created_at)
    VALUES (?,'admin','checkout','confirmed',0,'[]',150,0,UTC_TIMESTAMP()),(?,'admin','paid','confirmed',0,'[]',70,0,UTC_TIMESTAMP())`,[b,b])
  const { addonCheckoutAmount } = await import('../lib/addon-store.js').catch(() => ({}))
  const fragment = addonCheckoutAmount ? addonCheckoutAmount('b.id')
    : "COALESCE((SELECT SUM(addon.amount) FROM booking_addons addon WHERE addon.booking=b.id AND addon.status='confirmed' AND addon.pay='checkout'),0)"
  assert.equal(Number((await row(`SELECT ${fragment} AS due FROM bookings b WHERE b.id=?`,[b])).due),150)

  console.log('booking add-on tests passed', keep ? `(kept: suffix ${suffix}, booking A ${a}, B ${b}, phone ${phone})` : '')
} finally {
  if (!keep) await cleanup(suffix)
  await db.end()
}
