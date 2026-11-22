'use client'
// The customer camp map styles are scoped under .customer-ui, so the admin's own styles are not touched.
import '../customer-ui.css'
import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { ActionForm, useInPlaceActionState } from '../pending-ui'
import { I18nProvider } from '../i18n'
import { TentList, TentMap } from '../tent-map'
import { readCamp } from '../camp-request'
import { money, stayPricing } from '../../lib/pricing'
import { shiftDate } from '../../lib/booking-dates'
import { formatDate } from '../../lib/date-format'
import { wholeCampCode } from '../../lib/whole-camp'
import { DateField } from './date-field'
import { MediaUpload } from './media-upload'
import { AdminIcon } from './admin-icon'
import { PetKindFields } from './pet-kind-fields'

const guestFields = [['adults','ผู้ใหญ่'],['children','เด็ก'],['seniors','ผู้สูงอายุ'],['pets','สัตว์เลี้ยง']]
const payments = [['cash','เงินสด','รับเงินสดที่เคาน์เตอร์แล้ว'],['transfer','โอน','แนบสลิปได้ (ไม่บังคับ)'],['checkout','เก็บตอน Check-out','ยอดจองรวมไปในบิล Check-out']]

// Booking for guests who walked in (lib/walk-in.js): dates (today by default), plots on the camp map, guests and pets,
// rental equipment set up on each plot, the guest's name (phone optional), how they pay, and check-in straight away.
// Prices come from the same catalog and pricing as the booking page; the server works them out again before saving.
export function WalkInForm({ action, today }) {
  const [state, save, saving] = useInPlaceActionState(action, null)
  // With a slip the form uploads it first and sends afterwards, outside the form's own transition: start one here so
  // the action state (errors, "saving") still follows.
  const [, startSave] = useTransition()
  const [arrival, setArrival] = useState(today)
  const [departure, setDeparture] = useState(shiftDate(today,1))
  const [catalog, setCatalog] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [plots, setPlots] = useState([])
  const [host, setHost] = useState('')
  const [rentals, setRentals] = useState({})
  const [guests, setGuests] = useState({ adults:2, children:0, seniors:0, pets:0 })
  const [kinds, setKinds] = useState([])
  const [pay, setPay] = useState('cash')
  const [checkin, setCheckin] = useState(true)
  const request = useRef(null)

  const nights = Math.round((Date.parse(departure) - Date.parse(arrival)) / 86400000)
  const datesValid = arrival >= today && nights >= 1 && nights <= 30
  useEffect(() => {
    if (!datesValid) return
    const controller = new AbortController()
    setCatalog(null); setLoadError(''); setPlots([]); setRentals({}); setHost('')
    readCamp('/api/camp?' + new URLSearchParams({ arrival, departure }), null, controller.signal)
      .then(data => { if (!controller.signal.aborted) setCatalog(data) })
      .catch(error => { if (!controller.signal.aborted) setLoadError(error.message) })
    return () => controller.abort()
  }, [arrival, departure, datesValid])

  const rows = useMemo(() => (catalog?.inventory ?? []).filter(row => row.kind === 'plot' && row.code !== wholeCampCode), [catalog])
  const gear = useMemo(() => (catalog?.inventory ?? []).filter(row => row.kind === 'gear'), [catalog])
  const counts = Object.fromEntries(plots.map(code => [code,1]))
  const rentalLines = plots.flatMap(code => Object.entries(rentals[code] || {}).filter(([,quantity]) => quantity > 0)
    .map(([item,quantity]) => ({ host:code, code:item, quantity })))
  const gearTotal = code => rentalLines.filter(line => line.code === code).reduce((sum, line) => sum + line.quantity, 0)
  const selected = [...rows.filter(row => plots.includes(row.code)).map(row => ({ ...row, quantity:1 })),
    ...gear.filter(row => gearTotal(row.code) > 0).map(row => ({ ...row, quantity:gearTotal(row.code) }))]
  const pricing = catalog && plots.length ? stayPricing(selected, catalog.settings, guests.adults, catalog.rates, null, guests.seniors, rentalLines) : null
  const blocked = catalog?.wholeCampBooked ? 'ช่วงวันที่เลือกมีผู้เหมาลานแล้ว กรุณาเลือกวันใหม่' : loadError
  const people = guests.adults + guests.children + guests.seniors
  const canCheckin = arrival === today

  function pickPlot(row, value) {
    setPlots(previous => value ? [...previous, row.code] : previous.filter(code => code !== row.code))
    if (value) setHost(row.code)
    else {
      setRentals(({ [row.code]:removed, ...rest }) => rest)
      setHost(current => current === row.code ? plots.find(code => code !== row.code) || '' : current)
    }
  }
  function changeGear(item, step) {
    if (!host) return
    setRentals(previous => {
      const current = previous[host]?.[item.code] || 0
      const left = Number(item.available) - gearTotal(item.code)
      const next = Math.max(0, current + (step > 0 ? Math.min(step,left) : step))
      return { ...previous, [host]:{ ...previous[host], [item.code]:next } }
    })
  }

  const payload = pricing && {
    arrival, departure, adults:guests.adults, children:guests.children, seniors:guests.seniors, pets:guests.pets, petKinds:guests.pets ? kinds : [],
    items:selected.map(({ code, quantity }) => ({ code, quantity })), expectedTotal:pricing.total,
    ...(rentalLines.length ? { rentalLines } : {}),
  }
  // One request key per distinct booking, so a double tap or a resend saves it once.
  const fingerprint = JSON.stringify(payload)
  if (payload && request.current?.fingerprint !== fingerprint) request.current = { fingerprint, key:crypto.randomUUID() }

  return <ActionForm action={data => startSave(() => save(data))} className="stack walk-in">
    <fieldset className="checkout-item checkout-charge-group stack">
      <legend>วันที่เข้าพัก</legend>
      <div className="checkout-inputs walk-in-dates">
        <label>วันเข้าพัก<DateField defaultValue={arrival} min={today} required onValue={value => {
          setArrival(value)
          if (value && departure <= value) setDeparture(shiftDate(value,1))
        }}/></label>
        <label>วันออก<DateField defaultValue={departure} min={shiftDate(arrival,1)} required onValue={setDeparture}/></label>
      </div>
      <p className="small muted">{datesValid ? `${nights} คืน · ${formatDate(arrival)} – ${formatDate(departure)}` : 'เลือกวันเข้าพักตั้งแต่วันนี้ และพักได้ 1–30 คืน'}</p>
    </fieldset>

    <fieldset className="checkout-item checkout-charge-group stack">
      <legend>ผู้เข้าพัก</legend>
      <div className="checkout-inputs checkin-guests">
        {guestFields.map(([key,label]) => <label key={key}>{label}
          <input type="number" min="0" max={key === 'pets' ? 20 : 100} step="1" inputMode="numeric" value={guests[key]}
            onChange={event => {
              const value = Math.max(0,Math.min(key === 'pets' ? 20 : 100,Math.floor(Number(event.target.value) || 0)))
              setGuests(previous => ({ ...previous, [key]:value }))
              if (key === 'pets' && !value) setKinds([])
            }}/></label>)}
      </div>
      <PetKindFields kinds={kinds} pets={guests.pets} onChange={next => {
        setKinds(next)
        if (next.length && !guests.pets) setGuests(previous => ({ ...previous, pets:1 }))
      }}/>
      <p className="small muted">ราคาคิดเหมือนหน้าจองของลูกค้า · สัตว์เลี้ยงไม่มีค่าใช้จ่าย</p>
    </fieldset>

    <fieldset className="checkout-item checkout-charge-group stack">
      <legend>เลือกล็อก</legend>
      {blocked ? <p className="notice error">{blocked}</p> : !catalog ? <p className="muted">{datesValid ? 'กำลังตรวจสอบล็อกว่าง…' : 'เลือกวันที่ก่อน'}</p> : <>
        <p className="small muted">แตะล็อกที่ว่างบนผังเพื่อเลือก เลือกได้หลายล็อก · ล็อกที่มีเครื่องหมายอุ้งเท้ามีสัตว์เลี้ยง</p>
        <div className="customer-ui plot-move-map">
          <I18nProvider lang="th">
            {rows.some(row => row.map_x != null || row.map_shape)
              ? <TentMap rows={rows} counts={counts} ready busy={saving} onSelect={pickPlot} mapVersion={catalog.settings.map_version} label="เลือกล็อกบนผัง"/>
              : <TentList rows={rows} counts={counts} ready busy={saving} onSelect={pickPlot}/>}
          </I18nProvider>
        </div>
        <p className="notice" role="status">{plots.length ? 'เลือกแล้ว: ' + plots.join(', ') : 'ยังไม่ได้เลือกล็อก'}</p>
      </>}
    </fieldset>

    {plots.length > 0 && gear.length > 0 && <fieldset className="checkout-item checkout-charge-group stack">
      <legend>อุปกรณ์ให้เช่า (ไม่บังคับ)</legend>
      {plots.length > 1 && <div className="checkin-tabs" role="group" aria-label="อุปกรณ์สำหรับล็อก">
        {plots.map(code => <button type="button" key={code} aria-pressed={host === code} onClick={() => setHost(code)}>ล็อก {code}</button>)}
      </div>}
      <ul className="checkin-gear">{gear.map(item => {
        const quantity = rentals[host]?.[item.code] || 0
        const left = Number(item.available) - gearTotal(item.code)
        return <li key={item.code} data-picked={quantity > 0 || undefined} data-unavailable={Number(item.available) <= 0 || undefined}>
          <div><strong>{item.name}</strong><small>{money(item.price)}/คืน · ว่าง {Math.max(0,left)}</small></div>
          <div className="checkin-stepper">
            <button type="button" className="button secondary" aria-label={'ลด ' + item.name} disabled={!quantity} onClick={() => changeGear(item,-1)}>−</button>
            <output aria-live="polite">{quantity}</output>
            <button type="button" className="button secondary" aria-label={'เพิ่ม ' + item.name} disabled={left <= 0} onClick={() => changeGear(item,1)}>+</button>
          </div>
        </li>
      })}</ul>
    </fieldset>}

    <fieldset className="checkout-item checkout-charge-group stack">
      <legend>ลูกค้าและการชำระเงิน</legend>
      <div className="checkout-inputs walk-in-guest">
        <label>ชื่อลูกค้า<input name="guest" required maxLength={120} autoComplete="off"/></label>
        <label>เบอร์โทร (ไม่บังคับ)<input name="phone" type="tel" inputMode="tel" maxLength={20} autoComplete="off"/></label>
      </div>
      <div className="walk-in-pay" role="radiogroup" aria-label="วิธีรับเงิน">
        {payments.map(([value,label,detail]) => <label key={value} className="check-row">
          <input type="radio" name="pay" value={value} checked={pay === value} onChange={() => setPay(value)}/>
          <span><strong>{label}</strong> · {detail}</span></label>)}
      </div>
      {pay === 'transfer' && <MediaUpload name="slip"/>}
      <label className="check-row"><input type="checkbox" name="checkin" checked={canCheckin && checkin} disabled={!canCheckin}
        onChange={event => setCheckin(event.target.checked)}/>
        <span><strong>Check-in ทันที</strong> · {canCheckin ? 'ลูกค้ามาถึงแล้ว บันทึกเวลา Check-in ตอนนี้' : 'Check-in ทันทีได้เฉพาะเมื่อเข้าพักวันนี้'}</span></label>
    </fieldset>

    <input type="hidden" name="booking" value={payload ? JSON.stringify({ ...payload, requestKey:request.current.key }) : ''}/>
    {pricing && <dl className="checkout-totals walk-in-total">
      {pricing.discount > 0 && <div className="checkout-discount"><dt>ส่วนลดค่าเช่าเต็นท์</dt><dd>−{money(pricing.discount)}</dd></div>}
      <div className="checkout-balance"><dt>ยอดจอง{pay === 'checkout' ? ' (เก็บตอน Check-out)' : ''}</dt><dd>{money(pricing.total)}</dd></div>
    </dl>}
    {state?.error && <p className="notice error" role="alert">{state.error}</p>}
    <button className="button" disabled={saving || !payload || !people}>
      <AdminIcon name="add"/>{saving ? 'กำลังบันทึก…' : pricing ? `ยืนยันจองหน้างาน ${money(pricing.total)}` : 'ยืนยันจองหน้างาน'}</button>
  </ActionForm>
}
