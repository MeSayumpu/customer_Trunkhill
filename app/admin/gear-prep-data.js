import { database } from '../../lib/db'
import { purgeUnpaidBookings } from '../../lib/booking-cleanup'
import { releaseExpiredAddons } from '../../lib/addon-store'
import { effectiveStatus } from '../../lib/payment-rules'
import { isCalendarDate } from '../../lib/booking-dates'
import { itemOrder } from '../../lib/rentals'
import { lodgingLine } from './booking-items'
import { bookingChanges } from '../../lib/booking-changes'
import { wholeCampCode } from '../../lib/whole-camp'

// The day the report is for: today unless the admin picked another (tomorrow, to get ready the evening before).
export function gearPrepFilters(query, current) {
  return { day:isCalendarDate(query.day) ? query.day : current }
}

const zoneLabel = zone => zone === 'BOX' ? 'Trunkbox' : 'โซน ' + zone

// The report as a grid, like the dashboard's booking calendar: one row per zone (opening to one row per lock or room
// with equipment), one column per piece of equipment. Equipment with no lock of its own (added at check-in, or booked
// without one) goes on a row for the booking's locks; equipment-only bookings get their own group at the end.
function gearGrid(bookings, places) {
  // The whole-camp item is not a place of its own: its bookings get a group at the end, like equipment-only ones.
  const real = places.filter(row => row.code !== wholeCampCode)
  const place = new Map(real.map(row => [row.code,row]))
  const zones = new Map([...new Set(real.map(row => row.zone))].map(zone => [zone,{ zone,label:zoneLabel(zone),rows:[],counts:{} }]))
  const whole = { zone:'@whole',label:'เหมาลาน',rows:[],counts:{} }
  const other = { zone:'@other',label:'เช่าอุปกรณ์อย่างเดียว',rows:[],counts:{} }
  for (const booking of bookings) {
    for (const group of booking.groups) {
      const home = place.get(group.hostCode) ?? place.get(booking.lodgingCodes.find(code => place.has(code)))
      const zone = home ? zones.get(home.zone) : booking.lodgingCodes.includes(wholeCampCode) ? whole : other
      const counts = {}
      for (const item of group.items) {
        counts[item.code] = (counts[item.code] ?? 0) + item.quantity
        zone.counts[item.code] = (zone.counts[item.code] ?? 0) + item.quantity
      }
      zone.rows.push({
        key:booking.id + '|' + group.hostCode,
        label:group.host || booking.lodging.join(', ') || '—',
        unplaced:!group.host && booking.lodging.length > 0,
        guest:booking.guest, booking:booking.id, change:booking.change,
        status:booking.checked_out ? 'done' : booking.checked_in_at ? 'in' : 'waiting',
        counts,
      })
    }
  }
  for (const zone of zones.values()) zone.rows.sort((a,b) => a.label.localeCompare(b.label,'th',{ numeric:true }))
  return [...zones.values(),...[whole,other].filter(group => group.rows.length)]
}

// What the shop hands out on a day: the rental equipment of the confirmed bookings that arrive that day.
// Rentals are every booking line that is not the lodging itself (the same split as the check-in list), so equipment the
// customer or admin added later counts too: additions go onto the booking's own lines (lib/addon-store.js, check-in).
export async function gearPrepData({day}) {
  await purgeUnpaidBookings()
  // Additions whose payment time ran out give their equipment back first.
  await releaseExpiredAddons()
  const db = database()
  const [[bookings],[[arrivals]],[[waiting]]] = await Promise.all([
    db.execute(`SELECT b.id,br.reference,b.guest,b.phone,b.arrival,b.departure,b.adults+b.children+b.seniors AS guests,
      ci.checked_in_at,(c.completed_at IS NOT NULL) AS checked_out,(SELECT w.pay FROM booking_walkins w WHERE w.booking=b.id) AS walkin
      FROM bookings b LEFT JOIN booking_references br ON br.booking=b.id LEFT JOIN booking_checkins ci ON ci.booking=b.id
      LEFT JOIN booking_checkouts c ON c.booking=b.id
      WHERE b.status='confirmed' AND b.arrival=?
        AND EXISTS (SELECT 1 FROM booking_lines l JOIN inventory i ON i.code=l.code WHERE l.booking=b.id AND NOT ${lodgingLine})
      ORDER BY ci.checked_in_at IS NOT NULL,b.created_at,b.id`,[day]),
    db.execute("SELECT COUNT(*) AS n FROM bookings WHERE status='confirmed' AND arrival=?",[day]),
    // Not confirmed yet but still alive (a slip waiting to be checked, or the customer still paying): not counted above.
    db.execute(`SELECT COUNT(*) AS n FROM bookings b LEFT JOIN booking_payments p ON p.booking=b.id
      WHERE b.status='pending' AND b.arrival=? AND (${effectiveStatus})='pending'
        AND EXISTS (SELECT 1 FROM booking_lines l JOIN inventory i ON i.code=l.code WHERE l.booking=b.id AND NOT ${lodgingLine})`,[day]),
  ])
  const ids = bookings.map(row => row.id)
  const marks = ids.map(() => '?').join(',')
  const [[lines],[rentals]] = ids.length ? await Promise.all([
    db.execute(`SELECT l.booking,l.code,l.name,l.quantity,i.kind,i.is_tent,${lodgingLine} AS lodging
      FROM booking_lines l JOIN inventory i ON i.code=l.code WHERE l.booking IN (${marks}) ORDER BY ${itemOrder}`,ids),
    // Which lock or room each piece goes to, as booked; pieces added at check-in have no lock here.
    db.execute(`SELECT booking,host,code,quantity FROM booking_rentals WHERE booking IN (${marks}) AND quantity>0 ORDER BY host,code`,ids),
  ]) : [[[]],[[]]]
  const codes = [...new Set(lines.filter(line => !line.lodging).map(line => line.code))]
  // Stock, and the pieces still out with guests who came earlier and stay that night: they are not on the shelf.
  const [[stock],[out]] = codes.length ? await Promise.all([
    db.execute(`SELECT code,stock FROM inventory WHERE code IN (${codes.map(() => '?').join(',')})`,codes),
    db.execute(`SELECT a.code,SUM(a.quantity) AS quantity FROM allocations a JOIN bookings b ON b.id=a.booking
      WHERE a.night=? AND b.arrival<? AND b.status='confirmed' AND a.code IN (${codes.map(() => '?').join(',')}) GROUP BY a.code`,[day,day,...codes]),
  ]) : [[[]],[[]]]

  const byBooking = new Map(bookings.map(row => [row.id,{ ...row,checked_out:Boolean(row.checked_out),lodging:[],groups:[] }]))
  const totals = new Map()
  for (const line of lines) {
    const booking = byBooking.get(line.booking)
    if (line.lodging) { booking.lodging.push(line.name); continue }
    const total = totals.get(line.code) ?? { code:line.code,name:line.name,tent:Boolean(line.is_tent),quantity:0,bookings:0,stock:0,out:0 }
    total.quantity += Number(line.quantity); total.bookings += 1
    totals.set(line.code,total)
  }
  for (const row of stock) totals.get(row.code).stock = Number(row.stock)
  for (const row of out) totals.get(row.code).out = Number(row.quantity)
  // Each booking's equipment by the lock or room it goes to; what has no lock (added at check-in) comes last.
  for (const booking of byBooking.values()) {
    const own = lines.filter(line => line.booking === booking.id)
    const names = new Map(own.map(line => [line.code,line.name]))
    const left = new Map(own.filter(line => !line.lodging).map(line => [line.code,Number(line.quantity)]))
    const groups = new Map()
    for (const rental of rentals.filter(row => row.booking === booking.id)) {
      const quantity = Math.min(Number(rental.quantity),left.get(rental.code) ?? 0)
      if (!quantity) continue
      left.set(rental.code,left.get(rental.code) - quantity)
      const group = groups.get(rental.host) ?? { hostCode:rental.host,host:names.get(rental.host) ?? rental.host,items:[] }
      group.items.push({ code:rental.code,name:names.get(rental.code),quantity })
      groups.set(rental.host,group)
    }
    const rest = own.filter(line => !line.lodging && left.get(line.code) > 0).map(line => ({ code:line.code,name:line.name,quantity:left.get(line.code) }))
    booking.groups = [...groups.values(),...(rest.length ? [{ hostCode:'',host:'',items:rest }] : [])]
    booking.lodgingCodes = own.filter(line => line.lodging).map(line => line.code)
    booking.pieces = own.filter(line => !line.lodging).reduce((n,line) => n + Number(line.quantity),0)
  }
  const items = [...totals.values()]
  // Dates or locks the customer changed themselves, so the gear goes to the lock they have now.
  const changes = await bookingChanges(ids)
  for (const booking of byBooking.values()) booking.change = changes.get(booking.id) ?? null
  const [places] = await db.query("SELECT code,name,zone FROM inventory WHERE kind IN ('plot','room') ORDER BY zone,code")
  return {
    day, bookings:[...byBooking.values()], items, grid:gearGrid([...byBooking.values()],places),
    arrivals:Number(arrivals.n), waiting:Number(waiting.n),
    pieces:items.reduce((n,item) => n + item.quantity,0),
    tents:items.filter(item => item.tent).reduce((n,item) => n + item.quantity,0),
    ready:bookings.filter(row => row.checked_in_at || row.checked_out).length,
  }
}
