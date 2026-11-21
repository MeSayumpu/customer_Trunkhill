'use client'
import { useRef, useState } from 'react'
import { ActionForm } from '../pending-ui'
import { useConfirm } from '../confirm-dialog'
import { money } from '../../lib/pricing'
import { reviewBookingAddon } from './addon-actions'
import { AdminIcon } from './admin-icon'

// Giving back equipment the admin added before check-in: choose which items and how many from this addition (not
// necessarily all of it), then confirm once more before anything changes. All of it undoes the whole addition.
export function AddonReturn({ row, back }) {
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState({})
  const form = useRef(null)
  const confirm = useConfirm()
  const key = item => item.host + ':' + item.code
  const chosen = row.items.filter(item => picked[key(item)] > 0).map(item => ({ ...item, back:picked[key(item)] }))
  const all = chosen.length === row.items.length && chosen.every(item => item.back === item.quantity)
  const change = (item, step) => setPicked(previous => ({ ...previous,
    [key(item)]:Math.max(0,Math.min(item.quantity,(previous[key(item)] || 0) + step)) }))
  async function submit() {
    if (!chosen.length) return
    const accepted = await confirm({
      title:'ยืนยันคืนอุปกรณ์?',
      message:all ? 'ยกเลิกรายการเพิ่มนี้ทั้งรายการ อุปกรณ์กลับเข้าสต๊อกทันที และยอดที่เพิ่มของรายการนี้จะถูกยกเลิก'
        : 'อุปกรณ์ที่เลือกกลับเข้าสต๊อกทันที ยอดที่เพิ่มของรายการนี้ลดลงตามที่คืน รายการที่ไม่ได้เลือกยังอยู่ในการจอง',
      items:chosen.map(item => `${item.host} · ${item.name} × ${item.back}`),
      confirmLabel:'ยืนยันคืนอุปกรณ์',
      cancelLabel:'กลับ',
      tone:'danger',
    })
    if (accepted) form.current?.requestSubmit()
  }
  if (!open) return <div className="actions">
    <button type="button" className="button secondary admin-cancel" onClick={() => setOpen(true)}><AdminIcon name="close"/>ยกเลิก / คืนอุปกรณ์จากรายการนี้</button>
  </div>
  return <div className="stack addon-return">
    <p className="small"><strong>เลือกอุปกรณ์ที่จะคืน</strong> · กดยืนยันอีกครั้งก่อนคืนจริง</p>
    <ul className="checkin-gear">{row.items.map(item => {
      const count = picked[key(item)] || 0
      return <li key={key(item)} data-picked={count > 0 || undefined}>
        <div><strong>{item.name}</strong><small>{item.host} · เพิ่มไว้ {item.quantity} · {money(item.amount)}</small></div>
        <div className="checkin-stepper">
          <button type="button" className="button secondary" aria-label={'คืนน้อยลง ' + item.name} disabled={!count} onClick={() => change(item,-1)}>−</button>
          <output aria-live="polite">{count}</output>
          <button type="button" className="button secondary" aria-label={'คืนเพิ่ม ' + item.name} disabled={count >= item.quantity} onClick={() => change(item,1)}>+</button>
        </div>
      </li>
    })}</ul>
    <ActionForm action={reviewBookingAddon} ref={form} className="actions">
      <input type="hidden" name="addon" value={row.id}/><input type="hidden" name="decision" value="undo"/><input type="hidden" name="back" value={back}/>
      <input type="hidden" name="items" value={JSON.stringify(chosen.map(item => ({ host:item.host, code:item.code, quantity:item.back })))}/>
      <button type="button" className="button secondary" onClick={() => setPicked(Object.fromEntries(row.items.map(item => [key(item),item.quantity])))}>เลือกคืนทั้งหมด</button>
      <button type="button" className="button secondary admin-cancel" disabled={!chosen.length} onClick={submit}><AdminIcon name="close"/>คืนอุปกรณ์ที่เลือก</button>
      <button type="button" className="button secondary" onClick={() => { setOpen(false); setPicked({}) }}>ปิด</button>
    </ActionForm>
  </div>
}
