// Stock at check-in and check-out, against the local MariaDB (lib/checkin-items.js):
// equipment added at check-in and taken off again before check-out gives back exactly its stock, line, total and the
// amount due; a check-out before the departure day frees tonight and the nights after it.
// A booking for today (2 nights) with its own TEST-K* items; removed at the end unless --keep (then the booking stays
// checked in, for trying the check-in and check-out screens; run again with --cleanup to remove it).
//   node --env-file=.env.local scripts/test-checkin-checkout-stock.mjs [--keep | --cleanup]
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
const { removeCheckinItem, releaseNightsFrom } = await import('../lib/checkin-items.js')
const { transaction, database } = await import('../lib/db.js')
const { today } = await import('../lib/camp.js')

async function cleanup() {
  const [rows] = await db.query("SELECT id FROM bookings WHERE guest LIKE 'LOADTEST checkin %'")
  for (const { id } of rows) for (const table of ['allocations','booking_lines','booking_checkin_items','booking_checkins','booking_checkouts','booking_payments','booking_references'])
    await db.execute(`DELETE FROM ${table} WHERE booking=?`,[id]).catch(() => {})
  if (rows.length) await db.query('DELETE FROM bookings WHERE id IN (?)',[rows.map(row => row.id)])
  await db.query("DELETE FROM inventory WHERE code LIKE 'TEST-K%'")
  return rows.length
}
if (process.argv.includes('--cleanup')) { console.log('removed ' + await cleanup() + ' bookings'); await db.end(); await database().end(); process.exit(0) }

const date = today(), shift = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0,10)
const arrival = date, departure = shift(date,2), nights = [arrival, shift(date,1)]
const suffix = randomBytes(2).toString('hex').toUpperCase()
const P = 'TEST-KP-' + suffix, T = 'TEST-KT-' + suffix
const id = randomBytes(10).toString('hex').toUpperCase()
let passed = 0, failed = 0
const check = (label, ok, detail = '') => { ok ? passed++ : failed++; console.log((ok ? '  ok   ' : '  FAIL ') + label + (detail ? ' — ' + detail : '')) }
const held = async (code, night) => Number((await db.execute('SELECT COALESCE(SUM(quantity),0) AS n FROM allocations WHERE code=? AND night=?',[code,night]))[0][0].n)
const one = async (sql, values) => (await db.execute(sql,values))[0][0]

// What app/admin/checkin-actions.js saveCheckin does for one piece of equipment, with the nights still ahead.
async function addAtCheckin(code, name, price, quantity, stayNights) {
  const line = price * quantity * stayNights.length
  await db.execute('INSERT INTO booking_lines (booking,code,name,quantity,amount) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE quantity=quantity+VALUES(quantity),amount=amount+VALUES(amount)',[id,code,name,quantity,line])
  await db.query('INSERT INTO allocations (code,night,booking,quantity) VALUES ? ON DUPLICATE KEY UPDATE quantity=quantity+VALUES(quantity)',[stayNights.map(night => [code,night,id,quantity])])
  await db.execute('INSERT INTO booking_checkin_items (booking,code,name,quantity,unit_price,nights,amount,created_at) VALUES (?,?,?,?,?,?,?,UTC_TIMESTAMP())',[id,code,name,quantity,price,stayNights.length,line])
  await db.execute('UPDATE bookings SET total=total+? WHERE id=?',[line,id])
  await db.execute('UPDATE booking_checkins SET added_amount=added_amount+? WHERE booking=?',[line,id])
  return (await one('SELECT MAX(id) AS id FROM booking_checkin_items WHERE booking=?',[id])).id
}

try {
  await db.query('INSERT INTO inventory (code,kind,zone,name,detail,price,stock,active,is_tent) VALUES ?',[[[P,'plot','A',P,'',300,1,1,0],[T,'gear','GEAR','Check-in tent ' + suffix,'',400,5,1,1]]])
  await db.execute(`INSERT INTO bookings (id,request_key,request_hash,guest,phone,arrival,departure,adults,children,seniors,total,status)
    VALUES (?,?,?,?,'0999000111',?,?,2,0,0,600,'confirmed')`,[id,randomUUID(),'0'.repeat(64),'LOADTEST checkin ' + suffix,arrival,departure])
  await db.execute('INSERT INTO booking_lines (booking,code,name,quantity,amount) VALUES (?,?,?,1,600)',[id,P,P])
  await db.query('INSERT INTO allocations (code,night,booking,quantity) VALUES ?',[nights.map(night => [P,night,id,1])])
  // Booked with 1 tent already, so removing the check-in tents must leave that one in place.
  await db.execute("INSERT INTO booking_lines (booking,code,name,quantity,amount) VALUES (?,?,'tent',1,800)",[id,T])
  await db.query('INSERT INTO allocations (code,night,booking,quantity) VALUES ?',[nights.map(night => [T,night,id,1])])
  await db.execute('UPDATE bookings SET total=1400 WHERE id=?',[id])
  await db.execute('INSERT INTO booking_checkins (booking,booked_adults,booked_children,booked_seniors,note,added_amount,checked_in_at) VALUES (?,2,0,0,\'\',0,UTC_TIMESTAMP())',[id])
  console.log(`booking ${id} · ${arrival} → ${departure} · plot ${P} · tent ${T} (stock 5, 1 booked)`)

  console.log('1. Check-in: 3 tents typed instead of 1, then 1 more tent')
  const wrong = await addAtCheckin(T,'Check-in tent',400,3,nights)
  const right = await addAtCheckin(T,'Check-in tent',400,1,nights)
  check('tents held 5 of 5 on both nights',(await held(T,nights[0])) === 5 && (await held(T,nights[1])) === 5)
  check('amount due 3,200 (3×400×2 + 1×400×2)',Number((await one('SELECT added_amount FROM booking_checkins WHERE booking=?',[id])).added_amount) === 3200)

  console.log('2. The wrong line is removed')
  const error = await transaction(connection => removeCheckinItem(connection,id,wrong))
  check('removed without error',error === null,error || '')
  check('tents held back to 2 on both nights',(await held(T,nights[0])) === 2 && (await held(T,nights[1])) === 2)
  const line = await one('SELECT quantity,amount FROM booking_lines WHERE booking=? AND code=?',[id,T])
  check('booking line back to 2 tents, 1,600 baht',Number(line.quantity) === 2 && Number(line.amount) === 1600,JSON.stringify(line))
  check('booking total back to 2,200',Number((await one('SELECT total FROM bookings WHERE id=?',[id])).total) === 2200)
  check('amount due back to 800',Number((await one('SELECT added_amount FROM booking_checkins WHERE booking=?',[id])).added_amount) === 800)
  check('the line is gone, the other one stays',!(await one('SELECT id FROM booking_checkin_items WHERE id=?',[wrong])) && !!(await one('SELECT id FROM booking_checkin_items WHERE id=?',[right])))
  check('removing it twice is refused',typeof (await transaction(connection => removeCheckinItem(connection,id,wrong))) === 'string')

  console.log('2b. Checked in: no reschedule, even with 0 days\' notice')
  const base = 'http://127.0.0.1:3001'
  const camp = async body => { const r = await fetch(base + '/api/camp',{ method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(body) }); return { status:r.status, data:await r.json() } }
  const [[policy]] = await db.query('SELECT reschedule_notice_days FROM settings WHERE id=1')
  await db.execute('UPDATE settings SET reschedule_notice_days=0 WHERE id=1')
  try {
    const found = (await camp({ action:'lookup', id, phone:'0999000111' })).data
    check('booking page says it cannot be moved after check-in',/Check-in แล้ว/.test(found.reschedule_block || ''),found.reschedule_block || found.error)
    const moved = await camp({ action:'quoteAmendment', id, phone:'0999000111', revision:0, arrival:shift(date,1), departure:shift(date,3) })
    check('server refuses the reschedule (409)',moved.status === 409,moved.status + ' ' + (moved.data.error || ''))
  } finally { await db.execute('UPDATE settings SET reschedule_notice_days=? WHERE id=1',[policy.reschedule_notice_days]) }

  console.log('2c. Admin adds equipment ahead only up to the arrival day')
  const { addonBlock } = await import('../lib/addon-store.js')
  const past = await addonBlock(database(),{ id:'0'.repeat(20), status:'confirmed', arrival:shift(date,-1), departure:shift(date,1) },'admin',date)
  check('refused the day after arrival, pointing to the check-in form',/Check-in/.test(past),past)
  const onDay = await addonBlock(database(),{ id:'0'.repeat(20), status:'confirmed', arrival:date, departure:shift(date,1) },'admin',date)
  check('still allowed on the arrival day itself (nothing past yet)',!/เลยวันเข้าพัก/.test(onDay),onDay || 'allowed')

  console.log('2d. Added equipment whose time ran out gives stock back when the check-in screen opens')
  const before = await held(T,nights[0])
  await db.execute(`INSERT INTO booking_addons (booking,source,pay,status,revision,items,amount,discount_change,created_at,expires_at)
    VALUES (?,'customer','slip','pending',0,?,800,0,UTC_TIMESTAMP(),UTC_TIMESTAMP() - INTERVAL 1 MINUTE)`,[id,JSON.stringify([{ host:P, code:T, name:'tent', quantity:1, amount:800 }])])
  await db.execute('UPDATE booking_lines SET quantity=quantity+1,amount=amount+800 WHERE booking=? AND code=?',[id,T])
  await db.execute('UPDATE bookings SET total=total+800 WHERE id=?',[id])
  for (const night of nights) await db.execute('UPDATE allocations SET quantity=quantity+1 WHERE booking=? AND code=? AND night=?',[id,T,night])
  check('expired addition still holds a tent before anything runs',(await held(T,nights[0])) === before + 1)
  const { createHmac } = await import('node:crypto')
  const expiry = String(Date.now() + 60000)
  const cookie = 'trunkhill_admin=' + expiry + '.' + createHmac('sha256',process.env.ADMIN_SESSION_SECRET).update(expiry).digest('hex')
  const page = await fetch(`${base}/admin?section=checkin&status=all&q=${id}&view=${id}`,{ headers:{ Cookie:cookie } })
  // The page streams: read it to the end so the dialog (and its clean-up) has finished on the server.
  const html = await page.text()
  check('check-in screen opens with this booking',page.ok && html.includes(id),String(page.status))
  check('tent given back once the screen opened',(await held(T,nights[0])) === before && !(await one('SELECT id FROM booking_addons WHERE booking=?',[id])),`held ${await held(T,nights[0])} (was ${before})`)

  console.log('3. Early check-out today (departure is the day after tomorrow)')
  if (process.argv.includes('--keep')) { console.log('  kept for the screens: booking ' + id); process.exitCode = failed ? 1 : 0 }
  else {
    await db.execute("INSERT INTO booking_checkouts (booking,version) VALUES (?,1) ON DUPLICATE KEY UPDATE version=version",[id]).catch(() => {})
    const freed = await transaction(connection => releaseNightsFrom(connection,id,date))
    check('tonight and tomorrow freed for the plot and the tents',(await held(P,nights[0])) === 0 && (await held(P,nights[1])) === 0 && (await held(T,nights[0])) === 0 && (await held(T,nights[1])) === 0,freed + ' rows freed')
    await db.execute('INSERT INTO allocations (code,night,booking,quantity) VALUES (?,?,?,1)',[P,shift(date,-1),id])
    await transaction(connection => releaseNightsFrom(connection,id,date))
    check('a night already stayed (yesterday) is kept on record',(await held(P,shift(date,-1))) === 1)
  }
} catch (error) {
  failed++; console.log('  STOPPED: ' + (error.stack || error.message))
} finally {
  if (!process.argv.includes('--keep')) await cleanup()
  await db.end(); await database().end()
  console.log(`\n${passed} passed, ${failed} failed`)
  process.exitCode = failed ? 1 : 0
}
