import { changesUsedSql } from '../../lib/addon-store'
import {addMonths} from '../../lib/booking-window'
import { purgeUnpaidBookings } from '../../lib/booking-cleanup'
import { database } from '../../lib/db'
import { thaiPhone } from '../../lib/phone'
import { effectiveStatus } from '../../lib/payment-rules'
import { isCalendarDate } from '../../lib/booking-dates'
import { lodgingLine } from './booking-items'
import { itemOrder } from '../../lib/rentals'

export const bookingSorts = { newest:'ล่าสุด', oldest:'เก่าสุด', arrival:'วันเช็กอินใกล้สุด', total:'ยอดรวมมากที่สุด', changed:'ลูกค้าเปลี่ยนล่าสุด' }
const orders = { newest:'b.created_at DESC,b.id DESC', oldest:'b.created_at ASC,b.id ASC', arrival:'b.arrival ASC,b.id ASC', total:'b.total DESC,b.id DESC',
  changed:'(SELECT MAX(h.created_at) FROM booking_reschedule_history h WHERE h.booking=b.id) DESC,b.id DESC' }
// The list opens on the slips waiting to be checked. "ทุกสถานะ" is status=all (an empty value is dropped from links by
// adminUrl). A link that already narrows the list another way (a booking, a search, dates) shows every status, so the
// booking it points at is not hidden by that default.
// walkin: bookings the admin made at the desk (lib/walk-in.js), whatever their status.
// changed: bookings the customer moved to other dates or locks themselves (lib/booking-changes.js), newest change first.
const statusKeys=['pending','review','confirmed','cancelled','walkin','changed','all']
const narrowing=['q','view','from','to','madeFrom','madeTo','kind']
const bangkokToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Bangkok'}).format(new Date())
// The search form sends the check-in dates every time, often empty or still the default range: only dates the admin
// changed open the extra filters (booking-controls.jsx).
export function datesPicked({from,to}) {
  const today=bangkokToday()
  return !!(from||to) && !(from===today && to===addMonths(today,3))
}
export function bookingFilters(query) {
  const status=statusKeys.includes(query.status) ? query.status : narrowing.some(key=>query[key]!==undefined) ? 'all' : 'review'
  const pending=['pending','review'].includes(status)
  const today=bangkokToday()
  // Walk-ins are mostly today or already past, and changes are wanted whatever the dates, so these open with no
  // check-in range (one can still be picked).
  const defaults=query.from===undefined&&query.to===undefined&&!pending&&status!=='walkin'&&status!=='changed'
  const from=pending?'':isCalendarDate(query.from)?query.from:defaults?today:'', to=pending?'':isCalendarDate(query.to)?query.to:defaults?addMonths(today,3):''
  return {
    q:typeof query.q === 'string' ? query.q.trim().slice(0,120) : '',
    status,
    from, to,
    // Day the booking was made (= when the customer was shown the QR to transfer), in Thai time.
    madeFrom:isCalendarDate(query.madeFrom)?query.madeFrom:'', madeTo:isCalendarDate(query.madeTo)?query.madeTo:'',
    kind:['lodging','rental'].includes(query.kind) ? query.kind : '',
    sort:Object.hasOwn(orders,query.sort) ? query.sort : status==='changed' ? 'changed' : 'newest',
    size:[10,20,50,100].includes(Number(query.size)) ? Number(query.size) : 20,
  }
}
const payments='LEFT JOIN booking_payments p ON p.booking=b.id'
// A customer's added equipment whose slip waits for the admin.
const addonReview="EXISTS (SELECT 1 FROM booking_addons x WHERE x.booking=b.id AND x.status='pending' AND x.submitted_at IS NOT NULL)"
// Which bookings the filters keep, written so that years of bookings are not read to answer it:
// - a search looks each field up through its own index and joins the matches in (an OR across columns of two tables
//   makes the database read every booking ever made);
// - a status is narrowed by the stored status first, which is indexed; only waiting and timed-out bookings need their
//   payment row to be told apart (see effectiveStatus).
function scope(filters,withPayment=false) {
  const clauses=[],values=[],found=[]
  const {q,from,to,kind,madeFrom,madeTo}=filters,status=filters.status==='all'?'':filters.status
  let search=''
  if(q) {
    const escaped=q.replace(/[!%_]/g,'!$&')+'%'
    const phone=thaiPhone(q)
    search=` JOIN (SELECT id FROM bookings WHERE guest LIKE ? ESCAPE '!' UNION SELECT id FROM bookings WHERE id LIKE ? ESCAPE '!'
      UNION SELECT id FROM bookings WHERE phone LIKE ? ESCAPE '!' UNION SELECT booking FROM booking_references WHERE reference LIKE ? ESCAPE '!') found ON found.id=b.id`
    found.push(escaped,escaped,/^\+?\d+$/.test(phone) ? phone+'%' : escaped,escaped)
  }
  if(status==='confirmed') clauses.push("b.status='confirmed'")
  else if(status==='walkin') clauses.push('EXISTS (SELECT 1 FROM booking_walkins w WHERE w.booking=b.id)')
  else if(status==='changed') clauses.push('EXISTS (SELECT 1 FROM booking_reschedule_history h WHERE h.booking=b.id)')
  else if(status==='cancelled') {clauses.push(`b.status IN ('cancelled','pending') AND (${effectiveStatus})='cancelled'`);withPayment=true}
  // Slips to check: a booking's own slip, or the slip of equipment added to it later (lib/booking-addons.js).
  else if(status==='review') {clauses.push(`((b.status='pending' AND (${effectiveStatus})='pending' AND p.submitted_at IS NOT NULL) OR ${addonReview})`);withPayment=true}
  else if(status) {clauses.push(`b.status='pending' AND (${effectiveStatus})='pending'`);withPayment=true}
  if(from) {clauses.push('b.arrival>=?');values.push(from)}
  if(to) {clauses.push('b.arrival<=?');values.push(to)}
  // The day the slip was sent (the transfer), in Thai days; bookings with no slip yet are left out.
  // submitted_at is stored in UTC; Thai days start 7 hours earlier.
  if(madeFrom) {clauses.push('p.submitted_at>=DATE_SUB(?,INTERVAL 7 HOUR)');values.push(madeFrom+' 00:00:00');withPayment=true}
  if(madeTo) {clauses.push('p.submitted_at<DATE_ADD(DATE_SUB(?,INTERVAL 7 HOUR),INTERVAL 1 DAY)');values.push(madeTo+' 00:00:00');withPayment=true}
  if(kind) clauses.push(`EXISTS (SELECT 1 FROM booking_lines l JOIN inventory i ON i.code=l.code WHERE l.booking=b.id AND ${kind==='rental'?'NOT ':''}${lodgingLine})`)
  const sql=(extra=[])=>{const all=[...clauses,...extra];return 'FROM bookings b'+search+(withPayment?' '+payments:'')+(all.length?' WHERE '+all.join(' AND '):'')}
  return {sql,values:[...found,...values]}
}
export async function bookingStats(filters) {
  // Unpaid bookings past their payment window are deleted before the list is counted or shown.
  await purgeUnpaidBookings()
  const kept=scope(filters),waiting=scope(filters,true)
  const [[[row]],[[review]]]=await Promise.all([
    database().execute(`SELECT COUNT(*) AS total,COALESCE(SUM(b.status='confirmed'),0) AS confirmed,
      COALESCE(SUM(CASE WHEN b.status='confirmed' THEN b.total ELSE 0 END),0) AS revenue ${kept.sql()}`,kept.values),
    // Slips waiting to be checked: a pending booking's own slip, or the slip of equipment added to any booking.
    database().execute(`SELECT COUNT(*) AS review ${waiting.sql([`((b.status='pending' AND (${effectiveStatus})='pending' AND p.submitted_at IS NOT NULL) OR ${addonReview})`])}`,waiting.values),
  ])
  return {...row,review:review.review}
}
export async function bookingRows(filters,offset=0,limit=filters.size) {
  const kept=scope(filters)
  // The page is picked from the bookings alone; payment, reference and item counts are read for its rows only,
  // not for every row skipped on the way to a later page.
  const [rows]=await database().execute(`SELECT b.id,br.reference,b.guest,b.phone,b.arrival,b.departure,b.pets,b.pet_kinds,b.total,
    (SELECT w.pay FROM booking_walkins w WHERE w.booking=b.id) AS walkin_pay,(SELECT w.who FROM booking_walkins w WHERE w.booking=b.id) AS walkin_who,b.tent_discount,b.reschedule_count,${changesUsedSql('b')} AS changes_used,b.created_at,b.admin_note,
    ${effectiveStatus} AS status,p.submitted_at,p.mime AS slip_mime,(p.booking IS NOT NULL) AS payment_required,(p.slip IS NOT NULL) AS has_slip,
    GREATEST(0,TIMESTAMPDIFF(SECOND,UTC_TIMESTAMP(),p.expires_at)) AS pay_seconds,
    EXISTS (SELECT 1 FROM booking_checkouts c WHERE c.booking=b.id AND c.completed_at IS NOT NULL) AS checked_out,
    (SELECT COUNT(*) FROM booking_lines l WHERE l.booking=b.id) AS item_count,
    (SELECT COUNT(*) FROM booking_addons x WHERE x.booking=b.id AND x.status='pending' AND x.submitted_at IS NOT NULL) AS addon_review,
    (SELECT COUNT(*) FROM booking_addons x WHERE x.booking=b.id AND x.status<>'cancelled') AS addon_count,
    (SELECT COUNT(*) FROM booking_lines l JOIN inventory i ON i.code=l.code WHERE l.booking=b.id AND ${lodgingLine}) AS lodging_count
    FROM (SELECT b.id ${kept.sql()} ORDER BY ${orders[filters.sort]} LIMIT ? OFFSET ?) page
    JOIN bookings b ON b.id=page.id ${payments} LEFT JOIN booking_references br ON br.booking=b.id
    ORDER BY ${orders[filters.sort]}`,[...kept.values,limit,offset])
  return rows
}
export async function bookingExpansion(ids) {
  const result=new Map(ids.map(id=>[id,{items:[],history:[]}]))
  if(!ids.length) return result
  const placeholders=ids.map(()=>'?').join(',')
  const [[items],[history]]=await Promise.all([
    database().execute(`SELECT l.booking,l.code,l.name,l.quantity,l.amount,${lodgingLine} AS lodging FROM booking_lines l JOIN inventory i ON i.code=l.code WHERE l.booking IN (${placeholders}) ORDER BY ${itemOrder}`,ids),
    database().execute(`SELECT booking,revision,before_state,after_state,created_at FROM booking_reschedule_history WHERE booking IN (${placeholders}) ORDER BY revision DESC`,ids),
  ])
  for(const item of items) result.get(item.booking).items.push(item)
  for(const row of history) result.get(row.booking).history.push(row)
  return result
}
