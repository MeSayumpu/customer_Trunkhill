// Tent discounts: per booking (the original rule), per lock, and items that take another item's discount away.
//   node scripts/test-tent-discount.mjs [path to an older lib/pricing.js to compare the per-booking rule with]
// Needs no database and no server.
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { stayPricing, lockTentDiscount } from '../lib/pricing.js'

const settings = { mode:'plot' }
const night = { plot_price:0 }
const plot = code => ({ code, kind:'plot', price:0, quantity:1 })
const room = (code, adults) => ({ code, kind:'room', price:1500, quantity:1, room_base_guests:2, guests:{ adults, seniors:0, children:0 } })
const steps = [[1,200],[2,150]]
const tent = (code, quantity, { scope = 'booking', blocks = null, price = 600, tiers = steps } = {}) =>
  ({ code, kind:'gear', is_tent:1, price, quantity, tent_discount_tiers:JSON.stringify(tiers), tent_discount_scope:scope,
     tent_discount_blocks:blocks && JSON.stringify(blocks) })
const gear = (code, quantity) => ({ code, kind:'gear', is_tent:0, price:50, quantity })
const discount = (rows, adults, rentals, { nights = 1, seniors = 0, wholeCamp = null } = {}) =>
  stayPricing(rows, settings, adults, Array.from({ length:nights }, () => night), wholeCamp, seniors, rentals).discount
let passed = 0
const check = (name, actual, expected) => { assert.equal(actual, expected, name); passed++; console.log('  ok   ' + name + ' — ' + actual) }

console.log('The booking in the owner\'s example: D06 (2 adults) rents a dome and a tarp, D09 (2 adults) rents a dome')
const plots = [plot('D06'), plot('D09')]
const rentals = [{ host:'D06', code:'DOME', quantity:1 }, { host:'D06', code:'TARP', quantity:1 }, { host:'D09', code:'DOME', quantity:1 }]
const example = options => [...plots, tent('DOME', 2, options.dome), tent('TARP', 1, { price:300, ...options.tarp })]
check('per booking, as it is today', discount(example({}), 4, rentals), 600)
check('per lock, nothing ticked: every item keeps its discount', discount(example({ dome:{ scope:'lock' }, tarp:{ scope:'lock' } }), 4, rentals), 900)
check('per lock, the dome takes the tarp\'s discount away', discount(example({ dome:{ scope:'lock', blocks:['TARP'] }, tarp:{ scope:'lock' } }), 4, rentals), 600)
check('two nights double it', discount(example({ dome:{ scope:'lock', blocks:['TARP'] }, tarp:{ scope:'lock' } }), 4, rentals, { nights:2 }), 1200)

console.log('Two domes on two locks, no tarp')
const domes = [{ host:'D06', code:'DOME', quantity:1 }, { host:'D09', code:'DOME', quantity:1 }]
check('per booking: one dome\'s worth', discount([...plots, tent('DOME', 2)], 4, domes), 300)
check('per lock: each lock gets its own', discount([...plots, tent('DOME', 2, { scope:'lock' })], 4, domes), 600)

console.log('Per lock follows the adults billed on each lock')
check('3 adults on 2 locks (2 + 1): 300 + 200', discount([...plots, tent('DOME', 2, { scope:'lock' })], 3, domes), 500)
check('2 adults on 2 locks (1 + 1): 200 + 200', discount([...plots, tent('DOME', 2, { scope:'lock' })], 2, domes), 400)
check('seniors alone are billed like adults', discount([...plots, tent('DOME', 2, { scope:'lock' })], 0, domes, { seniors:4 }), 600)
check('a tarp alone keeps its own discount', discount([plot('D06'), tent('TARP', 1, { scope:'lock', price:300 })], 2, [{ host:'D06', code:'TARP', quantity:1 }]), 300)
check('the discount never exceeds the rent', discount([plot('D06'), tent('TARP', 1, { scope:'lock', price:250 })], 2, [{ host:'D06', code:'TARP', quantity:1 }]), 250)
check('two of one model on one lock: one discount, as before', discount([plot('D06'), tent('DOME', 2, { scope:'lock' })], 2, [{ host:'D06', code:'DOME', quantity:2 }]), 300)

console.log('Taking a discount away')
const pair = (dome, tarp) => [...plots, tent('DOME', 1, dome), tent('TARP', 1, { price:300, ...tarp })]
check('only on the same lock: a dome on D06 leaves the tarp on D09 alone',
  discount(pair({ scope:'lock', blocks:['TARP'] }, { scope:'lock' }), 4, [{ host:'D06', code:'DOME', quantity:1 }, { host:'D09', code:'TARP', quantity:1 }]), 600)
check('an item without a discount of its own still takes the other\'s away',
  discount(pair({ scope:'lock', blocks:['TARP'], tiers:[] }, { scope:'lock' }), 4, [{ host:'D06', code:'DOME', quantity:1 }, { host:'D06', code:'TARP', quantity:1 }]), 0)
check('a per-booking item named by another is cut for the whole booking',
  discount(pair({ scope:'lock', blocks:['TARP'] }, {}), 4, [{ host:'D06', code:'DOME', quantity:1 }, { host:'D09', code:'TARP', quantity:1 }]), 300)
check('a chain: A cuts B, B cuts C — renting all three leaves only A',
  discount([plot('D06'), tent('A', 1, { scope:'lock', blocks:['B'] }), tent('B', 1, { scope:'lock', blocks:['C'] }), tent('C', 1, { scope:'lock' })], 2,
    ['A','B','C'].map(code => ({ host:'D06', code, quantity:1 }))), 300)
check('an item naming itself is ignored', lockTentDiscount([tent('A', 1, { scope:'lock', blocks:['A'] })], 2), 300)

console.log('Where no discount applies')
check('a tent rented with a room, per lock', discount([plot('D06'), room('TB1', 2), tent('DOME', 1, { scope:'lock' })], 4, [{ host:'TB1', code:'DOME', quantity:1 }]), 0)
check('the same tent rented with the plot instead', discount([plot('D06'), room('TB1', 2), tent('DOME', 1, { scope:'lock' })], 4, [{ host:'D06', code:'DOME', quantity:1 }]), 300)
check('a whole-camp stay', discount([{ code:'WHOLE-CAMP', kind:'plot', price:0, quantity:1 }, tent('DOME', 1, { scope:'lock' })], 4, [{ host:'WHOLE-CAMP', code:'DOME', quantity:1 }], { wholeCamp:5000 }), 0)
check('a booking without a plot', discount([room('TB1', 2), tent('DOME', 1, { scope:'lock' })], 2, [{ host:'TB1', code:'DOME', quantity:1 }]), 0)
check('ordinary gear is never discounted', discount([plot('D06'), gear('FAN', 2)], 2, [{ host:'D06', code:'FAN', quantity:2 }]), 0)
check('a per-lock tent the request did not tie to a lock counts with the first plot', discount([plot('D06'), tent('DOME', 1, { scope:'lock' })], 2, []), 300)

// With every model on "per booking" and nothing ticked, the result must be exactly what the earlier code gave.
if (process.argv[2]) {
  const older = await import(pathToFileURL(resolve(process.argv[2])))
  const random = max => Math.floor(Math.random() * max)
  let compared = 0
  for (let i = 0; i < 20000; i++) {
    const hosts = Array.from({ length:1 + random(4) }, (_, n) => plot('P' + n))
    if (random(4) === 0) hosts.push(room('TB1', 1 + random(3)))
    const models = Array.from({ length:random(4) }, (_, n) => tent('T' + n, 1 + random(3), { price:[250,300,600,1000][random(4)],
      tiers:[[[2,150]],[[1,200],[2,150]],[[1,100],[3,120]],[]][random(4)] }))
    const rows = [...hosts, ...models, ...(random(2) ? [gear('FAN', 1 + random(3))] : [])]
    const lines = models.flatMap(model => random(5) === 0 ? [] : [{ host:hosts[random(hosts.length)].code, code:model.code, quantity:model.quantity }])
    const adults = random(9), seniors = random(3), nights = 1 + random(3)
    const args = [rows, settings, adults, Array.from({ length:nights }, () => night), null, seniors]
    const now = stayPricing(...args, lines), before = older.stayPricing(...args)
    assert.equal(now.discount, before.discount, 'discount differs from the earlier code: ' + JSON.stringify({ rows, lines, adults, seniors, nights }))
    assert.equal(now.total, before.total, 'total differs from the earlier code')
    compared++
  }
  console.log(`  ok   ${compared} random bookings with every model per booking: same discount and total as the earlier code`)
  passed++
}
console.log(`\n${passed} checks passed`)
