import { ActionForm } from '../pending-ui'
import { money } from '../../lib/pricing'
import { formatDateTime } from '../../lib/date-format'
import { addonPays, addonSources } from '../../lib/booking-addons'
import { reviewBookingAddon } from './addon-actions'
import { SlipDialog } from './slip-dialog'
import { AdminIcon } from './admin-icon'
import { AddonReturn } from './addon-return'

export function addonState(row) {
  if (row.status === 'cancelled') return ['cancelled', 'ยกเลิกแล้ว' + (row.note ? ' · ' + row.note : '')]
  if (row.status === 'confirmed') return ['confirmed', row.source === 'customer' ? 'อนุมัติแล้ว' : addonPays[row.pay]]
  if (row.submitted_at) return ['pending', 'รอตรวจสลิป']
  return ['pending', row.live ? 'รอลูกค้าชำระเงิน' : 'หมดเวลาชำระเงิน']
}

export function AddonDecision({ row, decision, label, tone, back }) {
  return <ActionForm action={reviewBookingAddon}>
    <input type="hidden" name="addon" value={row.id}/><input type="hidden" name="decision" value={decision}/><input type="hidden" name="back" value={back}/>
    <button className={'button' + (tone ? ' ' + tone : '')}><AdminIcon name={decision === 'approve' ? 'confirmed' : 'close'}/>{label}</button>
  </ActionForm>
}

// The lines of one addition: what, for which lock, and the change in tent discount.
export function AddonLines({ row }) {
  return <>
    {row.items.map((item, index) => <div className="checkout-line" key={index}>
      <span>{item.host} · {item.name} × {item.quantity}</span><span>{money(item.amount)}</span></div>)}
    {row.discount_change !== 0 && <div className="checkout-line"><span>{row.discount_change > 0 ? 'ส่วนลดเต็นท์เพิ่มขึ้น' : 'ส่วนลดเต็นท์ลดลง'}</span>
      <span>{row.discount_change > 0 ? '−' : '+'}{money(Math.abs(row.discount_change))}</span></div>}
  </>
}

// Equipment added to a booking after it was made, newest first: what, for which lock, how it is paid, and the slip.
// back: this page's address, opened again after a decision. shown: the addition already laid out beside the booking's
// slip (booking-list.jsx), left out here so it is not shown twice.
export function BookingAddonList({ addons, back, error, checkedIn, shown }) {
  const rows = addons.filter(row => row.id !== shown)
  if (!rows.length && !error) return null
  return <section className="booking-detail-section booking-addons" aria-labelledby="booking-addons-title">
    <h3 id="booking-addons-title">{shown ? 'อุปกรณ์ที่เพิ่มภายหลัง (รายการอื่น)' : 'อุปกรณ์ที่เพิ่มภายหลัง'}</h3>
    {error && <p className="notice error" role="alert">{error}</p>}
    {rows.map(row => {
      const [tone, label] = addonState(row)
      const open = row.status === 'pending' && row.submitted_at
      return <article className="checkout-item stack" key={row.id} data-status={row.status}>
        <div className="booking-detail-head"><strong>{addonSources[row.source]} · {formatDateTime(row.created_at)}</strong>
          <span className={'admin-status ' + tone}>{label}</span></div>
        <AddonLines row={row}/>
        <div className="checkout-line checkout-item-total"><strong>ยอดที่เพิ่มขึ้น · {addonPays[row.pay]}</strong><strong>{money(row.amount)}</strong></div>
        {row.source === 'admin' && row.note && row.status !== 'cancelled' && <p className="small muted">หมายเหตุ {row.note}</p>}
        {row.submitted_at && <p className="booking-time-field"><span>วันที่ส่งสลิป (โอนเงิน)</span><strong>{formatDateTime(row.submitted_at)}</strong></p>}
        {!!row.has_slip && <div className="actions"><SlipDialog mime={row.mime} src={'/admin/addon-slip/' + row.id} label="เปิดสลิปยอดที่เพิ่ม"/></div>}
        {open && <div className="actions">
          <AddonDecision row={row} decision="approve" label="อนุมัติสลิป" tone="booking-approve" back={back}/>
          <AddonDecision row={row} decision="reject" label="ปฏิเสธ · คืนอุปกรณ์" tone="secondary admin-cancel" back={back}/>
        </div>}
        {row.source === 'admin' && row.status === 'confirmed' && !checkedIn && <AddonReturn key={JSON.stringify(row.items)} row={row} back={back}/>}
      </article>
    })}
  </section>
}
