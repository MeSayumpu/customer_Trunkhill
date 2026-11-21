// Customer side of the booking journey against a hosted server (Dev) through its public API only — no database access,
// no admin. Stock is read from the catalog customers see. Steps: book a free plot with one piece of equipment → another
// customer is refused → slip → add equipment and cancel it → reschedule twice → add equipment with a slip (3 changes)
// → the quota blocks a 4th change, also when asked directly → a booking cancelled on the payment page frees its plot.
// Bookings it makes are named "LOADTEST dev <run>" with phones 0999…; they stay on the server (the admin's approval
// is not part of this test) and are removed afterwards with SQL.
//   TEST_BASE=https://p2s-core.com node scripts/test-dev-journey.mjs
import assert from 'node:assert/strict'
import { register } from 'node:module'
import { randomBytes, randomUUID } from 'node:crypto'

register('data:text/javascript,' + encodeURIComponent(`
export async function resolve(specifier, context, next) {
  if (/^\\.\\.?\\//.test(specifier) && !/\\.[cm]?js$/.test(specifier)) {
    try { return await next(specifier + '.js', context) } catch {}
  }
  return next(specifier, context)
}`))
const { stayPricing } = await import('../lib/pricing.js')
const { addonQuote } = await import('../lib/addon-pricing.js')

const base = process.env.TEST_BASE || 'https://p2s-core.com'
const run = randomBytes(2).toString('hex').toUpperCase()
const guestName = 'LOADTEST dev ' + run
const day = n => new Date(Date.now() + 7 * 3600000 + n * 86400000).toISOString().slice(0,10)
const plus = (date, n) => new Date(Date.parse(date) + n * 864e5).toISOString().slice(0,10)
let passed = 0, failed = 0
const check = (label, ok, detail = '') => { ok ? passed++ : failed++; console.log((ok ? '  ok   ' : '  FAIL ') + label + (detail ? ' — ' + detail : '')) }

const camp = async body => { const r = await fetch(base + '/api/camp',{ method:'POST', headers:{ 'Content-Type':'application/json', 'Accept-Language':'th' }, body:JSON.stringify(body) }); return { status:r.status, data:await r.json().catch(() => ({})) } }
const catalog = async ([a, d]) => { const r = await fetch(`${base}/api/camp?arrival=${a}&departure=${d}`); return r.ok ? r.json() : null }
const free = async (dates, code) => Number((await catalog(dates))?.inventory.find(row => row.code === code)?.available)
const slip = () => Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),randomBytes(128)])
async function upload(url, headers, bytes) {
  const send = async (target, init) => { const r = await fetch(target,{ ...init, headers:{ Origin:base, ...headers, ...init.headers } }); const data = await r.json(); if (!r.ok) throw new Error('upload: ' + JSON.stringify(data)); return data }
  const session = await send(url,{ method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ bytes:bytes.length }) })
  await send(url + '&id=' + session.id + '&part=0',{ method:'PUT', body:bytes })
  return (await send(url,{ method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ id:session.id }) })).value
}
async function reserve(dates, picks, rentals = []) {
  const data = await catalog(dates)
  const rows = picks.map(({ code, quantity }) => ({ ...data.inventory.find(row => row.code === code), quantity }))
  const total = stayPricing(rows,data.settings,2,data.rates,null,0,rentals).total
  const token = randomBytes(32).toString('hex'), phone = '0999' + String(Math.floor(Math.random() * 1e6)).padStart(6,'0')
  const r = await camp({ adults:2, children:0, seniors:0, arrival:dates[0], departure:dates[1], guest:guestName, phone, items:picks, rentalLines:rentals, expectedTotal:total, requestKey:randomUUID(), paymentToken:token })
  return { ...r, id:r.data.id, token, phone }
}
async function pay(b) {
  const auth = { Authorization:'Bearer ' + b.token }
  const value = await upload(`${base}/api/uploads?booking=${b.id}`,auth,slip())
  const form = new FormData(); form.append('slip',value)
  const r = await fetch(`${base}/api/payment?id=${b.id}`,{ method:'POST', headers:auth, body:form })
  return { status:r.status, data:await r.json() }
}
const lookup = async b => (await camp({ action:'lookup', id:b.id, phone:b.phone })).data
async function addEquipment(b, host, code, quantity) {
  const menu = await camp({ action:'addonOptions', id:b.id, phone:b.phone })
  const additions = [{ host, code, quantity }]
  if (menu.status !== 200) return camp({ action:'createAddon', id:b.id, phone:b.phone, items:additions, expectedAmount:0, requestKey:randomUUID() })
  const quote = addonQuote({ ...menu.data, additions, booking:menu.data.pricing })
  return camp({ action:'createAddon', id:b.id, phone:b.phone, items:additions, expectedAmount:quote.amount, requestKey:randomUUID() })
}
const waiting = data => data.addons?.find(row => row.status === 'pending' && !row.submitted_at)
async function move(b, dates) {
  const found = await lookup(b)
  const amend = { id:b.id, phone:b.phone, revision:found.reschedule_count, arrival:dates[0], departure:dates[1] }
  const quote = await camp({ ...amend, action:'quoteAmendment' })
  if (quote.status !== 200) return quote
  return camp({ ...amend, action:'amendBooking' })
}

const made = []
try {
  // A stay of 2 nights about three weeks ahead where a plot and a piece of equipment (stock ≥ 2) are free, with room
  // to move it twice by 3 days.
  let stay, plot, gear
  for (let start = 21; start < 60 && !plot; start += 1) {
    const dates = [day(start), day(start + 2)], later = [[plus(dates[0],3),plus(dates[1],3)],[plus(dates[0],6),plus(dates[1],6)]]
    const lists = await Promise.all([dates,...later].map(catalog))
    // Closed days give no catalog; stays inside a "no reschedule" period cannot be moved, so they are skipped too.
    if (lists.some(list => !list || list.settings?.reschedule_blackout)) continue
    const freeEverywhere = code => lists.every(list => Number(list.inventory.find(row => row.code === code)?.available) >= (code.startsWith('G') ? 2 : 1))
    const plots = lists[0].inventory.filter(row => row.kind === 'plot' && row.code !== 'WHOLE-CAMP' && lists.every(list => Number(list.inventory.find(r => r.code === row.code)?.available) >= 1))
    const gears = lists[0].inventory.filter(row => row.kind === 'gear' && !row.is_tent && lists.every(list => Number(list.inventory.find(r => r.code === row.code)?.available) >= 2))
    if (plots.length >= 2 && gears.length) { stay = dates; plot = plots[0]; gear = gears[0]; var plot2 = plots[1] }
  }
  assert.ok(plot,'no free plot and equipment found in the next weeks')
  const moved1 = [plus(stay[0],3),plus(stay[1],3)], moved2 = [plus(stay[0],6),plus(stay[1],6)]
  console.log(`${base} · run ${run} · plot ${plot.code} · equipment ${gear.code} (${gear.name}) · ${stay.join('→')} then ${moved1[0]}, ${moved2[0]}`)
  const gearBefore = await free(stay,gear.code)

  console.log('1. Booking: plot + 1 equipment rented with it')
  const A = await reserve(stay,[{ code:plot.code, quantity:1 },{ code:gear.code, quantity:1 }],[{ host:plot.code, code:gear.code, quantity:1 }])
  made.push(A.id)
  check('customer A books',A.status === 200,A.status + ' ' + (A.data.error || ''))
  check('catalog: plot taken, equipment one fewer',await free(stay,plot.code) === 0 && await free(stay,gear.code) === gearBefore - 1)

  console.log('2. Another customer, same plot')
  const B = await reserve(stay,[{ code:plot.code, quantity:1 }])
  if (B.id) made.push(B.id)
  check('customer B refused and told the plot is not free',B.status === 409 && B.data.unavailable?.some(row => row.code === plot.code),String(B.status))

  console.log('3. Slip')
  const paid = await pay(A)
  check('slip accepted',paid.status === 200 && paid.data.submitted,paid.status + ' ' + (paid.data.error || ''))
  let found = await lookup(A)
  check('0 changes used, add equipment and reschedule both open',found.changes_used === 0 && !found.addon_block && !found.reschedule_block,
    `used ${found.changes_used} add:${found.addon_block || 'ok'} move:${found.reschedule_block || 'ok'}`)

  console.log('4. Add equipment, then cancel it before paying')
  let r = await addEquipment(A,plot.code,gear.code,1)
  let addon = waiting(r.data)
  check('add-on held: equipment one fewer again, 1 change used',r.status === 200 && await free(stay,gear.code) === gearBefore - 2 && (await lookup(A)).changes_used === 1,r.status + ' ' + (r.data.error || ''))
  check('payment window is the admin setting',addon && addon.remaining > 60,addon ? addon.remaining + 's' : 'no add-on')
  r = await camp({ action:'cancelAddon', id:A.id, phone:A.phone, addon:addon?.id })
  check('cancelled: equipment and change given back',r.status === 200 && await free(stay,gear.code) === gearBefore - 1 && (await lookup(A)).changes_used === 0)

  console.log('5. Change 1 and 2: reschedule twice')
  r = await move(A,moved1)
  check('moved +3 days',r.status === 200,r.status + ' ' + (r.data.error || ''))
  check('old nights free, new nights held',await free(stay,plot.code) === 1 && await free(moved1,plot.code) === 0)
  r = await move(A,moved2)
  check('moved +3 days again',r.status === 200,r.status + ' ' + (r.data.error || ''))
  found = await lookup(A)
  check('2 changes used, plot held on the latest dates only',found.changes_used === 2 && await free(moved1,plot.code) === 1 && await free(moved2,plot.code) === 0,`used ${found.changes_used}`)

  console.log('6. Change 3: add equipment and send its slip')
  r = await addEquipment(A,plot.code,gear.code,1)
  addon = waiting(r.data)
  check('third change accepted',r.status === 200 && !!addon,r.status + ' ' + (r.data.error || ''))
  const addonSlip = await upload(`${base}/api/uploads?addon=${addon.id}`,{ 'X-Booking-Phone':A.phone },slip())
  r = await camp({ action:'submitAddonSlip', id:A.id, phone:A.phone, addon:addon.id, slip:addonSlip })
  check('add-on slip accepted, waiting for the camp',r.status === 200 && r.data.addons?.some(row => row.id === addon.id && row.submitted_at),r.status + ' ' + (r.data.error || ''))

  console.log('7. Quota of 3 used')
  found = await lookup(A)
  check('3 changes used',found.changes_used === 3,`used ${found.changes_used}`)
  check('add equipment blocked by the quota',/ครบตามโควต้า/.test(found.addon_block || ''),found.addon_block)
  check('reschedule blocked by the quota',/ครบตามโควต้า/.test(found.reschedule_block || ''),found.reschedule_block)
  r = await addEquipment(A,plot.code,gear.code,1)
  check('server refuses a 4th change asked directly',r.status !== 200,r.status + ' ' + (r.data.error || ''))

  console.log('8. Cancel on the payment page')
  const C = await reserve(stay,[{ code:plot2.code, quantity:1 }])
  made.push(C.id)
  check('customer C holds a second plot',C.status === 200 && await free(stay,plot2.code) === 0,C.status + ' ' + (C.data.error || ''))
  const cancel = await fetch(`${base}/api/payment?id=${C.id}`,{ method:'DELETE', headers:{ Authorization:'Bearer ' + C.token } })
  check('cancelled: plot free again',cancel.status === 200 && await free(stay,plot2.code) === 1,String(cancel.status))
} catch (error) {
  failed++; console.log('  STOPPED: ' + (error.stack || error.message))
} finally {
  console.log(`\n${passed} passed, ${failed} failed · bookings left on the server: ${made.filter(Boolean).join(', ') || 'none'} (guest "${guestName}")`)
  process.exitCode = failed ? 1 : 0
}
