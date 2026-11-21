'use client'

import { useMemo, useState } from 'react'
import { ActionForm, useInPlaceActionState } from '../pending-ui'
import { money } from '../../lib/pricing'
import { addonQuote } from '../../lib/addon-pricing'
import { AdminIcon } from './admin-icon'

const gearTabs = [['tent','เต็นท์/ทาร์ป'],['gear','อุปกรณ์']]
const itemMax = 99

// Lets the admin add rental equipment to a booking before check-in, the way the booking page adds it: each item goes
// with one of the booking's locks or rooms, is charged for every night of the stay, and the tent discount is worked out
// again (lib/addon-pricing.js). The amount shown is the amount the server charges; it is collected at check-out or
// marked as already paid.
export function AdminAddonForm({ action, options }) {
  const [state, save, saving] = useInPlaceActionState(action,null)
  const [requestKey] = useState(() => crypto.randomUUID())
  const [host, setHost] = useState(options.hosts[0]?.code || '')
  const [picked, setPicked] = useState({})
  const [pay, setPay] = useState('checkout')
  const [note, setNote] = useState('')
  const rows = options.gear.map(code => options.catalog[code])
  const groups = { tent:rows.filter(row => row.is_tent), gear:rows.filter(row => !row.is_tent) }
  const [tab, setTab] = useState(groups.tent.length ? 'tent' : 'gear')
  const additions = Object.entries(picked).flatMap(([lock,items]) =>
    Object.entries(items).filter(([,quantity]) => quantity > 0).map(([code,quantity]) => ({ host:lock, code, quantity })))
  const quote = useMemo(() => addonQuote({ ...options, additions, booking:options.pricing }),[options,JSON.stringify(additions)])
  const pickedOf = code => additions.filter(row => row.code === code).reduce((sum,row) => sum + row.quantity,0)
  const hostName = code => options.hosts.find(row => row.code === code)?.name || code
  function change(code, step) {
    const row = options.catalog[code]
    setPicked(previous => {
      const mine = previous[host]?.[code] || 0
      const others = pickedOf(code) - mine
      const next = Math.max(0,Math.min(mine + step,row.available - others,itemMax))
      return { ...previous, [host]:{ ...previous[host], [code]:next } }
    })
  }

  return <ActionForm action={save} className="stack checkout-item checkout-charge-group">
    <h3>เพิ่มอุปกรณ์ล่วงหน้า (ก่อน Check-in)</h3>
    <p className="small muted">คิดราคาแบบเดียวกับหน้าจอง: ราคาต่อคืน × {options.pricing.nights} คืน และคำนวณส่วนลดเต็นท์ใหม่ · สต๊อกถูกกันไว้ทันทีที่บันทึก</p>
    <input type="hidden" name="requestKey" value={requestKey}/>
    <input type="hidden" name="items" value={JSON.stringify(additions)}/>
    <input type="hidden" name="expectedAmount" value={quote.amount}/>
    <label>เพิ่มให้ล็อก / ห้อง
      <select value={host} onChange={event => setHost(event.target.value)}>
        {options.hosts.map(row => <option key={row.code} value={row.code}>{row.name}</option>)}
      </select></label>
    <div className="checkin-tabs" role="group" aria-label="ประเภทอุปกรณ์">
      {gearTabs.map(([key,label]) => {
        const count = groups[key].reduce((sum,row) => sum + (picked[host]?.[row.code] || 0),0)
        return <button type="button" key={key} aria-pressed={tab === key} onClick={() => setTab(key)}>
          {label}{count > 0 && <span className="checkin-tab-count" aria-label={'เลือกไว้ ' + count}>{count}</span>}</button>
      })}
    </div>
    {gearTabs.map(([key]) => <ul className="checkin-gear" key={key} hidden={tab !== key}>{groups[key].map(row => {
      const quantity = picked[host]?.[row.code] || 0
      const left = row.available - pickedOf(row.code)
      // None free on the stay's nights (or all of it already picked for the other locks): greyed out and labelled.
      const unavailable = row.available <= 0 || (left <= 0 && !quantity)
      return <li key={row.code} data-picked={quantity > 0 || undefined} data-unavailable={unavailable || undefined}>
        <div><strong>{row.name}</strong><small>{money(row.price)}/คืน{unavailable ? '' : ` · ว่าง ${left}`}</small>
          {unavailable && <span className="gear-unavailable">อุปกรณ์ไม่ว่างให้เช่า</span>}</div>
        <div className="checkin-stepper">
          <button type="button" className="button secondary" aria-label={'ลด ' + row.name} disabled={!quantity} onClick={() => change(row.code,-1)}>−</button>
          <output aria-live="polite">{quantity}</output>
          <button type="button" className="button secondary" aria-label={'เพิ่ม ' + row.name} disabled={left <= 0 || quantity >= itemMax} onClick={() => change(row.code,1)}>+</button>
        </div>
      </li>
    })}
    {!groups[key].length && <li className="muted">ยังไม่มีรายการในหมวดนี้</li>}</ul>)}
    {quote.items.length > 0 && <section className="stack" aria-label="สรุปอุปกรณ์ที่จะเพิ่ม">
      {quote.items.map(row => <div className="checkout-line" key={row.host + row.code}>
        <span>{hostName(row.host)} · {row.name} × {row.quantity}</span><strong>{money(row.amount)}</strong></div>)}
      {quote.discountChange !== 0 && <div className="checkout-line"><span>{quote.discountChange > 0 ? 'ส่วนลดเต็นท์เพิ่มขึ้น' : 'ส่วนลดเต็นท์ลดลง'}</span>
        <strong>{quote.discountChange > 0 ? '−' : '+'}{money(Math.abs(quote.discountChange))}</strong></div>}
      <div className="checkout-line checkout-item-total"><strong>ยอดที่เพิ่มขึ้น</strong><strong>{money(quote.amount)}</strong></div>
    </section>}
    <fieldset className="stack">
      <legend>การรับเงิน</legend>
      <label className="checkbox"><input type="radio" name="pay" value="checkout" checked={pay === 'checkout'} onChange={() => setPay('checkout')}/>เก็บเงินพร้อมบิล Check-out</label>
      <label className="checkbox"><input type="radio" name="pay" value="paid" checked={pay === 'paid'} onChange={() => setPay('paid')}/>ลูกค้าชำระแล้ว (เช่น โอนมาทางแชท)</label>
    </fieldset>
    <label>หมายเหตุ<textarea name="note" rows={2} maxLength={500} value={note} onChange={event => setNote(event.target.value)} placeholder="เช่น ลูกค้าโทรมาขอเพิ่ม"/></label>
    {state?.error && <p className="notice error" role="alert">{state.error}</p>}
    <button className="button" disabled={saving || !quote.items.length}><AdminIcon name="save"/>{saving ? 'กำลังบันทึก…' : 'บันทึกการเพิ่มอุปกรณ์'}</button>
  </ActionForm>
}
