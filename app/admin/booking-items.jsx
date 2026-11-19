import { database } from '../../lib/db'
import { lodgingGuests, money } from '../../lib/pricing'
import { itemOrder } from '../../lib/rentals'

export const lodgingLine = `(i.kind = 'plot' OR (i.kind = 'room' AND NOT EXISTS (
  SELECT 1 FROM booking_rentals attached WHERE attached.booking = l.booking AND attached.code = l.code
)))`

export async function bookingItems(id) {
  const [items] = await database().execute(
    `SELECT l.code,l.name,l.quantity,l.amount,l.room_adults,l.room_seniors,l.room_children,i.detail,i.kind,i.is_tent,${lodgingLine} AS lodging
     FROM booking_lines l JOIN inventory i ON i.code=l.code WHERE l.booking=?
     ORDER BY lodging DESC,${itemOrder}`,[id])
  const [assignments] = await database().execute(
    `SELECT r.code,r.host AS host_code,h.name AS host,r.quantity FROM booking_rentals r
     JOIN booking_lines h ON h.booking=r.booking AND h.code=r.host
     WHERE r.booking=? ORDER BY r.host`,[id])
  // How many of each item were added after the booking was made (still on the booking: open or confirmed additions).
  const [additions] = await database().execute(
    "SELECT items,status FROM booking_addons WHERE booking=? AND status<>'cancelled'",[id])
    .catch(error => { if (error?.code === 'ER_NO_SUCH_TABLE') return [[]]; throw error })
  const addedByItem = new Map()
  for (const row of additions) {
    let list = []
    try { list = JSON.parse(row.items) } catch {}
    for (const item of list) {
      const added = addedByItem.get(item.code) || { quantity:0, pending:false }
      added.quantity += item.quantity
      added.pending ||= row.status === 'pending'
      addedByItem.set(item.code,added)
    }
  }
  const hostsByItem = new Map()
  for (const row of assignments) {
    const hosts = hostsByItem.get(row.code) || []
    hosts.push(row)
    hostsByItem.set(row.code,hosts)
  }
  return items.map(item => {
    const assignments = hostsByItem.get(item.code) || []
    return { ...item, assignments, hosts:assignments.map(row => row.host + ' × ' + row.quantity), added:addedByItem.get(item.code) || null }
  })
}

const guestKinds = [['adults','ผู้ใหญ่'],['seniors','ผู้สูงอายุ'],['children','เด็ก']]
export const guestText = counts => guestKinds.filter(([key]) => counts[key] > 0).map(([key,label]) => label + ' ' + counts[key] + ' คน').join(' · ')

// Who was billed on each lock, the same split the check-out page shows (lodgingGuests): the guest counts as booked
// (kept apart at check-in), and null when guests are not billed per lock (per-plot pricing, whole camp).
export async function bookingLodgingGuests(id, items) {
  const [[[booking]], [[settings]]] = await Promise.all([
    database().execute(`SELECT COALESCE(ci.booked_adults,b.adults) AS adults,COALESCE(ci.booked_seniors,b.seniors) AS seniors,
       COALESCE(ci.booked_children,b.children) AS children FROM bookings b LEFT JOIN booking_checkins ci ON ci.booking=b.id WHERE b.id=?`,[id]),
    database().query('SELECT mode FROM settings WHERE id=1'),
  ])
  return booking ? lodgingGuests(items, booking, settings?.mode) : null
}

// guests: from bookingLodgingGuests, to show the guests of each lock under its name.
export function BookingItemsTable({ items, label, guests }) {
  const free = guests && guestText(guests.free)
  return <table className="admin-items-table" aria-label={label}>
    <thead><tr><th scope="col">รายการ</th><th scope="col">จำนวน / หน่วย</th><th scope="col">ยอดรายการ</th></tr></thead>
    <tbody>{items.map(item => <tr key={item.code}>
      <th scope="row">{item.name}{item.added && <span className="booking-item-added" title="อุปกรณ์ที่เพิ่มหลังจอง">
          {item.added.quantity === item.quantity ? 'เพิ่มภายหลัง' : `เพิ่มภายหลัง +${item.added.quantity}`}{item.added.pending ? ' · รอตรวจสลิป' : ''}</span>}
        {item.hosts.length > 0 && <small>{item.hosts.join(' · ')}</small>}
        {item.room_adults != null && <small>ผู้เข้าพัก: ผู้ใหญ่ {item.room_adults} · ผู้สูงอายุ {item.room_seniors} · เด็ก {item.room_children}</small>}
        {item.kind === 'plot' && guests?.byCode.has(item.code) && <small className="booking-item-guests">{guestText(guests.byCode.get(item.code)) || 'ไม่มีผู้ที่คิดค่าล็อก'}</small>}</th>
      <td>{item.quantity} {item.kind === "plot" ? "ล็อก" : item.kind === "room" ? "ห้อง" : item.is_tent ? "หลัง" : "ชิ้น"}</td><td><strong>{money(item.amount)}</strong></td>
    </tr>)}
    {free && <tr className="booking-item-free"><th scope="row">ไม่คิดค่าล็อก<small>ไม่นับเป็นหน่วยไฟฟรี</small></th><td colSpan={2}>{free}</td></tr>}
    {!items.length && <tr><td colSpan={3}>ไม่มีรายการ</td></tr>}
    </tbody>
  </table>
}

