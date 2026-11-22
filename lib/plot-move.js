// The admin or manager moves a booking from one plot to another from the check-in day until check-out (the plot has a
// problem, or the guests asked for another one). The price stays as booked: the booking line keeps its amount and only
// takes the new plot's code and name. Everything tied to the old plot follows it: the stock held each night, the rental
// equipment set up on it, and the plots named in the booking's added-equipment rows. Each move is kept in
// booking_plot_moves (db/checkin.sql).
//
// The new plot has to be free on the nights still ahead (from today, or the arrival day). Nights already spent are moved
// with the rest, because each night held must belong to one of the booking's lines; the move record says where the
// guests really were before.
import { database } from './db'
import { CampError, codePattern, today, catalog } from './camp'
import { shiftDate } from './booking-dates'
import { liveAllocation } from './payment-rules'
import { wholeCampCode } from './whole-camp'

// First night that moves: today, or the arrival day when the stay has not started yet.
export function moveFrom(booking, date = today()) {
  return booking.arrival > date ? booking.arrival : date
}

// Why this booking cannot change plots now, or '' when it can.
export function plotMoveBlock(booking, lines, date = today()) {
  if (booking.status !== 'confirmed') return 'เปลี่ยนล็อกได้เฉพาะการจองที่ยืนยันแล้ว'
  if (booking.checked_out) return 'Check-out แล้ว เปลี่ยนล็อกไม่ได้'
  if (booking.arrival > date) return 'เปลี่ยนล็อกได้ตั้งแต่วันเช็กอิน'
  if (moveFrom(booking, date) >= booking.departure) return 'ไม่มีคืนที่เหลือให้ย้ายแล้ว'
  if (lines.some(line => line.code === wholeCampCode)) return 'การจองเหมาลานเปลี่ยนล็อกไม่ได้'
  if (!lines.some(line => line.kind === 'plot')) return 'การจองนี้ไม่มีล็อกลาน'
  return ''
}

// What the picker needs: the booking's plots, and every plot with what is free on the nights that move
// (the booking itself left out, so its own plots read as free and are tagged "เดิม" by the picker).
export async function plotMoveOptions(booking, lines) {
  const from = moveFrom(booking)
  const data = await catalog(from, booking.departure, booking.id)
  const own = new Set(lines.map(line => line.code))
  const rows = data.inventory.filter(row => row.kind === 'plot' && row.code !== wholeCampCode).map(row => own.has(row.code)
    ? { ...row, available:0, pets:booking.pets > 0 ? booking.pet_kinds || 'pet' : null, own:true } : row)
  return {
    from, to:shiftDate(booking.departure,-1),
    plots:lines.filter(line => line.kind === 'plot').map(({code,name}) => ({code,name})),
    rows, mapVersion:data.settings.map_version ?? null,
  }
}

export async function movePlot(connection, bookingId, fromCode, toCode, who) {
  if (typeof fromCode !== 'string' || typeof toCode !== 'string' || !codePattern.test(fromCode) || !codePattern.test(toCode)) throw new CampError('ข้อมูลล็อกไม่ถูกต้อง')
  if (fromCode === toCode) throw new CampError('เลือกล็อกใหม่ที่ไม่ใช่ล็อกเดิม')
  const [[booking]] = await connection.execute('SELECT id,status,arrival,departure,pets FROM bookings WHERE id=? FOR UPDATE',[bookingId])
  if (!booking) throw new CampError('ไม่พบรายการจอง',404)
  const [[checkout]] = await connection.execute('SELECT completed_at FROM booking_checkouts WHERE booking=?',[bookingId])
  const [lines] = await connection.execute(
    'SELECT l.*,i.kind FROM booking_lines l JOIN inventory i ON i.code=l.code WHERE l.booking=? ORDER BY l.code',[bookingId])
  const block = plotMoveBlock({ ...booking, checked_out:!!checkout?.completed_at }, lines)
  if (block) throw new CampError(block,409)
  const line = lines.find(row => row.code === fromCode)
  if (!line || line.kind !== 'plot') throw new CampError('ล็อกเดิมไม่อยู่ในการจองนี้ กรุณาเปิดใหม่',409)
  if (lines.some(row => row.code === toCode)) throw new CampError('ล็อกนี้อยู่ในการจองนี้อยู่แล้ว')
  // Stock rows are locked in code order, like every other booking change.
  for (const code of [fromCode,toCode].sort()) await connection.execute('SELECT code FROM inventory WHERE code=? FOR UPDATE',[code])
  const [[target]] = await connection.execute(
    `SELECT i.code,i.name,i.kind,i.stock,i.active,(z.active=0) AS zone_closed FROM inventory i LEFT JOIN zone_details z ON z.zone=i.zone WHERE i.code=?`,[toCode])
  if (!target || target.kind !== 'plot' || target.code === wholeCampCode) throw new CampError('ย้ายได้เฉพาะไปล็อกลาน')
  if (!target.active || target.zone_closed) throw new CampError(`${target.name} ปิดให้จองอยู่ กรุณาเลือกล็อกอื่น`,409)
  const from = moveFrom(booking)
  const [[used]] = await connection.execute(
    `SELECT COALESCE(MAX(nightly),0) AS peak FROM (SELECT SUM(a.quantity) AS nightly FROM allocations a
       WHERE a.code=? AND a.night>=? AND a.night<? AND a.booking<>? AND ${liveAllocation} GROUP BY a.night) n`,
    [toCode,from,booking.departure,bookingId])
  if (Number(target.stock) - Number(used.peak) < line.quantity) throw new CampError(`${target.name} ไม่ว่างในคืนที่เหลือของการจองนี้ กรุณาเลือกล็อกอื่น`,409)

  // New line first, then the nights move onto it, then the old line goes (each night held points at a line).
  const extra = ['room_adults','room_seniors','room_children'].filter(column => column in line)
  await connection.execute(
    `INSERT INTO booking_lines (booking,code,name,quantity,amount${extra.map(column => ',' + column).join('')}) VALUES (?,?,?,?,?${extra.map(() => ',?').join('')})`,
    [bookingId,toCode,target.name,line.quantity,line.amount,...extra.map(column => line[column])])
  await connection.execute('UPDATE allocations SET code=? WHERE booking=? AND code=?',[toCode,bookingId,fromCode])
  await connection.execute('UPDATE booking_rentals SET host=? WHERE booking=? AND host=?',[toCode,bookingId,fromCode])
  await connection.execute('DELETE FROM booking_lines WHERE booking=? AND code=?',[bookingId,fromCode])
  // Added equipment names the plot it is set up on; a later undo or return finds it on the new plot.
  const [addons] = await connection.execute('SELECT id,items FROM booking_addons WHERE booking=? FOR UPDATE',[bookingId])
  for (const addon of addons) {
    let items
    try { items = JSON.parse(addon.items) } catch { continue }
    if (!Array.isArray(items) || !items.some(item => item?.host === fromCode)) continue
    await connection.execute('UPDATE booking_addons SET items=? WHERE id=?',
      [JSON.stringify(items.map(item => item?.host === fromCode ? { ...item, host:toCode } : item)),addon.id])
  }
  // An open check-out bill was worked out with the old plot: it has to be opened again.
  await connection.execute('UPDATE booking_checkouts SET version=version+1 WHERE booking=?',[bookingId])
  await connection.execute(
    'INSERT INTO booking_plot_moves (booking,from_code,from_name,to_code,to_name,from_night,who,moved_at) VALUES (?,?,?,?,?,?,?,UTC_TIMESTAMP())',
    [bookingId,fromCode,line.name,toCode,target.name,from,who])
  return { from:line.name, to:target.name }
}

export async function plotMoves(bookingId, connection = database()) {
  const [rows] = await connection.execute('SELECT from_name,to_name,from_night,who,moved_at FROM booking_plot_moves WHERE booking=? ORDER BY id',[bookingId])
  return rows
}
