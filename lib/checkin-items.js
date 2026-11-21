// Equipment added at check-in (app/admin/checkin-actions.js saveCheckin) taken off again before check-out, for example
// when the admin typed 3 tents instead of 1: exactly what adding it put on the booking comes off — the stock it held, its
// booking line, the booking total and the amount waiting to be collected at check-out. Returns an error message, or null.

const day = 86400000
const shift = (date, days) => new Date(Date.parse(date) + days * day).toISOString().slice(0,10)

export async function removeCheckinItem(connection, bookingId, itemId) {
  const [[booking]] = await connection.execute('SELECT id,status,arrival,departure FROM bookings WHERE id=? FOR UPDATE',[bookingId])
  if (!booking || booking.status !== 'confirmed') return 'รายการจองนี้แก้ไขไม่ได้'
  const [[checkout]] = await connection.execute('SELECT completed_at FROM booking_checkouts WHERE booking=?',[bookingId])
  if (checkout?.completed_at) return 'รายการนี้ Check-out แล้ว แก้ไขไม่ได้'
  const [[item]] = await connection.execute('SELECT * FROM booking_checkin_items WHERE id=? AND booking=? FOR UPDATE',[itemId,bookingId])
  if (!item) return 'ไม่พบรายการอุปกรณ์นี้ อาจถูกลบไปแล้ว'
  await connection.execute('SELECT code FROM inventory WHERE code=? FOR UPDATE',[item.code])
  // It was held for the nights from the day it was added to the last night: the last `nights` nights of the stay.
  const nights = Array.from({ length:item.nights },(_, index) => shift(booking.departure,index - item.nights))
  for (const night of nights) {
    await connection.execute('UPDATE allocations SET quantity=IF(quantity>?,quantity-?,0) WHERE booking=? AND code=? AND night=?',
      [item.quantity,item.quantity,bookingId,item.code,night])
  }
  await connection.execute('DELETE FROM allocations WHERE booking=? AND code=? AND quantity=0',[bookingId,item.code])
  await connection.execute('UPDATE booking_lines SET quantity=IF(quantity>?,quantity-?,0),amount=IF(amount>?,amount-?,0) WHERE booking=? AND code=?',
    [item.quantity,item.quantity,item.amount,item.amount,bookingId,item.code])
  await connection.execute('DELETE FROM booking_lines WHERE booking=? AND code=? AND quantity=0',[bookingId,item.code])
  await connection.execute('UPDATE bookings SET total=IF(total>?,total-?,0) WHERE id=?',[item.amount,item.amount,bookingId])
  await connection.execute('UPDATE booking_checkins SET added_amount=IF(added_amount>?,added_amount-?,0) WHERE booking=?',[item.amount,item.amount,bookingId])
  // A check-out bill already open was worked out with the old amount: it has to be opened again.
  await connection.execute('UPDATE booking_checkouts SET version=version+1 WHERE booking=?',[bookingId])
  await connection.execute('DELETE FROM booking_checkin_items WHERE id=?',[itemId])
  return null
}

// Nights given back when a guest checks out before the departure day: tonight and every night after it.
export async function releaseNightsFrom(connection, bookingId, fromNight) {
  const [result] = await connection.execute('DELETE FROM allocations WHERE booking=? AND night>=?',[bookingId,fromNight])
  return result.affectedRows
}
