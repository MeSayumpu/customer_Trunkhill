// Admin side of equipment added after booking (lib/booking-addons.js), called directly against the local MariaDB:
// admin adds before check-in, priced like the booking page; undo; customer's slip approved / rejected; check-out amount.
// lib/ uses extensionless imports (bundled by Next); a resolve hook adds ".js" so Node can load it here.
//   node --env-file=.env.local scripts/test-addon-admin.mjs
import assert from 'node:assert/strict'
import { register } from 'node:module'
import { randomBytes, randomUUID } from 'node:crypto'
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
const { adminAddonOptions, createAdminAddon, reviewAddon, bookingAddons } = await import('../lib/booking-addons.js')
const { addonQuote } = await import('../lib/addon-pricing.js')
const { addonCheckoutAmount, rollbackAddon } = await import('../lib/addon-store.js')
const { database } = await import('../lib/db.js')

const suffix = randomBytes(3).toString('hex').toUpperCase()
const plot = 'TEST-BP-' + suffix, plot2 = 'TEST-BQ-' + suffix, tent = 'TEST-BT-' + suffix, gear = 'TEST-BG-' + suffix
const day = n => new Date(Date.now() + 7 * 3600000 + n * 86400000).toISOString().slice(0,10)
const arrival = day(20), departure = day(23)
const row = async (sql, values) => (await db.execute(sql,values))[0][0]
const rejects = async (work, pattern) => { await assert.rejects(work,error => { assert.match(error.message,pattern); return true }) }
let id
try {
  await db.query('INSERT INTO inventory (code,kind,zone,name,detail,price,stock,active,is_tent,tent_discount_tiers,tent_discount_scope) VALUES ?',[[
    [plot,'plot','A',plot,'',500,1,1,0,null,'booking'],[plot2,'plot','A',plot2,'',500,1,1,0,null,'booking'],
    // Discounted per lock: each lock's adults earn it separately.
    [tent,'gear','GEAR','Lock tent ' + suffix,'',300,4,1,1,'[[1,50],[2,80]]','lock'],
    [gear,'gear','GEAR','Lamp ' + suffix,'',40,3,1,0,null,'booking']]])
  id = randomBytes(10).toString('hex').toUpperCase()
  await db.execute(`INSERT INTO bookings (id,request_key,request_hash,guest,phone,arrival,departure,adults,children,seniors,total,status)
    VALUES (?,?,?,?,'0700000000',?,?,3,0,0,3000,'confirmed')`,[id,randomUUID(),'0'.repeat(64),'Addon admin test ' + suffix,arrival,departure])
  for (const code of [plot,plot2]) {
    await db.execute('INSERT INTO booking_lines (booking,code,name,quantity,amount) VALUES (?,?,?,1,1500)',[id,code,code])
    await db.query('INSERT INTO allocations (code,night,booking,quantity) VALUES ?',[[day(20),day(21),day(22)].map(night => [code,night,id,1])])
  }

  // Before check-in the form is offered with both locks.
  const options = await adminAddonOptions(id)
  assert.equal(options.block,'')
  assert.deepEqual(options.hosts.map(row => row.code).sort(),[plot,plot2].sort())
  assert.equal(options.pricing.nights,3)

  // A tent on each lock: 3 adults split 2 + 1 over the two plots; the discount is per adult: 2 × 80 + 1 × 50 a night.
  const additions = [{ host:[plot,plot2].sort()[0], code:tent, quantity:1 },{ host:[plot,plot2].sort()[1], code:tent, quantity:1 },{ host:plot, code:gear, quantity:2 }]
  const quote = addonQuote({ ...options, additions, booking:options.pricing })
  assert.equal(quote.lines,300 * 2 * 3 + 40 * 2 * 3)
  assert.equal(quote.discountChange,(2 * 80 + 50) * 3)
  assert.equal(quote.amount,1800 + 240 - 630)
  await rejects(createAdminAddon(id,{ items:additions, pay:'checkout', note:'', expectedAmount:quote.amount + 5, requestKey:randomUUID() }),/ราคาเปลี่ยน/)
  await rejects(createAdminAddon(id,{ items:additions, pay:'slip', note:'', expectedAmount:quote.amount, requestKey:randomUUID() }),/วิธีรับเงิน/)
  const key = randomUUID()
  await createAdminAddon(id,{ items:additions, pay:'checkout', note:'โทรมาขอ', expectedAmount:quote.amount, requestKey:key })
  await createAdminAddon(id,{ items:additions, pay:'checkout', note:'โทรมาขอ', expectedAmount:quote.amount, requestKey:key })
  let booking = await row('SELECT total,tent_discount FROM bookings WHERE id=?',[id])
  assert.equal(booking.total,3000 + quote.amount,'added once although sent twice')
  assert.equal(booking.tent_discount,630)
  assert.equal(Number((await row(`SELECT ${addonCheckoutAmount('b.id')} AS due FROM bookings b WHERE b.id=?`,[id])).due),quote.amount)
  assert.equal(Number((await row('SELECT SUM(quantity) AS n FROM allocations WHERE booking=? AND code=?',[id,tent])).n),6)

  // A second addition, already paid: the lamp's last unit. More than the stock is refused.
  const more = await adminAddonOptions(id)
  assert.equal(more.catalog[gear].available,1)
  const one = addonQuote({ ...more, additions:[{ host:plot2, code:gear, quantity:1 }], booking:more.pricing })
  await rejects(createAdminAddon(id,{ items:[{ host:plot2, code:gear, quantity:2 }], pay:'paid', note:'', expectedAmount:80 * 3, requestKey:randomUUID() }),/สต๊อก/)
  await createAdminAddon(id,{ items:[{ host:plot2, code:gear, quantity:1 }], pay:'paid', note:'', expectedAmount:one.amount, requestKey:randomUUID() })
  assert.equal(Number((await row(`SELECT ${addonCheckoutAmount('b.id')} AS due FROM bookings b WHERE b.id=?`,[id])).due),quote.amount,'paid ones are not collected again')

  // Any addition can be undone, not only the newest. The older one first: its tents and lamps come off, the newer lamp stays.
  const [latest, first] = await bookingAddons(id)
  await reviewAddon(first.id,'undo')
  booking = await row('SELECT total,tent_discount FROM bookings WHERE id=?',[id])
  assert.deepEqual({ ...booking },{ total:3000 + one.amount, tent_discount:0 })
  assert.equal((await row('SELECT quantity FROM booking_lines WHERE booking=? AND code=?',[id,gear])).quantity,1)
  assert.equal((await row('SELECT COUNT(*) AS n FROM allocations WHERE booking=? AND code=?',[id,tent])).n,0)
  assert.equal(Number((await row(`SELECT ${addonCheckoutAmount('b.id')} AS due FROM bookings b WHERE b.id=?`,[id])).due),0)
  await reviewAddon(latest.id,'undo')
  booking = await row('SELECT total,tent_discount FROM bookings WHERE id=?',[id])
  assert.deepEqual({ ...booking },{ total:3000, tent_discount:0 })
  assert.equal((await row('SELECT COUNT(*) AS n FROM allocations WHERE booking=? AND code IN (?,?)',[id,tent,gear])).n,0)
  assert.equal((await row('SELECT COUNT(*) AS n FROM booking_lines WHERE booking=?',[id])).n,2)

  // Two tents on one lock, added one at a time: the first earns the lock's discount, the second nothing more. Undoing the
  // first leaves the discount with the second, so the second (collected at check-out) now carries it.
  const lock = [plot,plot2].sort()[0]
  async function addTent() {
    const now = await adminAddonOptions(id)
    const tentQuote = addonQuote({ ...now, additions:[{ host:lock, code:tent, quantity:1 }], booking:now.pricing })
    await createAdminAddon(id,{ items:[{ host:lock, code:tent, quantity:1 }], pay:'checkout', note:'', expectedAmount:tentQuote.amount, requestKey:randomUUID() })
    return tentQuote
  }
  const firstTent = await addTent(), secondTent = await addTent()
  assert.ok(firstTent.discountChange > 0 && secondTent.discountChange === 0,'the second tent earns nothing more')
  const [secondRow, firstRow] = await bookingAddons(id)
  await reviewAddon(firstRow.id,'undo')
  booking = await row('SELECT total,tent_discount FROM bookings WHERE id=?',[id])
  assert.deepEqual({ ...booking },{ total:3000 + firstTent.amount, tent_discount:firstTent.discountChange },'as if only one tent was ever added')
  const carried = await row('SELECT amount,discount_change FROM booking_addons WHERE id=?',[secondRow.id])
  assert.deepEqual({ ...carried },{ amount:firstTent.amount, discount_change:firstTent.discountChange })
  assert.equal(Number((await row(`SELECT ${addonCheckoutAmount('b.id')} AS due FROM bookings b WHERE b.id=?`,[id])).due),firstTent.amount)
  await reviewAddon(secondRow.id,'undo')
  booking = await row('SELECT total,tent_discount FROM bookings WHERE id=?',[id])
  assert.deepEqual({ ...booking },{ total:3000, tent_discount:0 })

  // A discount that would have to move onto an addition already paid cannot: the older one is refused until the newer is undone.
  await addTent()
  const now = await adminAddonOptions(id)
  const paidTent = addonQuote({ ...now, additions:[{ host:lock, code:tent, quantity:1 }], booking:now.pricing })
  await createAdminAddon(id,{ items:[{ host:lock, code:tent, quantity:1 }], pay:'paid', note:'', expectedAmount:paidTent.amount, requestKey:randomUUID() })
  const [paidRow, checkoutRow] = await bookingAddons(id)
  await rejects(reviewAddon(checkoutRow.id,'undo'),/ส่วนลดเต็นท์/)
  await reviewAddon(paidRow.id,'undo')
  await reviewAddon(checkoutRow.id,'undo')
  booking = await row('SELECT total,tent_discount FROM bookings WHERE id=?',[id])
  assert.deepEqual({ ...booking },{ total:3000, tent_discount:0 })
  await db.execute("DELETE FROM booking_addons WHERE booking=? AND status='cancelled'",[id])

  // Giving back only some items: one lamp of two, then one tent (its discount goes with it), then the rest.
  const due = async () => Number((await row(`SELECT ${addonCheckoutAmount('b.id')} AS due FROM bookings b WHERE b.id=?`,[id])).due)
  const mixed = [{ host:lock, code:tent, quantity:2 },{ host:lock, code:gear, quantity:2 }]
  const mixOptions = await adminAddonOptions(id)
  const mixQuote = addonQuote({ ...mixOptions, additions:mixed, booking:mixOptions.pricing })
  await createAdminAddon(id,{ items:mixed, pay:'checkout', note:'', expectedAmount:mixQuote.amount, requestKey:randomUUID() })
  const [mix] = await bookingAddons(id)
  await rejects(reviewAddon(mix.id,'undo',[{ host:lock, code:gear, quantity:3 }]),/มากกว่าที่เพิ่มไว้/)
  await rejects(reviewAddon(mix.id,'undo',[{ host:plot2 === lock ? plot : plot2, code:gear, quantity:1 }]),/มากกว่าที่เพิ่มไว้/)
  await reviewAddon(mix.id,'undo',[{ host:lock, code:gear, quantity:1 }])
  booking = await row('SELECT total,tent_discount FROM bookings WHERE id=?',[id])
  assert.equal(booking.total,3000 + mixQuote.amount - 40 * 3,'one lamp for 3 nights off')
  assert.equal(booking.tent_discount,mixQuote.discountChange)
  let kept = await row('SELECT items,amount,discount_change FROM booking_addons WHERE id=?',[mix.id])
  assert.deepEqual(JSON.parse(kept.items).map(item => [item.code,item.quantity]).sort(),[[tent,2],[gear,1]].sort())
  assert.equal(kept.amount,mixQuote.amount - 120)
  assert.equal(await due(),kept.amount,'check-out collects what is left')
  assert.equal(Number((await row('SELECT SUM(quantity) AS n FROM allocations WHERE booking=? AND code=?',[id,gear])).n),3,'one lamp a night')
  await reviewAddon(mix.id,'undo',[{ host:lock, code:tent, quantity:1 }])
  const oneTent = addonQuote({ ...mixOptions, additions:[{ host:lock, code:tent, quantity:1 },{ host:lock, code:gear, quantity:1 }], booking:mixOptions.pricing })
  booking = await row('SELECT total,tent_discount FROM bookings WHERE id=?',[id])
  assert.deepEqual({ ...booking },{ total:3000 + oneTent.amount, tent_discount:oneTent.discountChange },'as if one tent and one lamp were added')
  kept = await row('SELECT amount,discount_change FROM booking_addons WHERE id=?',[mix.id])
  assert.deepEqual({ ...kept },{ amount:oneTent.amount, discount_change:oneTent.discountChange })
  await reviewAddon(mix.id,'undo',[{ host:lock, code:tent, quantity:1 },{ host:lock, code:gear, quantity:1 }])
  assert.equal(await row('SELECT id FROM booking_addons WHERE id=?',[mix.id]),undefined,'all of it: the whole addition goes')
  booking = await row('SELECT total,tent_discount FROM bookings WHERE id=?',[id])
  assert.deepEqual({ ...booking },{ total:3000, tent_discount:0 })

  // A customer's addition with its slip: approved stays, rejected comes off.
  const customerQuote = addonQuote({ ...(await adminAddonOptions(id)), additions:[{ host:plot, code:gear, quantity:1 }], booking:options.pricing })
  async function customerAddon() {
    const connection = await database().getConnection()
    try {
      const [[booking]] = await connection.execute('SELECT * FROM bookings WHERE id=?',[id])
      const { applyAddon } = await import('../lib/addon-store.js')
      await applyAddon(connection,booking,customerQuote)
      const [result] = await connection.execute(`INSERT INTO booking_addons (booking,source,pay,status,revision,items,amount,discount_change,submitted_at,created_at)
        VALUES (?,'customer','slip','pending',0,?,?,?,UTC_TIMESTAMP(),UTC_TIMESTAMP())`,[id,JSON.stringify(customerQuote.items),customerQuote.amount,customerQuote.discountChange])
      return result.insertId
    } finally { connection.release() }
  }
  const pending = await customerAddon()
  assert.match((await adminAddonOptions(id)).block,/รอชำระเงินหรือรอตรวจสลิป/)
  await reviewAddon(pending,'reject')
  assert.equal((await row('SELECT total FROM bookings WHERE id=?',[id])).total,3000)
  assert.equal((await row('SELECT status FROM booking_addons WHERE id=?',[pending])).status,'cancelled')
  const approved = await customerAddon()
  await reviewAddon(approved,'approve')
  assert.equal((await row('SELECT total FROM bookings WHERE id=?',[id])).total,3000 + customerQuote.amount)
  await rejects(reviewAddon(approved,'undo'),/แอดมินเพิ่มเอง/)
  assert.equal(Number((await row(`SELECT ${addonCheckoutAmount('b.id')} AS due FROM bookings b WHERE b.id=?`,[id])).due),0,'paid by slip, nothing to collect')

  // After check-in the admin adds through the check-in form instead.
  await db.execute('INSERT INTO booking_checkins (booking,booked_adults,booked_children,booked_seniors,checked_in_at) VALUES (?,3,0,0,UTC_TIMESTAMP())',[id])
  assert.match((await adminAddonOptions(id)).block,/Check-in แล้ว/)
  void rollbackAddon
  console.log('admin add-on tests passed')
} finally {
  if (id) for (const table of ['booking_addons','booking_checkins','allocations','booking_rentals','booking_lines']) await db.execute(`DELETE FROM ${table} WHERE booking=?`,[id])
  if (id) await db.execute('DELETE FROM bookings WHERE id=?',[id])
  await db.execute('DELETE FROM inventory WHERE code IN (?,?,?,?)',[plot,plot2,tent,gear])
  await db.end()
  await database().end()
}
