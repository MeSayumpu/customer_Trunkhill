'use client'
import { CustomerIcon } from '../customer-icon'

import { BookingEditor } from './booking-editor'
import { AddonEditor, AddonPayment, AddonSentPanel, BookingAddons, leftAddon, waitingAddon } from './booking-addon'
import { PageHero } from '../page-hero'
import { RescheduleHistory } from './reschedule-history'

import { useEffect, useState } from 'react'
import { rescheduleLimit, rescheduleNoteDefault, stayNights } from '../../lib/booking-dates'
import { statuses } from '../../lib/pricing'
import { displayDate, guestTypes } from '../booking-pickers'
import { formatDateTime } from '../../lib/date-format'
import { readCamp } from '../camp-request'
import { PendingScreen } from '../pending-ui'
import { CampHeader, MobileCampMenu, useCampDetails } from '../camp-navigation'
import { useI18n } from '../i18n'
import { useCampOptions } from '../use-camp-options'
import { contactHref } from '../../lib/camp-contacts'
import { petKindsText } from '../../lib/pet-kinds'

const dateRange = ({arrival,departure}) => displayDate(arrival) + ' – ' + displayDate(departure)

function BookingSummary({booking}) {
  const {t,money} = useI18n()
  const status = booking.status === 'cancelled' ? 'ยกเลิกแล้ว' : booking.checked_out ? 'Check-out แล้ว' : booking.status === 'pending' && booking.payment_required
    ? (booking.payment_submitted ? 'รอตรวจสอบการชำระเงิน' : 'รอชำระเงิน') : statuses[booking.status]
  // Lines arrive as plots, rooms, then rentals in the rental menu's order (itemOrder in lib/rentals).
  const lines = booking.lines
  const guests = guestTypes.map(([key,label]) => t(label) + ' ' + booking[key]).join(' · ') + (booking.pets > 0 ? ' · ' + t('สัตว์เลี้ยง {n} ตัว',{n:booking.pets}) + petKindsText(booking.pet_kinds,t) : '')
  // Additions on the total (lib/addon-store.js applyAddon); cancelled ones were taken back off it.
  const added = { confirmed:0, waiting:0 }
  for (const row of booking.addons ?? []) if (row.status !== 'cancelled') added[row.status === 'confirmed' ? 'confirmed' : 'waiting'] += row.amount
  const tone = booking.status === 'cancelled' ? 'cancelled' : booking.status === 'confirmed' ? 'confirmed' : 'waiting'
  // Plots are shown by their code (B04 × 1), like the booking's own summary.
  const lineName = line => line.kind === 'plot' ? line.code : t(line.name)
  // Who booked and when on one side, what was booked and the total on the other (one column on a phone).
  return <section className="panel booking-summary" aria-labelledby="booking-summary-title">
    <div className="booking-summary-head"><h2 id="booking-summary-title"><CustomerIcon name="receipt"/> {t('รายละเอียดการจอง')}</h2>
      <span className={'booking-status-pill booking-status-' + tone}><CustomerIcon name={{ cancelled:'close', confirmed:'check', waiting:'clock' }[tone]}/> {t(status)}</span>
    </div>
    <div className="booking-summary-body">
      <dl className="booking-summary-fields">
        <div><dt>{t('รหัสการจอง')}</dt><dd><code>{booking.reference||booking.id}</code></dd></div>
        <div><dt>{t('ชื่อผู้จอง')}</dt><dd>{booking.guest}</dd></div>
        <div><dt>{t('เบอร์โทรผู้จอง')}</dt><dd>{booking.phone}</dd></div>
        <div><dt>{t('วันเวลาที่ทำรายการ')}</dt><dd>{formatDateTime(booking.created_at) || '—'}</dd></div>
        <div className="booking-summary-stay"><dt>{t('วันที่จองไว้')}</dt><dd><span>{dateRange(booking)}</span>
          <span className="booking-summary-nights">{t('{n} คืน',{n:stayNights(booking.arrival,booking.departure)})}</span></dd></div>
        <div><dt>{t('จำนวนผู้เข้าพัก')}</dt><dd>{t('{n} คน',{n:booking.adults + booking.children + booking.seniors})}<small>{guests}</small></dd></div>
      </dl>
      <div className="booking-summary-items">
        <h3>{t(lines.some(line => line.kind === 'room') ? 'ล็อก ห้องพัก และอุปกรณ์' : 'ล็อกและอุปกรณ์')}</h3>
        <ul className="booking-summary-lines" role="list">
          {lines.map(line => <li key={line.code}><span>{lineName(line)} × {line.quantity}</span><strong>{money(line.amount)}</strong></li>)}
          {booking.tent_discount > 0 && <li><span>{t('ส่วนลดค่าเช่าเต็นท์')}</span><strong>−{money(booking.tent_discount)}</strong></li>}
        </ul>
        <div className="booking-summary-total"><span>{t('ยอดจอง')}</span><strong>{money(booking.total)}</strong></div>
        {/* With equipment added later, where the total came from: the first booking, then what was added (approved or
            still being checked), so a total that already counts an unchecked slip is not mistaken for a settled one. */}
        {(added.confirmed > 0 || added.waiting > 0) && <dl className="booking-total-parts">
          <div><dt>{t('ยอดจองครั้งแรก')}</dt><dd>{money(booking.total - added.confirmed - added.waiting)}</dd></div>
          {added.confirmed > 0 && <div><dt>{t('เพิ่มอุปกรณ์ · ยืนยันแล้ว')}</dt><dd>+{money(added.confirmed)}</dd></div>}
          {added.waiting > 0 && <div className="booking-total-waiting"><dt>{t('เพิ่มอุปกรณ์ · รอแคมป์ตรวจสลิป')}</dt><dd>+{money(added.waiting)}</dd></div>}
        </dl>}
      </div>
    </div>
  </section>
}

export function BookingManagement() {
  const {t,msg,lang} = useI18n()
  const {contacts,rescheduleNote} = useCampOptions()
  const campPhone = contacts.tel
  const [booking,setBooking]=useState(null)
  const [phone,setPhone]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [message,setMessage]=useState('')
  const [editing,setEditing]=useState(false)
  const [adding,setAdding]=useState(false)
  // Set when a slip for added equipment was refused as a duplicate (lib/booking-addons.js submitAddonSlip).
  const [addonNotice,setAddonNotice]=useState(null)
  useEffect(()=>{window.scrollTo({top:0,behavior:'instant'})},[editing,adding,booking?.id,message])
  const {dialogs,...menuActions}=useCampDetails()
  async function search(event) {
    event.preventDefault()
    const data=new FormData(event.currentTarget),number=String(data.get('phone'))
    setBusy(true);setError('');setMessage('')
    try {
      const found=await readCamp('/api/camp',{action:'lookup',id:String(data.get('id')).trim(),phone:number})
      setBooking(found);setPhone(number)
      // The payment of added equipment was left before its slip (booking-addon.jsx): cancelled, picks kept for next time.
      if(leftAddon(found.id)&&!waitingAddon(found))setMessage('ออกจากหน้าชำระเงินก่อนส่งสลิป ระบบยกเลิกการเพิ่มอุปกรณ์และคืนอุปกรณ์แล้ว กด “เพิ่มอุปกรณ์” เพื่อเลือกต่อจากรายการเดิม')
    }
    catch(error){setError(error.message)}finally{setBusy(false)}
  }
  const used=booking?(booking.changes_used??booking.reschedule_count):0
  const limit=booking?.reschedule_limit??rescheduleLimit
  const remaining=booking?Math.max(0,limit-used):0
  // Admin's own description (settings → reschedule terms) or the built-in one; {days} and {n} are filled in either way.
  const noteParams={days:booking?.reschedule_notice_days,n:booking?.reschedule_limit??rescheduleLimit}
  const customNote=lang==='en'?rescheduleNote?.en?.trim():rescheduleNote?.th?.trim()
  const noteLines=(customNote?customNote.replace(/\{(days|n)\}/g,(_,key)=>noteParams[key]):t(rescheduleNoteDefault,noteParams)).split('\n').filter(line=>line.trim())
  const saved=value=>{setBooking(value);setEditing(false);setMessage('บันทึกการแก้ไขแล้ว ใช้สิทธิ์ 1 ครั้ง')}
  if(editing&&booking)return <BookingEditor booking={booking} phone={phone} onClose={()=>setEditing(false)} onSaved={saved}/>
  // Equipment added after booking: back on this page, the addition waits for its slip in the list below the summary.
  if(adding&&booking)return <AddonEditor booking={booking} phone={phone} onClose={()=>setAdding(false)}
    onSaved={value=>{setBooking(value);setAdding(false);setMessage(waitingAddon(value)?'':'เพิ่มอุปกรณ์แล้ว')}}/>
  const addonChanged=value=>{setBooking(value);setMessage('');setAddonNotice(value.addon_notice?{blocked:!!value.phone_blocked}:null)}
  // Added equipment waiting for its slip runs against the clock: it takes the whole page, like the booking's payment.
  const waiting=waitingAddon(booking)
  if(waiting)return <AddonPayment key={waiting.id} booking={booking} phone={phone} addon={waiting} onChanged={addonChanged}/>
  return <div className="camp-home customer-compact booking-management">
    {busy&&<PendingScreen label="กำลังค้นหาการจอง…"/>}
    <CampHeader onCampInfo={menuActions.onCampInfo} onZoneDetails={menuActions.onZoneDetails} lookup/>
    <PageHero aria-labelledby="manage-booking-title"><div className="booking-hero-copy">
      <h1 id="manage-booking-title">{t('ตรวจสอบการจอง')}</h1>
    </div></PageHero>
    <main className={'camp-shell stack manage-booking'+(booking?'':' manage-booking-search')}>
      {!booking&&<form onSubmit={search} className="panel stack booking-lookup">
        <div className="booking-lookup-fields">
          <label>{t('รหัสการจอง')}<input name="id" required maxLength={64} autoCapitalize="characters" spellCheck={false} disabled={busy}/></label>
          <label>{t('เบอร์โทรผู้จอง')}<input name="phone" type="tel" autoComplete="tel" required maxLength={24} disabled={busy}/></label>
        </div>
        {error&&<p className="notice error" role="alert">{msg(error)}</p>}
        <button className="button" disabled={busy}>{t('ค้นหาการจอง')}</button>
      </form>}
      {booking&&<>

        {message&&<p className="notice" role="status">{t(message)}</p>}
        {addonNotice&&<section className="notice error stack" role="alert">
          <strong>{t('ปฏิเสธรายการเพิ่มอุปกรณ์: พบไฟล์สลิปซ้ำ')}</strong>
          <p>{t('ระบบคืนอุปกรณ์ที่กันไว้แล้ว หากโอนเงินแล้ว กรุณาติดต่อแคมป์พร้อมสลิปที่ถูกต้อง')}</p>
          {addonNotice.blocked&&<p>{t('เบอร์โทรนี้ส่งสลิปซ้ำเกิน 3 ครั้ง จึงถูกบล็อกการจอง กรุณาติดต่อแคมป์เพื่อขอปลดล็อก')}</p>}
          <button className="button secondary" type="button" onClick={menuActions.onCampInfo}>{t('ติดต่อแคมป์')}</button>
        </section>}
        <AddonSentPanel booking={booking}/>
        <BookingSummary booking={booking}/>
        <BookingAddons booking={booking}/>
        <RescheduleHistory history={booking.history}/>
        {booking.status==='cancelled'&&<section className="panel stack" aria-label={t('ติดต่อแอดมินเรื่องการยกเลิก')}>
          <h2>{t('ติดต่อแอดมิน')}</h2>
          <p>{t('รายการนี้ยกเลิกแล้ว หากมีข้อสงสัยหรือโอนเงินแล้ว กรุณาติดต่อแอดมิน พร้อมแจ้งรหัสการจอง')} <strong>{booking.reference||booking.id}</strong></p>
          <div className="actions">{campPhone&&<a className="button" href={contactHref('tel',campPhone)}>{t('โทรหาแอดมิน {phone}',{phone:campPhone})}</a>}
            <button className="button secondary" type="button" aria-haspopup="dialog" onClick={menuActions.onCampInfo}>{t('ดูข้อมูลติดต่อแคมป์')}</button></div>
        </section>}
        {/* What can be done with the booking, each button with the reason right under it when it cannot be used now. */}
        <section className="panel stack booking-manage" aria-labelledby="booking-manage-title">
          <h2 id="booking-manage-title"><CustomerIcon name="edit"/> {t('จัดการการจอง')}</h2>
          {/* The shared quota first, then the two ways to use it, then the fine print. */}
          {booking.status!=='cancelled'&&<div className="booking-manage-quota">
            <p className="booking-manage-quota-title"><span>{t('สามารถเลื่อนวัน / แก้ไขล็อก')}</span> <span>{t('หรือเพิ่มอุปกรณ์ได้')} <strong>{t('{n} ครั้ง',{n:limit})}</strong></span></p>
            <p className="small">{t('ใช้สิทธิ์แล้ว {used} จาก {limit} ครั้ง · เหลือ {left} ครั้ง',{used,limit,left:remaining})}</p>
          </div>}
          {booking.status!=='cancelled'&&<div className="booking-manage-actions">
            <div className="booking-manage-action">
              <button type="button" className="button" disabled={!!booking.reschedule_block} aria-describedby={booking.reschedule_block?'booking-edit-block':undefined} onClick={()=>{setEditing(true);setMessage('')}}><CustomerIcon name="calendar"/> {t('เลื่อนวัน / แก้ไขล็อก')}</button>
              {booking.reschedule_block&&<p className="small booking-manage-reason" id="booking-edit-block"><CustomerIcon name="info"/>{msg(booking.reschedule_block)}</p>}
            </div>
            {!booking.checked_out&&<div className="booking-manage-action">
              <button type="button" className="button secondary" disabled={!!booking.addon_block} aria-describedby={booking.addon_block?'booking-addon-block':undefined} onClick={()=>{setAdding(true);setMessage('')}}><CustomerIcon name="gear"/> {t('เพิ่มอุปกรณ์')}</button>
              {booking.addon_block&&<p className="small booking-manage-reason" id="booking-addon-block"><CustomerIcon name="info"/>{msg(booking.addon_block)}</p>}
            </div>}
          </div>}
          {booking.status!=='cancelled'&&booking.reschedule_block&&campPhone&&<a className="button secondary booking-manage-contact" href={contactHref('tel',campPhone)}><CustomerIcon name="phone"/> {t('ติดต่อแอดมิน {phone}',{phone:campPhone})}</a>}
          {booking.status!=='cancelled'&&<div className="booking-manage-rules" aria-labelledby="booking-manage-rules-title">
            <h3 id="booking-manage-rules-title">{t('เงื่อนไขเพิ่มเติม')}</h3>
            <ul>{noteLines.map((line,index)=><li key={index}>{line}</li>)}<li>{t('ไม่สามารถยกเลิกการจองได้')}</li></ul>
          </div>}
          <button type="button" className="text-button booking-manage-search" onClick={()=>{setBooking(null);setPhone('');setMessage('');setError('');setAddonNotice(null)}}><CustomerIcon name="search"/> {t('ค้นหาการจองอื่น')}</button>
        </section>
      </>}
    </main>
    <MobileCampMenu page="lookup" {...menuActions}/>{dialogs}
  </div>
}
