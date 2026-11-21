import { transaction } from './db'
import { shiftDate } from './booking-dates'

// Changes a booking has used out of its quota (settings.reschedule_limit): each reschedule, and each time the customer
// added equipment. An addition that was cancelled or rejected gives its change back (one whose time ran out is deleted);
// equipment the admin added does not count. reschedule_count itself stays the reschedule revision.
export const customerChanges = "SELECT COUNT(*) AS n FROM booking_addons WHERE booking=? AND source='customer' AND status<>'cancelled'"
export const changesUsedSql = alias => `(${alias}.reschedule_count + (SELECT COUNT(*) FROM booking_addons cx WHERE cx.booking=${alias}.id AND cx.source='customer' AND cx.status<>'cancelled'))`
export async function changesUsed(connection, booking) {
  const [[row]] = await connection.execute(customerChanges,[booking.id]).catch(missingTable([[{ n:0 }]]))
  return Number(booking.reschedule_count || 0) + Number(row.n)
}

export function stayNightList(arrival, departure) {
  const nights = []
  for (let night = arrival; night < departure; night = shiftDate(night,1)) nights.push(night)
  return nights
}

export const addonItems = row => {
  try { return JSON.parse(row.items) } catch { return [] }
}

// Puts the added items onto the booking as if they had been booked with it: lines, the lock they are rented with,
// stock for every night of the stay, and the new total and tent discount.
export async function applyAddon(connection, booking, quote) {
  const nights = stayNightList(booking.arrival,booking.departure)
  for (const item of quote.items) {
    await connection.execute(
      `INSERT INTO booking_lines (booking,code,name,quantity,amount) VALUES (?,?,?,?,?)
       ON DUPLICATE KEY UPDATE quantity=quantity+VALUES(quantity),amount=amount+VALUES(amount)`,
      [booking.id,item.code,item.name,item.quantity,item.amount])
    await connection.execute(
      'INSERT INTO booking_rentals (booking,host,code,quantity) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE quantity=quantity+VALUES(quantity)',
      [booking.id,item.host,item.code,item.quantity])
    await connection.query(
      'INSERT INTO allocations (code,night,booking,quantity) VALUES ? ON DUPLICATE KEY UPDATE quantity=quantity+VALUES(quantity)',
      [nights.map(night => [item.code,night,booking.id,item.quantity])])
  }
  await connection.execute('UPDATE bookings SET total=total+?,tent_discount=tent_discount+? WHERE id=?',
    [quote.amount,quote.discountChange,booking.id])
}

// Takes an addition back off the booking exactly as applyAddon put it on (the booking must still be on the same dates,
// see addon.revision), and returns its stock.
export async function rollbackAddon(connection, booking, addon) {
  const nights = stayNightList(booking.arrival,booking.departure)
  for (const item of addonItems(addon)) {
    await connection.query('UPDATE allocations SET quantity=GREATEST(0,CAST(quantity AS SIGNED)-?) WHERE booking=? AND code=? AND night IN (?)',
      [item.quantity,booking.id,item.code,nights])
    await connection.execute('UPDATE booking_rentals SET quantity=GREATEST(0,CAST(quantity AS SIGNED)-?) WHERE booking=? AND host=? AND code=?',
      [item.quantity,booking.id,item.host,item.code])
    await connection.execute(
      'UPDATE booking_lines SET quantity=GREATEST(0,CAST(quantity AS SIGNED)-?),amount=GREATEST(0,CAST(amount AS SIGNED)-?) WHERE booking=? AND code=?',
      [item.quantity,item.amount,booking.id,item.code])
  }
  await connection.execute('DELETE FROM allocations WHERE booking=? AND quantity=0',[booking.id])
  await connection.execute('DELETE FROM booking_rentals WHERE booking=? AND quantity=0',[booking.id])
  await connection.execute('DELETE FROM booking_lines WHERE booking=? AND quantity=0',[booking.id])
  await connection.execute(
    'UPDATE bookings SET total=GREATEST(0,CAST(total AS SIGNED)-?),tent_discount=GREATEST(0,CAST(tent_discount AS SIGNED)-?) WHERE id=?',
    [addon.amount,addon.discount_change,booking.id])
}

// Locks the booking's row and the stock rows of what an addition touches, in the order every booking change locks them.
export async function lockAddonStock(connection, codes) {
  for (const code of [...new Set(codes)].sort()) await connection.execute('SELECT code FROM inventory WHERE code=? FOR UPDATE',[code])
}

// Customer additions whose payment window ran out with no slip are taken back off their booking, so the equipment they
// held is free again. There is no scheduler on the host: this runs before stock is read or booked (catalog, a new
// booking, the admin's lists), like the clean-up of unpaid bookings.
export async function releaseExpiredAddons() {
  try {
    await transaction(async connection => {
      const [expired] = await connection.query(
        `SELECT id,booking FROM booking_addons WHERE status='pending' AND submitted_at IS NULL AND expires_at <= UTC_TIMESTAMP()
         ORDER BY booking,id LIMIT 50`)
      for (const { id, booking:bookingId } of expired) {
        const [[booking]] = await connection.execute('SELECT id,arrival,departure FROM bookings WHERE id=? FOR UPDATE',[bookingId])
        const [[addon]] = await connection.execute(
          `SELECT * FROM booking_addons WHERE id=? AND status='pending' AND submitted_at IS NULL AND expires_at <= UTC_TIMESTAMP() FOR UPDATE`,[id])
        if (!addon) continue
        if (booking) {
          await lockAddonStock(connection,addonItems(addon).map(item => item.code))
          await rollbackAddon(connection,booking,addon)
        }
        // No slip, no money: nothing to keep, like an unpaid booking (lib/booking-cleanup.js).
        await connection.execute('DELETE FROM booking_addons WHERE id=?',[id])
      }
    })
  } catch (error) {
    // Must never block a booking or a page; the next run picks the rows up again.
    console.error('releaseExpiredAddons failed',error?.code || error?.message)
  }
}

// Why equipment cannot be added to this booking now ('' when it can). date is today (Thai time). Customers add until
// their arrival day and never while an earlier addition is still open; the admin may add until check-in.
// Both need a live booking whose own slip is in.
export async function addonBlock(connection, booking, by, date) {
  if (booking.status === 'cancelled') return 'รายการนี้ยกเลิกแล้ว'
  if (booking.status === 'pending') {
    const [[payment]] = await connection.execute('SELECT submitted_at FROM booking_payments WHERE booking=?',[booking.id])
    if (payment && !payment.submitted_at) return 'กรุณาส่งสลิปการจองก่อนเพิ่มอุปกรณ์'
  }
  const [[checkout]] = await connection.execute('SELECT completed_at FROM booking_checkouts WHERE booking=?',[booking.id])
  if (checkout?.completed_at) return 'รายการนี้ Check-out แล้ว'
  const [[checkin]] = await connection.execute('SELECT checked_in_at FROM booking_checkins WHERE booking=?',[booking.id])
  if (checkin) return by === 'admin' ? 'Check-in แล้ว ใช้ช่อง “เพิ่มอุปกรณ์ให้เช่า” ในฟอร์ม Check-in แทน' : 'Check-in แล้ว กรุณาติดต่อแคมป์เพื่อเพิ่มอุปกรณ์'
  if (booking.departure <= date || booking.arrival < date) return by === 'admin'
    ? 'เลยวันเข้าพักแล้ว ใช้ช่อง “เพิ่มอุปกรณ์ให้เช่า” ในฟอร์ม Check-in แทน'
    : 'เลยวันเข้าพักแล้ว กรุณาติดต่อแคมป์'
  if (by !== 'admin') {
    const [[policy]] = await connection.query('SELECT reschedule_limit FROM settings WHERE id=1')
    const limit = policy?.reschedule_limit ?? 3
    if (limit === 0) return 'แคมป์ปิดรับการเปลี่ยนแปลงการจอง กรุณาติดต่อแอดมิน'
    if (await changesUsed(connection,booking) >= limit) return `ใช้สิทธิ์เปลี่ยนแปลงครบตามโควต้า ${limit} ครั้งแล้ว`
  }
  const [[open]] = await connection.execute("SELECT id,source FROM booking_addons WHERE booking=? AND status='pending' LIMIT 1",[booking.id])
    .catch(missingTable([[null]]))
  if (open) return by === 'admin'
    ? 'มีรายการเพิ่มอุปกรณ์ของลูกค้ารอชำระเงินหรือรอตรวจสลิป กรุณาอนุมัติหรือปฏิเสธก่อน'
    : 'มีรายการเพิ่มอุปกรณ์ที่รอชำระเงินหรือรอตรวจสลิปอยู่'
  return ''
}

// An open addition (waiting for its slip or for the admin) holds the booking's dates and locks where they are.
export async function addonPending(connection, bookingId) {
  const [[open]] = await connection.execute("SELECT id FROM booking_addons WHERE booking=? AND status='pending' LIMIT 1",[bookingId])
    .catch(missingTable([[null]]))
  return Boolean(open)
}

// Until the database upgrade has made booking_addons, pages that only read additions carry on as if there were none.
const missingTable = fallback => error => { if (error?.code === 'ER_NO_SUCH_TABLE') return fallback; throw error }
export const addonPendingReason = 'มีรายการเพิ่มอุปกรณ์รอชำระเงินหรือรอตรวจสลิป กรุณารอแคมป์ยืนยันก่อนเลื่อนการจอง'

// Additions shown on the customer's booking page, newest first, with the payment details while one waits for its slip.
export async function customerAddons(connection, bookingId) {
  const [rows] = await connection.execute(
    `SELECT id,source,pay,status,items,amount,discount_change,created_at,submitted_at,closed_at,IF(status='cancelled',note,'') AS note,
       GREATEST(0,TIMESTAMPDIFF(SECOND,UTC_TIMESTAMP(),expires_at)) AS remaining
     FROM booking_addons WHERE booking=? AND (status<>'cancelled' OR submitted_at IS NOT NULL) ORDER BY id DESC`,[bookingId]).catch(missingTable([[]]))
  const addons = rows.map(({ items, ...row }) => ({ ...row, items:addonItems({ items }), remaining:Number(row.remaining ?? 0) }))
  const waiting = addons.some(row => row.status === 'pending' && !row.submitted_at)
  const [[payment]] = waiting ? await connection.query('SELECT recipient,bank_name,bank_account FROM payment_config WHERE id=1') : [[null]]
  return { addons, addon_payment:payment || null }
}

// SQL: baht of equipment the admin added before check-in to be collected at check-out, for the booking id in `id`.
// Check-out adds it to what was added at check-in (booking_checkins.added_amount): both are on the booking total but unpaid.
export const addonCheckoutAmount = id =>
  `COALESCE((SELECT SUM(addon.amount) FROM booking_addons addon WHERE addon.booking=${id} AND addon.status='confirmed' AND addon.pay='checkout'),0)`
