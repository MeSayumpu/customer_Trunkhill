import { database } from './db'
import { formatDate } from './date-format'

// Changes customers make themselves on the booking-lookup page (lib/booking-amendments.js): new dates and/or other
// locks, kept as before/after snapshots in booking_reschedule_history. They go through without the admin, so the admin
// pages show them: the booking list, the dashboard, check-in and the gear report.

const state = value => typeof value === 'string' ? JSON.parse(value) : value
const day = value => formatDate(value).slice(0,5)

// What differs between the booking as first made and as it is now: one short line, e.g.
// "เลื่อนวัน 17/11 → 20/11 · ย้ายล็อก A03 → A05". Several changes add up to where the booking ended.
export function changeText(before, after) {
  const parts = []
  if (before.arrival !== after.arrival || before.departure !== after.departure)
    parts.push(`เลื่อนวัน ${day(before.arrival)}–${day(before.departure)} → ${day(after.arrival)}–${day(after.departure)}`)
  const removed = before.items.filter(item => !after.items.some(next => next.code === item.code))
  const added = after.items.filter(item => !before.items.some(previous => previous.code === item.code))
  // Customers move locks one for one, so the same number out and in reads as pairs.
  if (removed.length && removed.length === added.length) parts.push('ย้ายล็อก ' + removed.map((item,index) => item.name + ' → ' + added[index].name).join(', '))
  else {
    if (removed.length) parts.push('นำออก ' + removed.map(item => item.name).join(', '))
    if (added.length) parts.push('เพิ่ม ' + added.map(item => item.name).join(', '))
  }
  return parts.join(' · ') || 'เปลี่ยนแล้วกลับเป็นแบบเดิม'
}

// For each booking that customers changed: how many times, when last, and the line above.
export async function bookingChanges(ids) {
  const result = new Map()
  if (!ids.length) return result
  const [rows] = await database().execute(
    `SELECT booking,revision,before_state,after_state,created_at FROM booking_reschedule_history
     WHERE booking IN (${ids.map(() => '?').join(',')}) ORDER BY booking,revision`,ids)
  for (const row of rows) {
    const change = result.get(row.booking)
    if (!change) result.set(row.booking,{ count:1,first:state(row.before_state),last:state(row.after_state),changedAt:row.created_at })
    else Object.assign(change,{ count:change.count + 1,last:state(row.after_state),changedAt:row.created_at })
  }
  for (const change of result.values()) {
    change.text = changeText(change.first,change.last)
    change.dates = change.first.arrival !== change.last.arrival
    delete change.first; delete change.last
  }
  return result
}

// Bookings customers changed in the last `days` days that are not cancelled (the dashboard notice).
export async function recentChangeCount(days = 7) {
  const [[row]] = await database().execute(
    `SELECT COUNT(DISTINCT h.booking) AS n FROM booking_reschedule_history h JOIN bookings b ON b.id=h.booking
     WHERE h.created_at >= UTC_TIMESTAMP() - INTERVAL ? DAY AND b.status<>'cancelled'`,[days])
  return Number(row.n)
}
