import { database, transaction } from './db'
import { addonHosts, addonQuote, addonRemovalDiscount } from './addon-pricing'
import { addonBlock as storeBlock, addonItems, applyAddon, lockAddonStock, releaseExpiredAddons, rollbackAddon, stayNightList } from './addon-store'
import { assertStock, bookingIdentity, CampError, codePattern, integer, lockStaySettings, lookup, phoneNumber, today } from './camp'
import { liveAllocation } from './payment-rules'
import { paymentMinutes } from './camp-options'
import { itemOrder } from './rentals'
import { lockPhoneGuard } from './phone-guard'
import { claimUpload, ensureStorage, lockStorage } from './storage'

export const addonSources = { customer:'ลูกค้าเพิ่มเอง', admin:'แอดมินเพิ่มให้' }
export const addonPays = { slip:'โอนพร้อมสลิป', checkout:'เก็บเงินตอน Check-out', paid:'รับเงินแล้ว' }
const maxAdded = 99
const addonBlock = (connection, booking, by) => storeBlock(connection,booking,by,today())

// Everything the add-equipment screens need to show the choice and work out its price the way the server will:
// the booking's lines and rentals, the locks equipment can go with, and the rental equipment with what is still free
// on every night of the stay (this booking's own items count as taken).
export async function addonOptions(connection, booking) {
  const [lines] = await connection.execute(
    `SELECT l.code,l.name,l.quantity,l.amount,l.room_adults,l.room_seniors,l.room_children,i.kind FROM booking_lines l
     JOIN inventory i ON i.code=l.code WHERE l.booking=? ORDER BY ${itemOrder}`,[booking.id])
  const [rentals] = await connection.execute('SELECT host,code,quantity FROM booking_rentals WHERE booking=? ORDER BY host,code',[booking.id])
  const [inventory] = await connection.execute(
    `SELECT i.code,i.kind,i.name,i.detail,i.price,i.stock,i.is_tent,i.sort_order,i.tent_discount_tiers,i.tent_discount_per_guest,
       i.tent_discount_guest_limit,i.tent_discount_scope,i.tent_discount_blocks,i.room_base_guests,i.room_extra_guest_price,i.active,
       EXISTS(SELECT 1 FROM inventory_photos p WHERE p.code=i.code) AS has_photo,
       GREATEST(0,i.stock-COALESCE(a.peak,0)) AS available
     FROM inventory i LEFT JOIN (
       SELECT code,MAX(used) AS peak FROM (
         SELECT a.code,a.night,SUM(a.quantity) AS used FROM allocations a
         WHERE a.night >= ? AND a.night < ? AND ${liveAllocation} GROUP BY a.code,a.night
       ) nightly GROUP BY code
     ) a ON a.code=i.code
     WHERE (i.kind='gear' AND i.active=1) OR i.code IN (SELECT code FROM booking_lines WHERE booking=?)
     ORDER BY ${itemOrder}`,[booking.arrival,booking.departure,booking.id])
  const [[settings]] = await connection.query('SELECT mode FROM settings WHERE id=1')
  const catalog = Object.fromEntries(inventory.map(row => [row.code,{ ...row, available:Number(row.available) }]))
  return {
    lines, rentals, catalog, settings:{ mode:settings.mode },
    hosts:addonHosts(lines,rentals).map(({code,name,kind}) => ({code,name,kind})),
    gear:inventory.filter(row => row.kind === 'gear' && row.active).map(row => row.code),
    pricing:{ adults:booking.adults, seniors:booking.seniors, nights:stayNightList(booking.arrival,booking.departure).length,
      tent_discount:booking.tent_discount },
  }
}

// [{host,code,quantity}] from the request, checked against the booking's locks; quantities of one item on one lock are added up.
function readAdditions(value, options) {
  if (!Array.isArray(value) || !value.length || value.length > 200) throw new CampError('เลือกอุปกรณ์ที่ต้องการเพิ่มอย่างน้อย 1 รายการ')
  const hosts = new Set(options.hosts.map(host => host.code))
  const gear = new Set(options.gear)
  const merged = new Map()
  const closed = new Map()
  for (const row of value) {
    if (!row || typeof row.host !== 'string' || typeof row.code !== 'string' || !codePattern.test(row.host) || !codePattern.test(row.code) ||
        !integer(row.quantity,1,maxAdded)) throw new CampError('ข้อมูลอุปกรณ์ไม่ถูกต้อง กรุณาเลือกใหม่')
    if (!hosts.has(row.host)) throw new CampError('อุปกรณ์ต้องอยู่ในล็อกหรือห้องพักของการจองนี้')
    // Equipment the camp stopped renting since the menu was read: listed like stock that ran out (lib/camp.js assertStock).
    if (!gear.has(row.code)) closed.set(row.code,{ code:row.code, name:options.catalog[row.code]?.name || row.code,
      wanted:(closed.get(row.code)?.wanted || 0) + row.quantity, left:0, closed:true })
    const key = row.host + ':' + row.code
    merged.set(key,{ host:row.host, code:row.code, quantity:(merged.get(key)?.quantity || 0) + row.quantity })
  }
  if (closed.size) throw new CampError('อุปกรณ์บางรายการปิดให้เช่าแล้ว กรุณาเลือกใหม่',409,{ unavailable:[...closed.values()] })
  return [...merged.values()].sort((a,b) => a.host.localeCompare(b.host) || a.code.localeCompare(b.code))
}

// Checks stock and price inside the caller's transaction (booking row already locked) and puts the items on the booking.
async function addItems(connection, booking, body, expectedAmount) {
  const options = await addonOptions(connection,booking)
  const additions = readAdditions(body.items,options)
  await lockStaySettings(connection,false)
  await lockAddonStock(connection,additions.map(row => row.code))
  const fresh = await addonOptions(connection,booking)
  const quote = addonQuote({ ...fresh, additions, booking:fresh.pricing })
  const wanted = new Map()
  for (const row of additions) wanted.set(row.code,(wanted.get(row.code) || 0) + row.quantity)
  await assertStock(connection,[...wanted].map(([code,quantity]) => ({ code, name:fresh.catalog[code].name, quantity, stock:fresh.catalog[code].stock })),
    booking.arrival,booking.departure)
  if (quote.amount < 0) throw new CampError('คำนวณยอดไม่ได้ กรุณาติดต่อแคมป์',409)
  if (expectedAmount !== quote.amount) throw new CampError('ราคาเปลี่ยน กรุณาตรวจสอบยอดแล้วยืนยันอีกครั้ง',409)
  await applyAddon(connection,booking,quote)
  return quote
}

const addonRow = (booking, source, pay, status, quote, extra = {}) => ({
  booking:booking.id, source, pay, status, revision:booking.reschedule_count, items:JSON.stringify(quote.items),
  amount:quote.amount, discount_change:quote.discountChange, ...extra,
})
async function insertAddon(connection, row, expires) {
  const columns = Object.keys(row)
  const [result] = await connection.execute(
    `INSERT INTO booking_addons (${columns.join(',')},created_at${expires ? ',expires_at' : ''})
     VALUES (${columns.map(() => '?').join(',')},UTC_TIMESTAMP()${expires ? ',UTC_TIMESTAMP() + INTERVAL ? MINUTE' : ''})`,
    expires ? [...Object.values(row),await paymentMinutes(connection)] : Object.values(row))
  return result.insertId
}

function deadlock(error) {
  if (['ER_LOCK_DEADLOCK','ER_LOCK_WAIT_TIMEOUT'].includes(error.code)) throw new CampError('ระบบกำลังประมวลผล กรุณาลองอีกครั้ง',503)
  throw error
}

// ---- Customer: add equipment from the booking page, then send the slip within the payment window ----

async function customerBooking(connection, body, lock = false) {
  const identity = bookingIdentity(body.id,phoneNumber(body.phone))
  const [[booking]] = await connection.execute(`SELECT * FROM bookings WHERE id=? AND phone=?${lock ? ' FOR UPDATE' : ''}`,identity)
  if (!booking) throw new CampError('ไม่พบรายการจอง',404)
  return booking
}

export async function customerAddonOptions(body) {
  await releaseExpiredAddons()
  const connection = await database().getConnection()
  try {
    const booking = await customerBooking(connection,body)
    const block = await addonBlock(connection,booking,'customer')
    if (block) throw new CampError(block,409)
    return addonOptions(connection,booking)
  } finally { connection.release() }
}

export async function createCustomerAddon(body) {
  if (typeof body.requestKey !== 'string' || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(body.requestKey)) throw new CampError('รหัสคำขอไม่ถูกต้อง')
  if (!integer(body.expectedAmount,0,10000000)) throw new CampError('ยอดไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง')
  await releaseExpiredAddons()
  let id
  try {
    await transaction(async connection => {
      const booking = await customerBooking(connection,body,true)
      // The same request sent twice (a double tap, a network retry) answers with the booking as it is now.
      const [[previous]] = await connection.execute('SELECT id FROM booking_addons WHERE request_key=?',[body.requestKey])
      if (previous) { id = booking.id; return }
      const guard = await lockPhoneGuard(connection,booking.phone)
      if (guard.blocked_at) throw new CampError('เบอร์โทรนี้ถูกระงับ กรุณาติดต่อแคมป์เพื่อปลดล็อก',403)
      const block = await addonBlock(connection,booking,'customer')
      if (block) throw new CampError(block,409)
      const quote = await addItems(connection,booking,body,body.expectedAmount)
      // Nothing to pay (free items): the addition is done at once, like a booking with a total of 0.
      const free = quote.amount === 0
      await insertAddon(connection,addonRow(booking,'customer','slip',free ? 'confirmed' : 'pending',quote,
        { request_key:body.requestKey }),!free)
      id = booking.id
    })
  } catch (error) { deadlock(error) }
  return lookup(id,phoneNumber(body.phone))
}

// The customer gives up an addition before sending its slip: its items come off the booking at once.
export async function cancelCustomerAddon(body) {
  if (!integer(body.addon,1,4294967295)) throw new CampError('ไม่พบรายการเพิ่มอุปกรณ์',404)
  let id
  try {
    await transaction(async connection => {
      const booking = await customerBooking(connection,body,true)
      id = booking.id
      const [[addon]] = await connection.execute("SELECT * FROM booking_addons WHERE id=? AND booking=? AND source='customer' FOR UPDATE",[body.addon,booking.id])
      if (!addon) throw new CampError('ไม่พบรายการเพิ่มอุปกรณ์',404)
      if (addon.status === 'cancelled') return
      if (addon.status !== 'pending' || addon.submitted_at) throw new CampError('ส่งสลิปแล้ว กรุณาติดต่อแคมป์เพื่อยกเลิก',409)
      await lockAddonStock(connection,addonItems(addon).map(item => item.code))
      await rollbackAddon(connection,booking,addon)
      // Given up before any slip: nothing was paid, so nothing is kept.
      await connection.execute('DELETE FROM booking_addons WHERE id=?',[addon.id])
    })
  } catch (error) { deadlock(error) }
  return lookup(id,phoneNumber(body.phone))
}

// Upload owner of an addition's slip (app/api/uploads): only while it waits for its slip.
export async function addonUploadOwner(addonId, phone) {
  if (!/^\d{1,10}$/.test(String(addonId)) || !/^\+?\d{8,15}$/.test(phoneNumber(phone))) return null
  const [[row]] = await database().execute(
    `SELECT a.id FROM booking_addons a JOIN bookings b ON b.id=a.booking WHERE a.id=? AND b.phone=? AND a.status='pending'
       AND a.submitted_at IS NULL AND a.expires_at > UTC_TIMESTAMP()`,[addonId,phoneNumber(phone)])
  return row ? 'addon:' + row.id : null
}

const duplicateNote = 'ปฏิเสธ: พบไฟล์สลิปซ้ำ'

export async function submitAddonSlip(body) {
  if (!integer(body.addon,1,4294967295)) throw new CampError('ไม่พบรายการเพิ่มอุปกรณ์',404)
  let id, rejected = null
  try {
    await transaction(async connection => {
      await lockStorage(connection)
      const booking = await customerBooking(connection,body,true)
      id = booking.id
      const [[addon]] = await connection.execute(
        "SELECT *,expires_at > UTC_TIMESTAMP() AS live FROM booking_addons WHERE id=? AND booking=? AND source='customer' FOR UPDATE",[body.addon,booking.id])
      if (!addon) throw new CampError('ไม่พบรายการเพิ่มอุปกรณ์',404)
      if (addon.submitted_at) return
      if (addon.status !== 'pending' || !addon.live) throw new CampError('หมดเวลาชำระเงิน ระบบคืนอุปกรณ์ที่กันไว้แล้ว กรุณาเลือกใหม่',409)
      const [[config]] = await connection.query('SELECT id FROM payment_config WHERE id=1')
      if (!config) throw new CampError('แคมป์ยังไม่ได้ตั้งค่า QR รับเงิน',409)
      const guard = await lockPhoneGuard(connection,booking.phone)
      if (guard.blocked_at) throw new CampError('เบอร์โทรนี้ถูกระงับ กรุณาติดต่อแคมป์เพื่อปลดล็อก',403)
      const { content, mime, fileHash } = await claimUpload(connection,body.slip,'addon:' + addon.id,'slip')
      // Same protection as a booking's slip (lib/payment.js): a file already sent for any booking — this one's own
      // booking slip included — rejects the addition, gives its equipment back, keeps the file for the admin to see,
      // and counts towards the phone's block (blocked after more than 3). The admin can switch the check off.
      // The claim row is the record of every slip file ever sent; inserting it also queues a twin sent at the same moment.
      const [claim] = await connection.execute('INSERT IGNORE INTO payment_file_claims (file_hash,booking) VALUES (?,?)',[fileHash,booking.id])
      const usedBefore = claim.affectedRows === 0
      const [[settings]] = await connection.query('SELECT slip_duplicate_check FROM settings WHERE id=1')
      if (usedBefore && Number(settings?.slip_duplicate_check ?? 1)) {
        const count = Number(guard.duplicate_count) + 1
        await connection.execute('UPDATE booking_phone_guards SET duplicate_count=?,blocked_at=IF(? > 3,UTC_TIMESTAMP(),NULL) WHERE phone=?',[count,count,guard.phone])
        await lockAddonStock(connection,addonItems(addon).map(item => item.code))
        await rollbackAddon(connection,booking,addon)
        await connection.execute(`UPDATE booking_addons SET submitted_at=UTC_TIMESTAMP(),mime=?,slip=?,status='cancelled',closed_at=UTC_TIMESTAMP(),note=? WHERE id=?`,
          [mime,content,duplicateNote,addon.id])
        await ensureStorage(connection)
        rejected = { addon_notice:duplicateNote, phone_blocked:count > 3 }
        return
      }
      await connection.execute('UPDATE booking_addons SET submitted_at=UTC_TIMESTAMP(),mime=?,slip=? WHERE id=?',[mime,content,addon.id])
      await ensureStorage(connection)
    })
  } catch (error) { deadlock(error) }
  // A rejected slip answers with the booking as it is now (the equipment is back off it) and why.
  return { ...(await lookup(id,phoneNumber(body.phone))), ...(rejected || {}) }
}

// ---- Admin ----

export async function adminAddonOptions(bookingId) {
  const connection = await database().getConnection()
  try {
    const [[booking]] = await connection.execute('SELECT * FROM bookings WHERE id=?',[bookingId])
    if (!booking) return null
    const block = await addonBlock(connection,booking,'admin')
    return { block, ...(block ? {} : await addonOptions(connection,booking)) }
  } finally { connection.release() }
}

// The admin adds equipment before check-in: priced like the booking page, collected at check-out or already paid.
export async function createAdminAddon(bookingId, { items, pay, note, expectedAmount, requestKey }) {
  if (!Object.hasOwn(addonPays,pay) || pay === 'slip') throw new CampError('เลือกวิธีรับเงิน')
  if (typeof note !== 'string' || note.length > 500) throw new CampError('หมายเหตุต้องไม่เกิน 500 ตัวอักษร')
  await releaseExpiredAddons()
  try {
    await transaction(async connection => {
      const [[booking]] = await connection.execute('SELECT * FROM bookings WHERE id=? FOR UPDATE',[bookingId])
      if (!booking) throw new CampError('ไม่พบรายการจอง',404)
      const [[previous]] = await connection.execute('SELECT id FROM booking_addons WHERE request_key=?',[requestKey])
      if (previous) return
      if (booking.status !== 'confirmed') throw new CampError('เพิ่มอุปกรณ์ได้เฉพาะรายการที่ยืนยันแล้ว',409)
      const block = await addonBlock(connection,booking,'admin')
      if (block) throw new CampError(block,409)
      const quote = await addItems(connection,booking,{ items },expectedAmount)
      await insertAddon(connection,addonRow(booking,'admin',pay,'confirmed',quote,{ request_key:requestKey, note:note.trim(), closed_at:null }),false)
    })
  } catch (error) { deadlock(error) }
}

// What taking an addition off the booking changes. The newest one still on the booking comes off exactly as it went on.
// An older one leaves later additions whose tent discount was worked out with it on the booking, so the discount is
// worked out again without its items; any difference from what the addition itself recorded moves onto the newest later
// addition collected at check-out, so check-out still asks for the right amount. With no such addition to carry it, the
// older one cannot come off on its own.
async function takenOff(connection, booking, addon) {
  const [later] = await connection.execute(
    "SELECT id,source,pay,status,amount FROM booking_addons WHERE booking=? AND id>? AND status<>'cancelled' ORDER BY id DESC FOR UPDATE",
    [booking.id,addon.id])
  if (!later.length) return addon
  const items = addonItems(addon)
  const options = await addonOptions(connection,booking)
  const change = addonRemovalDiscount({ ...options, removals:items, booking:options.pricing })
  // The total comes down by its items + change. Positive shift: by more than this addition recorded (its discount stays
  // on the booking, now earned by a later item), so the later one costs that much less; negative: by less.
  const shift = change + addon.discount_change
  if (shift !== 0) {
    const carrier = later.find(row => row.source === 'admin' && row.status === 'confirmed' && row.pay === 'checkout')
    if (!carrier || carrier.amount - shift < 0)
      throw new CampError('รายการนี้มีผลกับส่วนลดเต็นท์ของรายการที่เพิ่มทีหลัง กรุณายกเลิกรายการที่ใหม่กว่าก่อน',409)
    await connection.execute('UPDATE booking_addons SET amount=amount-?,discount_change=discount_change+? WHERE id=?',[shift,shift,carrier.id])
  }
  return { ...addon, discount_change:-change, amount:items.reduce((sum, item) => sum + item.amount, 0) + change }
}

// The items the admin chose to give back from one addition ([{host,code,quantity}], from the check-in or booking dialog),
// checked against what the addition holds. null when everything in it goes back (the whole addition is undone).
function readReturned(value, items) {
  if (value == null) return null
  if (!Array.isArray(value) || !value.length || value.length > 200) throw new CampError('เลือกอุปกรณ์ที่จะคืนอย่างน้อย 1 รายการ')
  const wanted = new Map()
  for (const row of value) {
    if (!row || typeof row.host !== 'string' || typeof row.code !== 'string' || !integer(row.quantity,1,maxAdded)) throw new CampError('ข้อมูลอุปกรณ์ไม่ถูกต้อง กรุณาเลือกใหม่')
    const key = row.host + ':' + row.code
    wanted.set(key,(wanted.get(key) || 0) + row.quantity)
  }
  const returned = []
  for (const [key, quantity] of wanted) {
    const item = items.find(row => row.host + ':' + row.code === key)
    if (!item || quantity > item.quantity) throw new CampError('จำนวนที่คืนมากกว่าที่เพิ่มไว้ กรุณาเลือกใหม่',409)
    returned.push({ ...item, quantity, amount:Math.round(item.amount * quantity / item.quantity) })
  }
  const all = returned.length === items.length && returned.every(row => items.find(item => item.host === row.host && item.code === row.code).quantity === row.quantity)
  return all ? null : returned
}

// Gives back part of an addition: those items come off the booking and its stock, the tent discount is worked out again
// without them, and the addition keeps the rest — at check-out it is collected (or was paid) for what is left.
async function returnSome(connection, booking, addon, returned) {
  const options = await addonOptions(connection,booking)
  const change = addonRemovalDiscount({ ...options, removals:returned, booking:options.pricing })
  const lines = returned.reduce((sum, item) => sum + item.amount, 0)
  const amount = addon.amount - lines - change
  if (amount < 0) throw new CampError('คืนบางรายการแบบนี้ไม่ได้ เพราะส่วนลดเต็นท์ของรายการนี้เปลี่ยน กรุณาคืนทั้งรายการ',409)
  await lockStaySettings(connection,false)
  await lockAddonStock(connection,returned.map(item => item.code))
  await rollbackAddon(connection,booking,{ items:JSON.stringify(returned), amount:lines + change, discount_change:-change })
  const left = addonItems(addon).map(item => {
    const back = returned.find(row => row.host === item.host && row.code === item.code)
    return back ? { ...item, quantity:item.quantity - back.quantity, amount:item.amount - back.amount } : item
  }).filter(item => item.quantity > 0)
  await connection.execute('UPDATE booking_addons SET items=?,amount=?,discount_change=discount_change+? WHERE id=?',
    [JSON.stringify(left),amount,change,addon.id])
}

// Approve or reject a customer's addition once its slip is in, or undo an addition the admin made, before check-in and
// only on the dates it was added for. Any of them can be taken back, not only the newest (see takenOff). An undo may
// give back only some of its items (returned: [{host,code,quantity}]); without it, or with all of them, the whole goes.
export async function reviewAddon(addonId, decision, returned = null) {
  if (!['approve','reject','undo'].includes(decision)) throw new CampError('คำสั่งไม่ถูกต้อง')
  try {
    await transaction(async connection => {
      const [[found]] = await connection.execute('SELECT booking FROM booking_addons WHERE id=?',[addonId])
      if (!found) throw new CampError('ไม่พบรายการเพิ่มอุปกรณ์',404)
      const [[booking]] = await connection.execute('SELECT * FROM bookings WHERE id=? FOR UPDATE',[found.booking])
      const [[addon]] = await connection.execute('SELECT * FROM booking_addons WHERE id=? FOR UPDATE',[addonId])
      if (!booking || !addon) throw new CampError('ไม่พบรายการเพิ่มอุปกรณ์',404)
      const [[checkout]] = await connection.execute('SELECT completed_at FROM booking_checkouts WHERE booking=?',[booking.id])
      if (checkout?.completed_at) throw new CampError('รายการนี้ Check-out แล้ว แก้ไขไม่ได้',409)
      if (decision === 'approve') {
        if (addon.source !== 'customer' || addon.status !== 'pending' || !addon.submitted_at) throw new CampError('รายการนี้ไม่ได้รอตรวจสลิป',409)
        await connection.execute("UPDATE booking_addons SET status='confirmed',closed_at=UTC_TIMESTAMP() WHERE id=?",[addon.id])
        return
      }
      if (decision === 'reject' && (addon.source !== 'customer' || addon.status !== 'pending' || !addon.submitted_at)) throw new CampError('รายการนี้ไม่ได้รอตรวจสลิป',409)
      if (decision === 'undo') {
        if (addon.source !== 'admin' || addon.status !== 'confirmed') throw new CampError('ยกเลิกได้เฉพาะรายการที่แอดมินเพิ่มเอง',409)
        const [[checkin]] = await connection.execute('SELECT booking FROM booking_checkins WHERE booking=?',[booking.id])
        if (checkin) throw new CampError('Check-in แล้ว ยกเลิกรายการเพิ่มนี้ไม่ได้',409)
      }
      if (booking.reschedule_count !== addon.revision) throw new CampError('การจองถูกเลื่อนแล้ว ยกเลิกรายการเพิ่มนี้ไม่ได้ กรุณาปรับยอดตอน Check-out',409)
      const returning = decision === 'undo' ? readReturned(returned,addonItems(addon)) : null
      if (returning) {
        if (booking.status === 'cancelled') throw new CampError('รายการนี้ยกเลิกแล้ว',409)
        await returnSome(connection,booking,addon,returning)
        return
      }
      if (booking.status !== 'cancelled') {
        const removed = await takenOff(connection,booking,addon)
        await lockStaySettings(connection,false)
        await lockAddonStock(connection,addonItems(addon).map(item => item.code))
        await rollbackAddon(connection,booking,removed)
      }
      // A rejected slip and anything already paid stay on record; the admin's own undone addition collected nothing.
      if (decision === 'undo' && addon.pay === 'checkout') await connection.execute('DELETE FROM booking_addons WHERE id=?',[addon.id])
      else await connection.execute("UPDATE booking_addons SET status='cancelled',closed_at=UTC_TIMESTAMP(),note=? WHERE id=?",
        [decision === 'reject' ? 'แอดมินปฏิเสธสลิป' : 'แอดมินยกเลิก',addon.id])
    })
  } catch (error) { deadlock(error) }
}

// Every addition of a booking for the admin's pages, newest first.
export async function bookingAddons(bookingId, connection = database()) {
  const [rows] = await connection.execute(
    `SELECT id,source,pay,status,items,amount,discount_change,revision,mime,(slip IS NOT NULL) AS has_slip,
       created_at,submitted_at,closed_at,note,expires_at > UTC_TIMESTAMP() AS live
     FROM booking_addons WHERE booking=? ORDER BY id DESC`,[bookingId])
  return rows.map(row => ({ ...row, items:addonItems(row) }))
}
