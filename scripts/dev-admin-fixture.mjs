// A booking on a hosted server (Dev) for walking through the admin screens, made through the customer API only:
// arriving today for 2 nights, a free plot plus one piece of equipment, booking slip sent, then one more piece of
// equipment added with its own slip. Guest "LOADTEST dev admin <run>", phone 0999…; remove it with SQL afterwards.
//   TEST_BASE=https://p2s-core.com node scripts/dev-admin-fixture.mjs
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
const today = new Intl.DateTimeFormat('en-CA',{ timeZone:'Asia/Bangkok' }).format(new Date())
const plus = (date, n) => new Date(Date.parse(date) + n * 864e5).toISOString().slice(0,10)
const stay = [today, plus(today,2)]
const camp = async body => { const r = await fetch(base + '/api/camp',{ method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(body) }); const data = await r.json(); if (!r.ok) throw new Error(body.action + ': ' + r.status + ' ' + data.error); return data }
const slip = () => Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),randomBytes(128)])
async function upload(url, headers) {
  const send = async (target, init) => { const r = await fetch(target,{ ...init, headers:{ Origin:base, ...headers, ...init.headers } }); const data = await r.json(); if (!r.ok) throw new Error('upload: ' + JSON.stringify(data)); return data }
  const bytes = slip()
  const session = await send(url,{ method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ bytes:bytes.length }) })
  await send(url + '&id=' + session.id + '&part=0',{ method:'PUT', body:bytes })
  return (await send(url,{ method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ id:session.id }) })).value
}

const data = await (await fetch(`${base}/api/camp?arrival=${stay[0]}&departure=${stay[1]}`)).json()
if (!data.inventory) throw new Error('catalog: ' + JSON.stringify(data))
const plot = data.inventory.find(row => row.kind === 'plot' && row.code !== 'WHOLE-CAMP' && Number(row.available) >= 1)
const gear = data.inventory.find(row => row.kind === 'gear' && !row.is_tent && Number(row.available) >= 3)
const picks = [{ code:plot.code, quantity:1 },{ code:gear.code, quantity:1 }], rentals = [{ host:plot.code, code:gear.code, quantity:1 }]
const total = stayPricing(picks.map(p => ({ ...data.inventory.find(row => row.code === p.code), quantity:p.quantity })),data.settings,2,data.rates,null,0,rentals).total
const run = randomBytes(2).toString('hex').toUpperCase()
const token = randomBytes(32).toString('hex'), phone = '0999' + String(Math.floor(Math.random() * 1e6)).padStart(6,'0')
const booking = await camp({ adults:2, children:0, seniors:0, arrival:stay[0], departure:stay[1], guest:'LOADTEST dev admin ' + run, phone, items:picks, rentalLines:rentals, expectedTotal:total, requestKey:randomUUID(), paymentToken:token })
const auth = { Authorization:'Bearer ' + token }
const form = new FormData(); form.append('slip',await upload(`${base}/api/uploads?booking=${booking.id}`,auth))
const paid = await (await fetch(`${base}/api/payment?id=${booking.id}`,{ method:'POST', headers:auth, body:form })).json()
const menu = await camp({ action:'addonOptions', id:booking.id, phone })
const additions = [{ host:plot.code, code:gear.code, quantity:1 }]
const added = await camp({ action:'createAddon', id:booking.id, phone, items:additions, expectedAmount:addonQuote({ ...menu, additions, booking:menu.pricing }).amount, requestKey:randomUUID() })
const addon = added.addons.find(row => row.status === 'pending' && !row.submitted_at)
await camp({ action:'submitAddonSlip', id:booking.id, phone, addon:addon.id, slip:await upload(`${base}/api/uploads?addon=${addon.id}`,{ 'X-Booking-Phone':phone }) })
const after = await (await fetch(`${base}/api/camp?arrival=${stay[0]}&departure=${stay[1]}`)).json()
console.log(JSON.stringify({ id:booking.id, reference:paid.reference, phone, plot:plot.code, gear:gear.code, gearName:gear.name, stay,
  gearFreeBefore:Number(gear.available), gearFreeNow:Number(after.inventory.find(row => row.code === gear.code).available),
  plotFreeNow:Number(after.inventory.find(row => row.code === plot.code).available), addon:addon.id }))
