'use client'

import { useState } from 'react'
import Link, { ActionForm, useInPlaceActionState } from '../pending-ui'
import { money } from '../../lib/pricing'
import { AdminIcon } from './admin-icon'
import { PetKindFields, PetCount } from './pet-kind-fields'
import { parsePetKinds } from '../../lib/pet-kinds'

const guestFields = [['adults','ผู้ใหญ่'],['children','เด็ก'],['seniors','ผู้สูงอายุ'],['pets','สัตว์เลี้ยง']]
// A count of 0 clears the ticks; ticking a kind with no pets counted makes it 1 (same as the booking page).
const petChange = (guests, kinds) => kinds.length && !Number(guests.pets) ? { ...guests, pets:'1' } : guests
// Same two groups as the customer's rental picker.
const gearTabs = [['tent','เต็นท์/ทาร์ป'],['gear','อุปกรณ์']]

// Check-in form: actual guests, extra rental equipment (paid with the check-out bill), a note.
// The same form stays usable after check-in, until check-out is confirmed, for equipment the guests ask for later.
export function CheckinForm({action, remove, booking, gear, nights, added, canCheckin, checkoutUrl, noteMax, guestMax, petMax, itemMax}) {
  const [state, save, saving] = useInPlaceActionState(action,null)
  const [guests, setGuests] = useState(() => Object.fromEntries(guestFields.map(([key]) => [key,String(booking[key])])))
  const [picked, setPicked] = useState({})
  const [kinds, setKinds] = useState(() => parsePetKinds(booking.pet_kinds) ?? [])
  const [note, setNote] = useState(booking.checkin_note ?? '')
  const checkedIn = Boolean(booking.checked_in_at)
  const extra = gear.reduce((sum,item) => sum + item.price * nights * (picked[item.code] || 0),0)
  const change = (code,step,limit) => setPicked(previous => ({ ...previous, [code]:Math.max(0,Math.min(limit,(previous[code] || 0) + step)) }))
  const groups = { tent:gear.filter(item => item.tent), gear:gear.filter(item => !item.tent) }
  const [tab, setTab] = useState(groups.tent.length ? 'tent' : 'gear')

  if (booking.checked_out) return <section className="stack checkout-body">
    <p className="notice" role="status">Check-out แล้ว · รายการนี้ปิดแล้ว</p>
    <p>ผู้เข้าพักจริง ผู้ใหญ่ {booking.adults} · เด็ก {booking.children} · ผู้สูงอายุ {booking.seniors}{booking.pets > 0 && <> · สัตว์เลี้ยง <PetCount pets={booking.pets} kinds={booking.pet_kinds} unit=" ตัว"/></>}</p>
    {booking.checkin_note && <p className="checkout-note">หมายเหตุ {booking.checkin_note}</p>}
  </section>
  if (!canCheckin) return <section className="checkout-body">
    <p className="notice">Check-in ได้ตั้งแต่วันเช็กอิน</p>
  </section>

  return <div className="stack checkout-body">
    {checkedIn && <div className="notice checkin-done" role="status"><span><AdminIcon name="confirmed"/> Check-in แล้ว แก้ไขหรือเพิ่มอุปกรณ์ได้จนกว่าจะ Check-out</span>
      <Link className="button" href={checkoutUrl}>ไป Check-out <AdminIcon name="next"/></Link></div>}
    {added.length > 0 && <section className="checkout-item stack">
      <h3>อุปกรณ์ที่เพิ่มไว้แล้ว</h3>
      {added.map(item => <AddedLine key={item.id} item={item} remove={booking.checked_out ? null : remove}/>)}
      <div className="checkout-line checkout-item-total"><strong>รวมรอชำระตอน Check-out</strong><strong>{money(booking.added_amount)}</strong></div>
      {!booking.checked_out && <p className="small muted">ใส่ผิด: กด “ลบ” แล้วเพิ่มจำนวนที่ถูกต้องใหม่ด้านล่าง สต๊อกและยอดรอชำระจะถูกคืนให้ทันที</p>}
    </section>}
    <ActionForm action={save} className="stack">
      <input type="hidden" name="seen" value={added.length}/>
      <fieldset className="checkout-item checkout-charge-group stack">
        <legend>ผู้เข้าพักจริง</legend>
        <div className="checkout-inputs checkin-guests">
          {guestFields.map(([key,label]) => <label key={key}>{label}
            <input name={key} type="number" min="0" max={key === 'pets' ? petMax : guestMax} step="1" inputMode="numeric" required value={guests[key]}
              onChange={event => {
                const value = event.target.value
                setGuests(previous => ({ ...previous, [key]:value }))
                if (key === 'pets' && !Number(value)) setKinds([])
              }}/></label>)}
        </div>
        <PetKindFields kinds={kinds} pets={guests.pets} onChange={next => { setKinds(next); setGuests(previous => petChange(previous,next)) }}/>
        <p className="small muted">บันทึกจำนวนคนที่มาจริง · ไม่เปลี่ยนยอดค่าจองและหน่วยไฟฟรี (แก้จำนวนคนที่ได้หน่วยฟรีได้ตอน Check-out) · สัตว์เลี้ยงไม่มีค่าใช้จ่าย ใช้แสดงรูปสุนัข / แมวบนผังลาน</p>
      </fieldset>
      <fieldset className="checkout-item checkout-charge-group stack">
        <legend>เพิ่มอุปกรณ์ให้เช่า</legend>
        <p className="small muted">ราคาตามรายการ × {nights} คืน · เก็บเงินพร้อมบิล Check-out</p>
        {gear.length ? <>
          <div className="checkin-tabs" role="group" aria-label="ประเภทอุปกรณ์">
            {gearTabs.map(([key,label]) => {
              const count = groups[key].reduce((sum,item) => sum + (picked[item.code] || 0),0)
              return <button type="button" key={key} aria-pressed={tab === key} onClick={() => setTab(key)}>
                {label}{count > 0 && <span className="checkin-tab-count" aria-label={'เลือกไว้ ' + count}>{count}</span>}</button>
            })}
          </div>
          {/* Both lists stay in the form (the other one hidden), so what was picked on either tab is sent. */}
          {gearTabs.map(([key]) => <ul className="checkin-gear" key={key} hidden={tab !== key}>{groups[key].map(item => {
            const quantity = picked[item.code] || 0, limit = Math.min(item.available,itemMax)
            // None free on the nights left of the stay: greyed out and labelled.
            const unavailable = item.available <= 0
            return <li key={item.code} data-picked={quantity > 0 || undefined} data-unavailable={unavailable || undefined}>
              <div><strong>{item.name}</strong><small>{money(item.price)}/คืน{unavailable ? '' : ` · ว่าง ${item.available}`}</small>
                {unavailable && <span className="gear-unavailable">อุปกรณ์ไม่ว่างให้เช่า</span>}</div>
              <div className="checkin-stepper">
                <button type="button" className="button secondary" aria-label={'ลด ' + item.name} disabled={!quantity} onClick={() => change(item.code,-1,limit)}>−</button>
                <output aria-live="polite">{quantity}</output>
                <button type="button" className="button secondary" aria-label={'เพิ่ม ' + item.name} disabled={quantity >= limit} onClick={() => change(item.code,1,limit)}>+</button>
                <input type="hidden" name={'add:' + item.code} value={quantity}/>
              </div>
            </li>
          })}
          {!groups[key].length && <li className="muted">ยังไม่มีรายการในหมวดนี้</li>}</ul>)}
        </> : <p className="muted">ยังไม่มีอุปกรณ์ให้เช่าที่เปิดใช้งาน</p>}
        <div className="checkout-line checkout-item-total"><strong>ยอดอุปกรณ์ที่เพิ่มครั้งนี้</strong><strong>{money(extra)}</strong></div>
      </fieldset>
      <label>หมายเหตุ Check-in<textarea name="note" rows={2} maxLength={noteMax} value={note} onChange={event => setNote(event.target.value)}
        placeholder="เช่น ทะเบียนรถ เวลามาถึง"/></label>
      {state?.error && <p className="notice error" role="alert">{state.error}</p>}
      <button className="button" disabled={saving}>{saving ? 'กำลังบันทึก…' : checkedIn ? 'บันทึกการแก้ไข' : 'ยืนยัน Check-in'}</button>
    </ActionForm>
  </div>
}

// One piece of equipment added at check-in, with a two-step remove (ลบ → ยืนยันลบ) so a slip of the finger does nothing.
function AddedLine({item, remove}) {
  const [asking,setAsking] = useState(false)
  return <div className="checkout-line checkin-added-line">
    <span>{item.name} × {item.quantity} <small>({money(item.unit_price)} × {item.nights} คืน)</small></span>
    <span className="checkin-added-actions"><strong>{money(item.amount)}</strong>
      {remove && (asking ? <ActionForm action={remove} className="checkin-added-confirm">
        <input type="hidden" name="item" value={item.id}/>
        <button className="button secondary admin-cancel">ยืนยันลบ</button>
        <button type="button" className="button secondary" onClick={() => setAsking(false)}>ไม่ลบ</button>
      </ActionForm> : <button type="button" className="button secondary" aria-label={'ลบ ' + item.name} onClick={() => setAsking(true)}>ลบ</button>)}
    </span>
  </div>
}
