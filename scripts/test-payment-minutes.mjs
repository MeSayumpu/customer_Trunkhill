// Checks that the payment window set in admin (camp_options paymentMinutes, lib/payment-time.js) is what a new booking and
// equipment added later both get, against a running local server and its database. Everything it makes is deleted.
//   node --env-file=.env.local scripts/test-payment-minutes.mjs
// TEST_BASE (default http://127.0.0.1:3001) is the server. Test bookings: guest LOADTEST…, phone 0999… (like the load test).
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import zlib from 'node:zlib'
import { createConnection } from 'mysql2/promise'
import { stayPricing } from '../lib/pricing.js'
import { addonQuote } from '../lib/addon-pricing.js'
import { normalizePaymentMinutes } from '../lib/payment-time.js'

const base = process.env.TEST_BASE || 'http://127.0.0.1:3001'
const db = await createConnection({ uri:process.env.DATABASE_URL, dateStrings:true })
const day = (from, add) => new Date(Date.parse(from) + add * 864e5).toISOString().slice(0,10)
const today = new Intl.DateTimeFormat('en-CA',{ timeZone:'Asia/Bangkok' }).format(new Date())
const camp = async body => {
  const response = await fetch(base + '/api/camp',{ method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(body) })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.action + ': ' + response.status + ' ' + (data.error || ''))
  return data
}
function slipFile(label = randomUUID()) {
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type),data]), size = Buffer.alloc(4), crc = Buffer.alloc(4)
    size.writeUInt32BE(data.length); crc.writeUInt32BE(zlib.crc32(body)); return Buffer.concat([size,body,crc]) }
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',Buffer.from([0,0,0,1, 0,0,0,1, 8,2,0,0,0])),
    chunk('tEXt',Buffer.from('Comment\0' + label)),chunk('IDAT',zlib.deflateSync(Buffer.from([0,255,255,255]))),chunk('IEND',Buffer.alloc(0))])
}

const [[setting]] = await db.query("SELECT value_json FROM camp_options WHERE option_key='paymentMinutes'")
const minutes = normalizePaymentMinutes(setting && (typeof setting.value_json === 'string' ? JSON.parse(setting.value_json) : setting.value_json))
console.log('setting: ' + minutes + ' minutes')
const near = (seconds, label) => {
  assert.ok(Math.abs(seconds - minutes * 60) <= 15,`${label}: ${seconds}s left, expected about ${minutes * 60}s`)
  console.log(`  ok   ${label}: ${seconds}s left (${minutes} min)`)
}

let id
try {
  // A free plot on a night two weeks ahead, priced the way the booking page does it.
  const night = process.env.TEST_NIGHT || day(today,14)
  const catalog = await (await fetch(`${base}/api/camp?arrival=${night}&departure=${day(night,1)}`)).json()
  const plot = catalog.inventory.find(row => row.kind === 'plot' && row.available > 0 && row.code !== 'WHOLE-CAMP')
  assert.ok(plot,'no free plot on ' + night)
  const token = randomBytes(32).toString('hex'), phone = '0999' + String(Math.floor(Math.random() * 1e6)).padStart(6,'0')
  const items = [{ code:plot.code, quantity:1 }]
  const total = stayPricing([{ ...plot, quantity:1 }],catalog.settings,1,catalog.rates,null,0).total
  id = (await camp({ adults:1, children:0, seniors:0, arrival:night, departure:day(night,1), guest:'LOADTEST payment minutes', phone,
    items, expectedTotal:total, requestKey:randomUUID(), paymentToken:token })).id
  const auth = { Authorization:'Bearer ' + token, Origin:base }
  const payment = await (await fetch(`${base}/api/payment?id=${id}`,{ headers:auth })).json()
  near(Number(payment.remaining),'new booking (/payment)')

  // Slip for the booking, so equipment may be added to it.
  const bytes = slipFile(), url = `${base}/api/uploads?booking=${id}`
  const session = await (await fetch(url,{ method:'POST', headers:{ ...auth,'Content-Type':'application/json' }, body:JSON.stringify({ bytes:bytes.length }) })).json()
  await fetch(`${url}&id=${session.id}&part=0`,{ method:'PUT', headers:auth, body:bytes })
  const slip = (await (await fetch(url,{ method:'POST', headers:{ ...auth,'Content-Type':'application/json' }, body:JSON.stringify({ id:session.id }) })).json()).value
  const form = new FormData(); form.append('slip',slip)
  assert.equal((await fetch(`${base}/api/payment?id=${id}`,{ method:'POST', headers:auth, body:form })).status,200,'booking slip')

  // Equipment added to it: the same window.
  const options = await camp({ action:'addonOptions', id, phone })
  const code = options.gear.find(item => options.catalog[item].available > 0)
  assert.ok(code,'no equipment in stock to add')
  const additions = [{ host:options.hosts[0].code, code, quantity:1 }]
  const quote = addonQuote({ ...options, additions, booking:options.pricing })
  const booking = await camp({ action:'createAddon', id, phone, items:additions, expectedAmount:quote.amount, requestKey:randomUUID() })
  const addon = booking.addons.find(row => row.status === 'pending' && !row.submitted_at)
  assert.ok(addon,'add-on not waiting for payment (amount ' + quote.amount + ')')
  near(Number(addon.remaining),'equipment added later')
  await camp({ action:'cancelAddon', id, phone, addon:addon.id })
} finally {
  if (id) {
    await db.query('DELETE FROM booking_addons WHERE booking=?',[id])
    for (const table of ['allocations','booking_rentals','booking_lines','payment_file_claims','booking_payments','booking_references']) {
      await db.query(`DELETE FROM ${table} WHERE booking=?`,[id]).catch(() => {})
    }
    await db.query('DELETE FROM bookings WHERE id=?',[id])
    await db.query("DELETE FROM booking_phone_guards WHERE phone LIKE '0999%'")
    console.log('  test booking removed')
  }
  await db.end()
}
