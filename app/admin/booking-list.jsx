import { SlipDialog } from './slip-dialog'
import { slipArchivedMime } from './booking-backup-data'
import { Fragment } from 'react'
import Link, { ActionForm, AdminSearchForm } from '../pending-ui'
import { database } from '../../lib/db'
import { money, statuses } from '../../lib/pricing'
import { adminUrl } from './navigation'
import { BookingStatusActions } from './booking-status-actions'
import { AdminDialog } from './admin-dialog'
import { bookingItems, bookingLodgingGuests, BookingItemsTable } from './booking-items'
import { RescheduleHistory } from '../booking/reschedule-history'
import { bookingChanges } from '../../lib/booking-changes'
import { ChangeNote } from './booking-change-note'
import { bookingFilters, datesPicked, bookingStats, bookingRows, bookingExpansion, bookingSorts } from './booking-list-data'
import { BookingFilters, BookingPageSize } from './booking-controls'
import { AdminIcon } from './admin-icon'
import { PetCount } from './pet-kind-fields'
import { PetIcons } from '../pet-icon'
import { petKindsText } from '../../lib/pet-kinds'
import { walkInPayments } from '../../lib/walk-in'
import { PayCountdown } from './pay-countdown'
import { saveBookingNote } from './actions'
import { formatDate, formatDateTime } from '../../lib/date-format'
import { bookingAddons } from '../../lib/booking-addons'
import { AddonDecision, AddonLines, addonState, BookingAddonList } from './booking-addon-list'

// Database times are UTC strings; shown in Thai time so the admin can match them with the time on the transfer slip.
const thaiDateTime=value=>value?formatDateTime(value):'—'
// Stay as one line for the phone card: 28/11/2026 – 29/11/2026 · 1 คืน
const shortDate=formatDate
const filterStatuses={...statuses,review:'รอตรวจสลิป',walkin:'Walk-in',changed:'ลูกค้าเปลี่ยนแปลง'}
// Still inside the payment window with no slip: the customer is paying now, not a booking left behind.
const paying=row=>row.status==='pending'&&row.payment_required&&!row.submitted_at
function Status({row}) {
  const status=<span className={'admin-status '+row.status}>{row.status==='pending' && row.payment_required
    ? row.submitted_at?'รอตรวจสลิป':'รอชำระเงิน':statuses[row.status]}</span>
  return paying(row)?<span className="admin-status-stack">{status}<PayCountdown seconds={row.pay_seconds}/></span>:status
}
function StatusActions({row,filters,page}) {
  return <BookingStatusActions booking={row} filters={filters} page={page}/>
}

export async function BookingList({query}) {
  const filters=bookingFilters(query)
  const [stats,[[policy]]]=await Promise.all([bookingStats(filters),database().query('SELECT reschedule_limit FROM settings WHERE id=1')])
  const pages=Math.max(1,Math.ceil(Number(stats.total)/filters.size))
  const page=Math.min(pages,Math.max(1,Number.isSafeInteger(Number(query.page))?Number(query.page):1))
  const rows=await bookingRows(filters,(page-1)*filters.size)
  const current={...filters,page}
  const all=query.expand==='all'
  const expanded=rows.filter(row=>all||row.id===query.expand)
  const detail=rows.find(row=>row.id===query.view)
  const [expansions,changes]=await Promise.all([bookingExpansion([...new Set([...expanded.map(row=>row.id),...(detail?[detail.id]:[])])]),bookingChanges(rows.map(row=>row.id))])
  const [items,[[rejection]],addons,[[checkin]]]=await Promise.all([
    detail?bookingItems(detail.id):[],
    detail?database().execute('SELECT 1 FROM duplicate_slip_events WHERE booking=? LIMIT 1',[detail.id]):[[]],
    detail?bookingAddons(detail.id):[],
    detail?database().execute('SELECT checked_in_at FROM booking_checkins WHERE booking=?',[detail.id]):[[]],
  ])
  const guests=detail&&items.length?await bookingLodgingGuests(detail.id,items):null
  // Additions come newest first: the one whose slip waits for a check, else the newest with a slip.
  const addonReview=addons.find(row=>row.status==='pending'&&row.submitted_at&&row.has_slip)
  const addonSlip=addonReview||addons.find(row=>row.has_slip)
  const pageNumbers=[...new Set([1,...Array.from({length:5},(_,i)=>page+i-2).filter(n=>n>0&&n<=pages),pages])].sort((a,b)=>a-b)
  return <div className="stack booking-list-page">
    <div className="booking-stat-grid" aria-label="สรุปตามตัวกรองที่เลือก ไม่รวมค่าใช้จ่ายเพิ่มตอน Check-out" title="สรุปตามตัวกรองที่เลือก · ยอดยืนยันไม่รวมค่าใช้จ่ายเพิ่มตอน Check-out">
      {[['รายการจองที่พบ',stats.total,'all'],['รอตรวจสลิป',stats.review,'pending'],['ยืนยันแล้ว',stats.confirmed,'confirmed'],['ยอดรวมที่ยืนยันแล้ว',money(stats.revenue),'revenue']].map(([label,value,tone])=>
        <section className={'booking-stat '+tone} key={tone}><div><span>{label}</span><strong>{value}</strong></div><span className="booking-stat-icon"><AdminIcon name={tone}/></span></section>)}
    </div>
    <BookingFilters key={JSON.stringify(filters)} filters={filters} open={datesPicked(filters)} statuses={filterStatuses} sorts={bookingSorts}/>
    <div className="admin-table-toolbar">
      <div className="actions"><span>แสดง {rows.length} รายการในหน้านี้</span><Link href={adminUrl('bookings',{...current,expand:all?'':'all'})} scroll={false}>{all?'⌃ ย่อทุกแถว':'⌄ ขยายดูสรุปทุกแถว'}</Link></div>
      <nav className="admin-filter-tabs" aria-label="กรองสถานะ">{[['all','ทั้งหมด'],...Object.entries(filterStatuses)].map(([key,label])=>
        <Link key={key} href={adminUrl('bookings',{...filters,status:key,from:undefined,to:undefined})} aria-current={filters.status===key?'page':undefined}>{label}</Link>)}</nav>
    </div>
    <div className="booking-table-shell">
      <div className="admin-table-scroll booking-table-scroll" tabIndex={0} aria-label="ตารางรายการจอง"><table className="admin-table booking-table">
        <thead><tr>{[['รหัสจอง','bk-code'],['ผู้จอง','bk-guest'],['วันเข้าพัก','bk-in'],['เช็กเอาต์','bk-out'],['สรุปรายการจอง','bk-items'],['ยอดรวม','bk-total'],['สถานะ','bk-status'],['จัดการ','bk-actions']].map(([label,name])=><th scope="col" key={name} className={name}>{label}</th>)}</tr></thead>
        <tbody>{rows.map(row=>{
          const open=expanded.some(item=>item.id===row.id)
          const info=expansions.get(row.id)
          const nights=(Date.parse(row.departure)-Date.parse(row.arrival))/86400000
          return <Fragment key={row.id}><tr data-expanded={open||undefined}>
            <td data-label="รหัสจอง" className="bk-code"><div className="admin-booking-id"><Link className="admin-expand-booking" href={adminUrl('bookings',{...current,expand:open?'':row.id})} scroll={false}
              aria-expanded={open} aria-label={(open?'ย่อ ':'ขยาย ')+row.id}>{open?'⌄':'›'}</Link><div><code>{row.reference||row.id}</code><small className={row.changes_used?'booking-moved':''}>เปลี่ยนแปลง {row.changes_used}/{policy.reschedule_limit} ครั้ง</small></div></div></td>
            <td data-label="ผู้จอง" className="bk-guest"><strong>{row.guest}</strong><br/><small className="bk-phone">{row.phone==='-'?'':row.phone}</small><br/>{/* When the slip came in (the transfer), or when the booking was made if no slip has been sent yet. */}<span className="booking-made-at">{row.submitted_at?'โอนเงิน':'จอง'}<strong>{thaiDateTime(row.submitted_at||row.created_at)}</strong></span></td>
            <td data-label="เช็กอิน" className="admin-booking-date bk-in"><span className="bk-date">{formatDate(row.arrival)}</span><span className="bk-stay">{shortDate(row.arrival)} – {shortDate(row.departure)}<small className="bk-nights">{nights} คืน</small></span></td><td data-label="เช็กเอาต์" className="admin-booking-date bk-out">{formatDate(row.departure)}</td>
            <td data-label="รายการ" className="bk-items"><div className="admin-item-badges">{Number(row.lodging_count)>0&&<span className="lodging">ลาน / ห้อง ({row.lodging_count})</span>}{row.pets>0&&<span className="pets" title={'สัตว์เลี้ยง '+row.pets+' ตัว'+petKindsText(row.pet_kinds)}><PetIcons value={row.pet_kinds||''}/> {row.pets}</span>}{row.walkin_pay&&<span className="walk-in" title={'Walk-in · '+walkInPayments[row.walkin_pay]}>Walk-in</span>}{row.item_count-row.lodging_count>0&&<span className="rental">อุปกรณ์ ({row.item_count-row.lodging_count})</span>}{row.addon_review>0?<span className="rental addon-review">อุปกรณ์เพิ่ม รอตรวจสลิป</span>:row.addon_count>0&&<span className="rental addon-added">เพิ่มอุปกรณ์ภายหลัง</span>}</div><ChangeNote change={changes.get(row.id)}/>{row.admin_note&&<p className="booking-note-line" title={row.admin_note}><AdminIcon name="note"/>{row.admin_note}</p>}</td>
            <td data-label="ยอดรวม" className="admin-amount bk-total"><strong>{money(row.total)}</strong></td><td data-label="สถานะ" className="bk-status"><Status row={row}/></td>
            <td data-label="จัดการ" className="bk-actions"><div className="actions admin-row-actions"><Link className="button secondary" href={adminUrl('bookings',{...current,expand:query.expand,view:row.id})} scroll={false}>ดูรายละเอียด</Link><StatusActions row={row} filters={filters} page={page}/></div></td>
          </tr>{open&&<tr className="admin-expanded-row"><td colSpan={8}><div className="booking-expanded-grid">
            <section><h3>ลาน ห้องพัก และอุปกรณ์</h3>{info.items.map(item=><div className="booking-mini-line" key={item.code}><span>{item.name} × {item.quantity}</span><strong>{money(item.amount)}</strong></div>)}
              {row.tent_discount>0&&<p>ส่วนลดเต็นท์ −{money(row.tent_discount)}</p>}</section>
            <section><h3>การชำระเงินและการเข้าพัก</h3><p>พัก {nights} คืน</p><p>{row.submitted_at?'ส่งสลิปแล้ว':row.payment_required?'ยังไม่ได้ส่งสลิป':'ไม่มีรายการชำระผ่านสลิปในระบบ'}</p>
              {!!row.has_slip&&<SlipDialog id={row.id} mime={row.slip_mime}/>}<p><Status row={row}/></p></section>
            <section><h3>ประวัติการเลื่อน</h3><RescheduleHistory history={info.history} embedded/>{!info.history.length&&<p className="muted">ยังไม่มีประวัติการเลื่อน</p>}</section>
            <section className="booking-note-section"><h3>หมายเหตุของแอดมิน</h3>{row.admin_note?<p className="booking-note-text">{row.admin_note}</p>:<p className="muted">ยังไม่มีหมายเหตุ</p>}
              <Link href={adminUrl('bookings',{...current,expand:query.expand,view:row.id})+'#booking-note'} scroll={false}>{row.admin_note?'แก้ไขหมายเหตุ':'เพิ่มหมายเหตุ'}</Link></section>
          </div></td></tr>}</Fragment>
        })}{!rows.length&&<tr><td colSpan={8} className="admin-empty-cell">ไม่พบรายการจองตามตัวกรอง <Link href={adminUrl('bookings',{status:'all'})}>ล้างตัวกรอง</Link></td></tr>}</tbody>
      </table></div>
      <footer className="booking-pagination">
        <AdminSearchForm key={'size-'+JSON.stringify(filters)} className="actions"><input type="hidden" name="section" value="bookings"/>
          {Object.entries(filters).filter(([key])=>key!=='size').map(([key,value])=><input key={key} type="hidden" name={key} value={value}/>)}
          <label>แสดงแถวต่อหน้า:<BookingPageSize value={filters.size}/></label>
          <span className="muted">จากทั้งหมด {stats.total} รายการ</span></AdminSearchForm>
        <nav className="actions" aria-label="แบ่งหน้ารายการจอง">
          {page>1?<Link className="button secondary" href={adminUrl('bookings',{...filters,page:page-1})}>ก่อนหน้า</Link>:<button className="button secondary" disabled>ก่อนหน้า</button>}
          {pageNumbers.map((number,index)=><Fragment key={number}>{index>0&&number>pageNumbers[index-1]+1&&<span>…</span>}<Link className={'button'+(number===page?'':' secondary')} aria-current={number===page?'page':undefined} href={adminUrl('bookings',{...filters,page:number})}>{number}</Link></Fragment>)}
          {page<pages?<Link className="button secondary" href={adminUrl('bookings',{...filters,page:page+1})}>ถัดไป</Link>:<button className="button secondary" disabled>ถัดไป</button>}
        </nav>
      </footer>
    </div>
    {detail&&<AdminDialog title="รายละเอียดการจอง" closeUrl={adminUrl('bookings',{...current,expand:query.expand})}>
      <dl className="admin-booking-detail"><div><dt>รหัสจอง</dt><dd><code>{detail.reference||detail.id}</code></dd></div><div><dt>ผู้จอง</dt><dd>{detail.guest}</dd></div><div><dt>เบอร์โทร</dt><dd>{detail.phone}</dd></div><div><dt>วันเข้าพัก – วันออก</dt><dd>{formatDate(detail.arrival)} → {formatDate(detail.departure)}</dd></div>{detail.walkin_pay&&<div><dt>Walk-in</dt><dd><span className="walk-in-badge">Walk-in</span> {walkInPayments[detail.walkin_pay]}<small className="muted"> · จองโดย{detail.walkin_who==='manager'?'ผู้จัดการ':'แอดมิน'}</small></dd></div>}{detail.pets>0&&<div><dt>สัตว์เลี้ยง</dt><dd><PetCount pets={detail.pets} kinds={detail.pet_kinds} unit=" ตัว"/>{petKindsText(detail.pet_kinds)}</dd></div>}<div><dt>สถานะ</dt><dd><Status row={detail}/></dd></div><div><dt>จำนวนครั้งที่เปลี่ยนแปลง</dt><dd>{detail.changes_used}/{policy.reschedule_limit} ครั้ง <small className="muted">(เลื่อน {detail.reschedule_count} · เพิ่มอุปกรณ์ {detail.changes_used-detail.reschedule_count})</small></dd></div></dl>
      {/* What was booked and the amount to match against the slip, then the payment proof right under it. */}
      <section className="booking-detail-section">
        <h3>รายการที่จอง</h3>
        <div className="booking-detail-bill">
          <BookingItemsTable items={items} label="รายการที่จองทั้งหมด" guests={guests}/>
          {detail.tent_discount>0&&<div className="booking-detail-line discount"><span>ส่วนลดค่าเช่าเต็นท์</span><strong>−{money(detail.tent_discount)}</strong></div>}
          <div className="admin-detail-total"><span>ยอดรวมสุทธิ</span><strong>{money(detail.total)}</strong></div>
        </div>
      </section>
      <section className="booking-detail-section">
        <h3>การชำระเงิน</h3>
        {/* The booking's slip, and beside it the slip of equipment added later (the one waiting for a check, else the
            newest), so both can be read at once instead of opening each in turn. */}
        <div className={'booking-slips'+(addonSlip?' booking-slips-pair':'')}>
          <div className="booking-slip">
            <div className="booking-detail-head"><strong>สลิปการจอง</strong>{!!detail.has_slip&&<SlipDialog id={detail.id} mime={detail.slip_mime} label="ขยาย"/>}</div>
            {/* Right above the slip, so the admin can compare it with the time printed on the slip. */}
            <p className="booking-time-field"><span>วันที่ส่งสลิป (โอนเงิน)</span><strong>{detail.submitted_at?thaiDateTime(detail.submitted_at):'ยังไม่ได้ส่งสลิป'}</strong></p>
            {/* Slip sent but its image was removed after a backup (storage page, step 2). */}
            {detail.slip_mime===slipArchivedMime&&<p className="notice">รูปสลิปของรายการนี้ถูกลบออกจากระบบหลังสำรองข้อมูลแล้ว เปิดดูได้จากไฟล์สำรองในโฟลเดอร์ slips ชื่อไฟล์ {detail.reference||detail.id}</p>}
            {detail.slip_mime?.startsWith('image/')&&<img loading="lazy" decoding="async" className="admin-slip-preview" src={'/admin/slip/'+detail.id} alt="สลิปการโอนของรายการนี้"/>}
            {detail.slip_mime==='application/pdf'&&<p className="muted">สลิปเป็นไฟล์ PDF กด “ขยาย” เพื่อเปิดดู</p>}
            {paying(detail)?<p className="notice"><PayCountdown seconds={detail.pay_seconds} long/></p>
              :!detail.submitted_at&&detail.slip_mime!==slipArchivedMime&&!detail.payment_required&&<p className="muted">ไม่มีรายการชำระผ่านสลิปในระบบ</p>}
            {rejection&&<p className="notice error">ปฏิเสธการจองเนื่องจากใช้ไฟล์สลิปซ้ำ</p>}
          </div>
          {addonSlip&&<div className="booking-slip booking-slip-addon">
            <div className="booking-detail-head"><strong>สลิปอุปกรณ์ที่เพิ่ม · {money(addonSlip.amount)}</strong><SlipDialog mime={addonSlip.mime} src={'/admin/addon-slip/'+addonSlip.id} label="ขยาย"/></div>
            <p className="booking-time-field"><span>วันที่ส่งสลิป (โอนเงิน)</span><strong>{thaiDateTime(addonSlip.submitted_at)}</strong></p>
            {/* Everything of this addition is here (it is left out of the list below): what was added, its status, and
                rejecting it; approving is in the bottom bar. */}
            <div className="booking-slip-lines"><div className="booking-detail-head"><small>{formatDateTime(addonSlip.created_at)}</small><span className={'admin-status '+addonState(addonSlip)[0]}>{addonState(addonSlip)[1]}</span></div><AddonLines row={addonSlip}/></div>
            {addonReview&&<div className="actions"><AddonDecision row={addonReview} decision="reject" label="ปฏิเสธ · คืนอุปกรณ์" tone="secondary admin-cancel" back={adminUrl('bookings',{...current,expand:query.expand,view:detail.id})}/></div>}
            {addonSlip.mime?.startsWith('image/')?<img loading="lazy" decoding="async" className="admin-slip-preview" src={'/admin/addon-slip/'+addonSlip.id} alt="สลิปการโอนของอุปกรณ์ที่เพิ่ม"/>
              :<p className="muted">สลิปเป็นไฟล์ PDF กด “ขยาย” เพื่อเปิดดู</p>}
          </div>}
        </div>
      </section>
      <BookingAddonList addons={addons} shown={addonSlip?.id} back={adminUrl('bookings',{...current,expand:query.expand,view:detail.id})} error={typeof query.addonError==='string'?query.addonError:''} checkedIn={!!checkin}/>
      {/* Equipment is added ahead from the check-in page (until check-in), priced like the booking page. */}
      {detail.status==='confirmed'&&!checkin&&!detail.checked_out&&<p className="actions"><Link className="button secondary" href={adminUrl('checkin',{view:detail.id,status:'all'})}><AdminIcon name="gear"/>เพิ่มอุปกรณ์ให้การจองนี้</Link></p>}
      <RescheduleHistory history={expansions.get(detail.id).history}/>
      {/* Admin-only note: plain text, saved on its own so nothing else on the booking changes. */}
      <ActionForm action={saveBookingNote} className="booking-note-form" id="booking-note">
        <input type="hidden" name="id" value={detail.id}/><input type="hidden" name="q" value={filters.q}/><input type="hidden" name="filterStatus" value={filters.status}/>
        {['from','to','madeFrom','madeTo','kind','sort','size'].map(key=><input key={key} type="hidden" name={key} value={filters[key]}/>)}<input type="hidden" name="page" value={page}/><input type="hidden" name="expand" value={query.expand||''}/>
        <label>หมายเหตุของแอดมิน <small>ลูกค้าไม่เห็นข้อความนี้</small>
          <textarea name="note" rows={3} maxLength={1000} defaultValue={detail.admin_note||''} placeholder="เช่น รับมัดจำแล้ว 750 บาท · ลูกค้าพาสุนัขมา 2 ตัว"/></label>
        <div className="actions"><button className="button"><AdminIcon name="save"/>บันทึกหมายเหตุ</button></div>
      </ActionForm>
      {/* Approve / cancel stay in view at the bottom while the admin scrolls through the slip. */}
      {/* With an added-equipment slip waiting, its approve button sits here too, beside the booking's own. */}
      <div className="admin-detail-actions">{addonReview&&<AddonDecision row={addonReview} decision="approve" label="อนุมัติสลิปอุปกรณ์เพิ่ม" tone="booking-approve" back={adminUrl('bookings',{...current,expand:query.expand,view:detail.id})}/>}
        <StatusActions row={detail} filters={filters} page={page}/></div>
    </AdminDialog>}
  </div>
}
