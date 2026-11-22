// Whole booking journey before a release, against the local app and the local MariaDB, checking stock at every step:
// book (plot + tent rented with it) → another customer refused → slip → admin confirms → the customer adds equipment
// (approved, cancelled, rejected) → reschedules → adds again → the shared quota of 3 changes is used up → payment that
// runs out / is cancelled gives stock back → added equipment whose time runs out gives stock back → admin cancels.
// Uses its own TEST-J* items (plot stock 1, second plot stock 1, tent stock 3, chair stock 2); everything is removed.
//   node --env-file=.env.local scripts/test-full-journey.mjs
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

const base = 'http://127.0.0.1:3001'
const dbUrl = new URL(process.env.DATABASE_URL)
assert.equal(dbUrl.hostname, '127.0.0.1', 'Run this script against a local database')
assert.equal(dbUrl.port, '33316', 'Use the isolated MariaDB container')
const db = await createConnection({ uri:process.env.DATABASE_URL, dateStrings:true })
const { stayPricing } = await import('../lib/pricing.js')
const { addonQuote } = await import('../lib/addon-pricing.js')
const { reviewAddon } = await import('../lib/booking-addons.js')
const { database } = await import('../lib/db.js')

const suffix = randomBytes(2).toString('hex').toUpperCase()
const P = 'TEST-JP-' + suffix, Q = 'TEST-JQ-' + suffix, T = 'TEST-JT-' + suffix, G = 'TEST-JG-' + suffix
const date = n => new Date(Date.now() + 7 * 3600000 + n * 86400000).toISOString().slice(0,10)
// Stay and reschedule use the nights 15 to 20 days ahead, moved later past any night the camp is closed or booked as a
// whole camp (on those nights the booking page offers nothing, which this test is not about).
let offset = 0
for (;; offset++) {
  const nights = Array.from({ length:6 }, (_, n) => date(offset + 15 + n))
  const [[{ blocked }]] = await db.query(
    `SELECT EXISTS(SELECT 1 FROM allocations WHERE code='WHOLE-CAMP' AND night IN (?))
       OR EXISTS(SELECT 1 FROM camp_calendar WHERE kind='closed' AND start_date <= ? AND end_date >= ?) AS blocked`,
    [nights,nights.at(-1),nights[0]])
  if (!Number(blocked)) break
}
const day = n => date(n + (n >= 15 ? offset : 0))
const stay = [day(15), day(17)], moved = [day(18), day(20)]
const guestName = 'LOADTEST journey ' + suffix
let passed = 0, failed = 0
const results = []
function check(label, ok, detail = '') {
  results.push({ label, ok }); ok ? passed++ : failed++
  console.log((ok ? '  ok   ' : '  FAIL ') + label + (detail ? ' — ' + detail : ''))
}

async function camp(body) {
  const response = await fetch(base + '/api/camp',{ method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(body) })
  return { status:response.status, data:await response.json().catch(() => ({})) }
}
const catalog = async ([arrival, departure]) => (await fetch(`${base}/api/camp?arrival=${arrival}&departure=${departure}`)).json()
const free = async (dates, code) => Number((await catalog(dates)).inventory.find(row => row.code === code)?.available)
// Held stock in the database, per night, counting only live holds (as the server does).
async function held(code, night) {
  const [[row]] = await db.execute(`SELECT COALESCE(SUM(a.quantity),0) AS n FROM allocations a WHERE a.code=? AND a.night=?
    AND NOT EXISTS (SELECT 1 FROM booking_payments p WHERE p.booking=a.booking AND p.submitted_at IS NULL AND p.expires_at<=UTC_TIMESTAMP())`,[code,night])
  return Number(row.n)
}
const nightsOf = ([arrival, departure]) => { const out = []; for (let d = arrival; d < departure; d = new Date(Date.parse(d) + 864e5).toISOString().slice(0,10)) out.push(d); return out }
async function heldEveryNight(code, dates) { return Promise.all(nightsOf(dates).map(night => held(code,night))) }
const slip = () => Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),randomBytes(96)])

async function upload(url, headers, bytes) {
  const send = async (target, init) => {
    const response = await fetch(target,{ ...init, headers:{ Origin:base, ...headers, ...init.headers } })
    const data = await response.json(); if (!response.ok) throw new Error('upload: ' + JSON.stringify(data)); return data
  }
  const session = await send(url,{ method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ bytes:bytes.length }) })
  await send(url + '&id=' + session.id + '&part=0',{ method:'PUT', body:bytes })
  return (await send(url,{ method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ id:session.id }) })).value
}

// A customer booking through the real API: the total is worked out the way the booking page does it.
async function reserve(dates, picks, rentals = [], adults = 2) {
  const data = await catalog(dates)
  const rows = picks.map(({ code, quantity }) => ({ ...data.inventory.find(row => row.code === code), quantity }))
  const total = stayPricing(rows,data.settings,adults,data.rates,null,0,rentals).total
  const token = randomBytes(32).toString('hex'), phone = '0999' + String(Math.floor(Math.random() * 1e6)).padStart(6,'0')
  const result = await camp({ adults, children:0, seniors:0, arrival:dates[0], departure:dates[1], guest:guestName, phone,
    items:picks, rentalLines:rentals, expectedTotal:total, requestKey:randomUUID(), paymentToken:token })
  return { ...result, id:result.data.id, token, phone, total }
}
async function pay(booking) {
  const auth = { Authorization:'Bearer ' + booking.token }
  const value = await upload(`${base}/api/uploads?booking=${booking.id}`,auth,slip())
  const form = new FormData(); form.append('slip',value)
  const response = await fetch(`${base}/api/payment?id=${booking.id}`,{ method:'POST', headers:auth, body:form })
  return { status:response.status, data:await response.json() }
}
const lookup = async booking => (await camp({ action:'lookup', id:booking.id, phone:booking.phone })).data
// Admin "อนุมัติ" (app/admin/actions.js changeStatus 'confirmed'): only the status changes once a slip is in.
const adminConfirm = id => db.execute("UPDATE bookings SET status='confirmed' WHERE id=? AND status='pending'",[id])
async function addEquipment(booking, host, code, quantity) {
  const menu = await camp({ action:'addonOptions', id:booking.id, phone:booking.phone })
  const additions = [{ host, code, quantity }]
  // Menu refused (e.g. quota used up): send the request anyway, as a tampered client would, to see the server refuse it.
  if (menu.status !== 200) return camp({ action:'createAddon', id:booking.id, phone:booking.phone, items:additions, expectedAmount:0, requestKey:randomUUID(), menu:menu.data.error })
  const options = menu.data
  const quote = addonQuote({ ...options, additions, booking:options.pricing })
  return camp({ action:'createAddon', id:booking.id, phone:booking.phone, items:additions, expectedAmount:quote.amount, requestKey:randomUUID() })
}
const waitingAddon = data => data.addons?.find(row => row.status === 'pending' && !row.submitted_at)
async function payAddon(booking, addon) {
  const value = await upload(`${base}/api/uploads?addon=${addon.id}`,{ 'X-Booking-Phone':booking.phone },slip())
  return camp({ action:'submitAddonSlip', id:booking.id, phone:booking.phone, addon:addon.id, slip:value })
}

const made = []
try {
  await db.query('INSERT INTO inventory (code,kind,zone,name,detail,price,stock,active,is_tent,tent_discount_tiers) VALUES ?',[[
    [P,'plot','A',P,'',300,1,1,0,null], [Q,'plot','A',Q,'',300,1,1,0,null],
    [T,'gear','GEAR','Journey tent ' + suffix,'',400,3,1,1,null], [G,'gear','GEAR','Journey chair ' + suffix,'',50,2,1,0,null]]])
  const [[policy]] = await db.query('SELECT reschedule_limit FROM settings WHERE id=1')
  const limit = Number(policy.reschedule_limit)
  console.log(`items ${P} ${Q} ${T} ${G} · stay ${stay.join('→')} · moved ${moved.join('→')} · quota ${limit}`)

  console.log('1. Booking: plot + tent rented with it')
  const A = await reserve(stay,[{ code:P, quantity:1 },{ code:T, quantity:1 }],[{ host:P, code:T, quantity:1 }])
  made.push(A.id)
  check('customer A books',A.status === 200,A.status + ' ' + (A.data.error || ''))
  check('plot held on every night',(await heldEveryNight(P,stay)).every(n => n === 1))
  check('tent held on every night',(await heldEveryNight(T,stay)).every(n => n === 1))
  check('booking page shows plot taken, tent 2 left',await free(stay,P) === 0 && await free(stay,T) === 2)

  console.log('2. Someone else wants the same plot')
  const B = await reserve(stay,[{ code:P, quantity:1 }])
  if (B.id) made.push(B.id)
  check('customer B is refused (409) and told what is not free',B.status === 409 && B.data.unavailable?.some(row => row.code === P),B.status)

  console.log('3. Slip, then admin confirms')
  const paid = await pay(A)
  check('slip accepted',paid.status === 200 && paid.data.submitted,paid.status + ' ' + (paid.data.error || ''))
  await adminConfirm(A.id)
  let found = await lookup(A)
  check('booking confirmed, 0 changes used, both buttons open',found.status === 'confirmed' && found.changes_used === 0 && !found.addon_block && !found.reschedule_block,
    `${found.status} used ${found.changes_used} add:${found.addon_block || 'ok'} move:${found.reschedule_block || 'ok'}`)

  console.log('4. Change 1: customer adds a chair, pays, admin approves')
  let r = await addEquipment(A,P,G,1)
  check('add-on accepted',r.status === 200,r.status + ' ' + (r.data.error || ''))
  let addon = waitingAddon(r.data)
  check('chair held on every night',(await heldEveryNight(G,stay)).every(n => n === 1))
  check('changes used 1',r.data.changes_used === 1 || (await lookup(A)).changes_used === 1)
  check('reschedule waits while the add-on is open',!!(await lookup(A)).reschedule_block)
  r = await payAddon(A,addon)
  check('add-on slip accepted',r.status === 200,r.status + ' ' + (r.data.error || ''))
  await reviewAddon(addon.id,'approve')
  found = await lookup(A)
  check('approved: still 1 change, chair still held',found.changes_used === 1 && (await heldEveryNight(G,stay)).every(n => n === 1))

  console.log('5. Customer adds a second chair, then cancels it before paying')
  r = await addEquipment(A,P,G,1)
  addon = waitingAddon(r.data)
  check('second chair held (2 of 2)',(await heldEveryNight(G,stay)).every(n => n === 2) && await free(stay,G) === 0)
  check('changes used 2 while it waits',(await lookup(A)).changes_used === 2)
  r = await camp({ action:'cancelAddon', id:A.id, phone:A.phone, addon:addon.id })
  check('cancel accepted',r.status === 200,r.status + ' ' + (r.data.error || ''))
  check('chair given back (1 of 2), change given back (1)',(await heldEveryNight(G,stay)).every(n => n === 1) && (await lookup(A)).changes_used === 1)

  console.log('6. Customer adds 2 tents, pays, admin rejects the slip')
  r = await addEquipment(A,P,T,2)
  addon = waitingAddon(r.data)
  check('tents held (3 of 3)',(await heldEveryNight(T,stay)).every(n => n === 3) && await free(stay,T) === 0)
  await payAddon(A,addon)
  await reviewAddon(addon.id,'reject')
  found = await lookup(A)
  check('rejected: tents given back (1 of 3), change given back',(await heldEveryNight(T,stay)).every(n => n === 1) && found.changes_used === 1,
    `held ${(await heldEveryNight(T,stay)).join('/')} used ${found.changes_used}`)

  console.log('7. Change 2: reschedule 3 days later')
  const amend = { id:A.id, phone:A.phone, revision:found.reschedule_count, arrival:moved[0], departure:moved[1] }
  r = await camp({ ...amend, action:'quoteAmendment' })
  check('quote for the new dates',r.status === 200,r.status + ' ' + (r.data.error || ''))
  r = await camp({ ...amend, action:'amendBooking' })
  check('reschedule saved',r.status === 200,r.status + ' ' + (r.data.error || ''))
  check('old nights released (plot, tent, chair)',[P,T,G].every(code => true) &&
    (await heldEveryNight(P,stay)).every(n => n === 0) && (await heldEveryNight(T,stay)).every(n => n === 0) && (await heldEveryNight(G,stay)).every(n => n === 0))
  check('new nights held (plot 1, tent 1, chair 1)',(await heldEveryNight(P,moved)).every(n => n === 1) &&
    (await heldEveryNight(T,moved)).every(n => n === 1) && (await heldEveryNight(G,moved)).every(n => n === 1),
    `P ${(await heldEveryNight(P,moved))} T ${(await heldEveryNight(T,moved))} G ${(await heldEveryNight(G,moved))}`)
  found = await lookup(A)
  check('changes used 2 (1 add-on + 1 reschedule)',found.changes_used === 2,`used ${found.changes_used}`)

  console.log('8. Change 3: another chair, approved')
  r = await addEquipment(A,P,G,1)
  addon = waitingAddon(r.data)
  check('third change accepted',r.status === 200 && !!addon,r.status + ' ' + (r.data.error || ''))
  await payAddon(A,addon)
  await reviewAddon(addon.id,'approve')
  found = await lookup(A)
  check('changes used 3, chairs held 2 on the new nights',found.changes_used === 3 && (await heldEveryNight(G,moved)).every(n => n === 2))

  console.log('9. Quota used up')
  check('add equipment blocked with the quota message',/ครบตามโควต้า/.test(found.addon_block || ''),found.addon_block)
  check('reschedule blocked with the quota message',/ครบตามโควต้า/.test(found.reschedule_block || ''),found.reschedule_block)
  r = await addEquipment(A,P,T,1)
  check('server refuses a 4th add-on even if asked directly',r.status !== 200,r.status + ' ' + (r.data.error || ''))
  r = await camp({ id:A.id, phone:A.phone, revision:found.reschedule_count, arrival:stay[0], departure:stay[1], action:'quoteAmendment' })
  check('server refuses a 4th change by reschedule',r.status !== 200,r.status + ' ' + (r.data.error || ''))
  check('nothing extra was held by the refused requests',(await heldEveryNight(T,moved)).every(n => n === 1) && (await heldEveryNight(P,stay)).every(n => n === 0))

  console.log('10. Payment time runs out / customer cancels on the payment page')
  const C = await reserve(stay,[{ code:Q, quantity:1 }])
  made.push(C.id)
  check('customer C holds the second plot',C.status === 200 && await free(stay,Q) === 0)
  await db.execute('UPDATE booking_payments SET expires_at=UTC_TIMESTAMP() - INTERVAL 1 SECOND WHERE booking=?',[C.id])
  check('time ran out: plot free again for others',await free(stay,Q) === 1)
  const D = await reserve(stay,[{ code:Q, quantity:1 }])
  made.push(D.id)
  check('customer D can book it straight away',D.status === 200,D.status + ' ' + (D.data.error || ''))
  const cancelled = await fetch(`${base}/api/payment?id=${D.id}`,{ method:'DELETE', headers:{ Authorization:'Bearer ' + D.token } })
  check('D cancels on the payment page',cancelled.status === 200,String(cancelled.status))
  check('plot free again after cancelling, no holds left',await free(stay,Q) === 1 && (await heldEveryNight(Q,stay)).every(n => n === 0))

  console.log('11. Added equipment whose payment time runs out')
  const E = await reserve(stay,[{ code:P, quantity:1 }])
  made.push(E.id)
  check('customer E books the plot A moved away from',E.status === 200,E.status + ' ' + (E.data.error || ''))
  await pay(E); await adminConfirm(E.id)
  r = await addEquipment(E,P,G,2)
  addon = waitingAddon(r.data)
  check('E holds 2 chairs on the old nights',(await heldEveryNight(G,stay)).every(n => n === 2) && (await lookup(E)).changes_used === 1)
  await db.execute('UPDATE booking_addons SET expires_at=UTC_TIMESTAMP() - INTERVAL 1 SECOND WHERE id=?',[addon.id])
  found = await lookup(E)
  check('time ran out: chairs given back, change given back, add-on gone',(await heldEveryNight(G,stay)).every(n => n === 0) && found.changes_used === 0 && !found.addons.length,
    `held ${(await heldEveryNight(G,stay))} used ${found.changes_used} addons ${found.addons.length}`)

  console.log('12. Admin cancels a confirmed booking (same statements as changeStatus "cancelled")')
  await db.execute('DELETE FROM allocations WHERE booking=?',[A.id])
  await db.execute("UPDATE bookings SET status='cancelled' WHERE id=?",[A.id])
  check('all of A\'s stock is free on the new nights',await free(moved,P) === 1 && await free(moved,T) === 3 && await free(moved,G) === 2)

  console.log('13. Whole database: no night is oversold')
  const [over] = await db.query(`SELECT a.code,a.night,SUM(a.quantity) AS used,i.stock FROM allocations a JOIN inventory i ON i.code=a.code
    WHERE a.night>=? AND NOT EXISTS (SELECT 1 FROM booking_payments p WHERE p.booking=a.booking AND p.submitted_at IS NULL AND p.expires_at<=UTC_TIMESTAMP())
    GROUP BY a.code,a.night,i.stock HAVING used>i.stock`,[day(0)])
  check('no item held beyond its stock on any future night',!over.length,over.map(row => `${row.code} ${row.night} ${row.used}/${row.stock}`).join(', '))
} catch (error) {
  failed++
  console.log('  STOPPED: ' + (error.stack || error.message))
} finally {
  const [rows] = await db.execute('SELECT id FROM bookings WHERE guest=?',[guestName])
  const ids = [...new Set([...made.filter(Boolean),...rows.map(row => row.id)])]
  for (const id of ids) {
    for (const table of ['booking_addons','payment_file_claims','allocations','booking_rentals','booking_lines','booking_payments','booking_references','booking_reschedule_history','booking_amendments','booking_checkins']) {
      await db.execute(`DELETE FROM ${table} WHERE booking=?`,[id]).catch(() => {})
    }
    await db.execute('DELETE FROM bookings WHERE id=?',[id])
  }
  await db.execute("DELETE FROM booking_phone_guards WHERE phone LIKE '0999%'")
  await db.execute('DELETE FROM inventory WHERE code IN (?,?,?,?)',[P,Q,T,G])
  await db.end(); await database().end()
  console.log(`\n${passed} passed, ${failed} failed · test data removed (${ids.length} bookings, 4 items)`)
  process.exitCode = failed ? 1 : 0
}
