'use client'
import { formatDate } from '../lib/date-format'

import { CustomerIcon } from './customer-icon'
import { DogIcon, CatIcon } from './pet-icon'
import { petKinds, petKindLabels } from '../lib/pet-kinds'

import { useMemo, useState } from 'react'
import {useCampOptions} from './use-camp-options'
import {bookingWindowEnd} from '../lib/booking-window'
import { shiftDate } from '../lib/booking-dates'
import { useI18n } from './i18n'
import { guestTypeText, normalizeGuestRate, normalizeGuestTypes } from '../lib/guest-types'

const day = 86400000
const weekdays = ['อา','จ','อ','พ','พฤ','ศ','ส']
// The line under each label (age, and the note for the red * after "ฟรี") comes from the admin: see lib/guest-types.js.
export const guestTypes = [
  ['adults', 'ผู้ใหญ่'],
  ['children', 'เด็ก'],
  ['seniors', 'ผู้สูงอายุ'],
]

export function displayDate(value) {
  if (!value) return 'เลือกวันที่'
  return formatDate(value)
}

// Red days: nights the camp is closed or booked as a whole camp ({closed:[{start,end}],wholeCamp:[night]}, from
// GET /api/camp?blocked=1). Returns night → 'closed' | 'whole'.
export function blockedDays(blocked) {
  const days = new Map()
  for (const night of blocked?.wholeCamp ?? []) days.set(night,'whole')
  for (const {start,end} of blocked?.closed ?? []) for (let night = start; night <= end; night = shiftDate(night,1)) days.set(night,'closed')
  return days
}
// A stay [arrival, departure) that has a red night in it.
export const stayBlocked = (days, arrival, departure) => {
  for (let night = arrival; night && night < departure; night = shiftDate(night,1)) if (days.has(night)) return days.get(night)
  return null
}

export function DatePicker({ dialog, arrival, departure, today, onConfirm, fixedNights, bookingWindow, blocked }) {
  const {t,lang} = useI18n()
  const monthLabel = new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'th-TH-u-ca-gregory', { month: 'long', year: 'numeric', timeZone: 'UTC' })
  const options=useCampOptions()
  const windowReady=Boolean(bookingWindow||options.loaded)
  const last=bookingWindowEnd(today,options.loaded?options.window:bookingWindow||options.window),lastDeparture=shiftDate(last,1)
  const [start, setStart] = useState(arrival)
  const [end, setEnd] = useState(departure)
  const [choosingEnd, setChoosingEnd] = useState(false)
  const [month, setMonth] = useState((arrival || today).slice(0, 7))
  const first = new Date(month + '-01T00:00:00Z')
  const offset = first.getUTCDay()
  const adjacent = delta => new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + delta, 1)).toISOString().slice(0, 7)
  const length = (Date.parse(adjacent(1) + '-01') - first.getTime()) / day
  const nights = (Date.parse(end) - Date.parse(start)) / day
  const red = useMemo(() => blockedDays(blocked),[blocked])
  // While choosing the check-out day: the first red night after check-in can still be the day of leaving (that night is
  // not stayed), but nothing after it.
  const firstRed = useMemo(() => {
    if (!choosingEnd || !start) return null
    for (let night = start, count = 0; count <= 31; night = shiftDate(night,1), count++) if (red.has(night)) return night
    return null
  },[choosingEnd,start,red])
  const redLabel = reason => t(reason === 'whole' ? 'มีผู้เหมาลาน' : 'แคมป์ปิด')
  const monthHasRed = Array.from(red.keys()).some(night => night.startsWith(month))
  const rangeBlocked = start && end && stayBlocked(red,start,end)

  function select(date) {
    if (fixedNights) {
      setStart(date)
      setEnd(shiftDate(date,fixedNights))
    } else if (!choosingEnd || date <= start) {
      setStart(date)
      setEnd('')
      setChoosingEnd(true)
    } else {
      setEnd(date)
      setChoosingEnd(false)
    }
  }

  return <div className="stack picker-content">
    <h2 id="date-title">{t('เลือกวันที่เข้าพัก - วันออก')}</h2>
    <div className="date-preview"><span>{t('วันเข้าพัก')} <strong>{t(displayDate(start))}</strong></span>
      <span>{t('วันออก')} <strong>{t(displayDate(end))}</strong></span>
      <b>{nights > 0 ? t('{n} คืน',{n:nights}) : t('– คืน')}</b></div>
    <div className="month-nav">
      <button className="button secondary" aria-label={t('เดือนก่อน')} disabled={month <= today.slice(0, 7)} onClick={() => setMonth(adjacent(-1))}><CustomerIcon name="previous"/></button>
      <strong>{monthLabel.format(first)}</strong>
      <button className="button secondary" aria-label={t('เดือนถัดไป')} disabled={!windowReady||month>=lastDeparture.slice(0,7)} onClick={() => setMonth(adjacent(1))}><CustomerIcon name="next"/></button>
    </div>
    <div className="calendar-grid weekdays" aria-hidden="true">{weekdays.map(label => <b key={label}>{t(label)}</b>)}</div>
    <div className="calendar-grid">
      {Array.from({ length: offset }, (_, index) => <span key={'blank-' + index} />)}
      {Array.from({ length }, (_, index) => {
        const date = month + '-' + String(index + 1).padStart(2, '0')
        const endpoint = date === start || date === end
        const inRange = date > start && date < end
        const reason = red.get(date)
        // A red day cannot start a stay; while picking check-out, days past the first red night are out of reach.
        const asDeparture = choosingEnd && date > start
        const redBlocks = asDeparture ? firstRed !== null && date > firstRed
          : fixedNights ? Boolean(stayBlocked(red,date,shiftDate(date,fixedNights))) : Boolean(reason)
        return <button key={date} aria-label={displayDate(date) + (reason ? ' · ' + redLabel(reason) : '')} aria-pressed={endpoint}
          title={reason ? redLabel(reason) : undefined} data-blocked={reason || undefined}
          className={endpoint ? 'endpoint' : inRange ? 'in-range' : ''}
          disabled={!windowReady || date < today || date>(choosingEnd?lastDeparture:last) || (fixedNights && shiftDate(date,fixedNights)>lastDeparture) || (choosingEnd && (Date.parse(date) - Date.parse(start)) / day > 30) || redBlocks}
          onClick={() => select(date)}>{index + 1}{endpoint && <small>{date === start ? t('เข้าพัก') : t('ออก')}</small>}</button>
      })}
    </div>
    {monthHasRed && <p className="calendar-legend small"><span className="calendar-legend-red" aria-hidden="true"/>{t('วันที่แคมป์ปิดหรือมีผู้เหมาลาน เลือกเป็นวันเข้าพักไม่ได้')}</p>}
    {!windowReady&&<p role="status">{t(options.error||'กำลังตรวจสอบระยะเปิดรับจอง…')}</p>}
    <p className="small muted" aria-live="polite">{fixedNights ? t('เลือกวันเข้าพักใหม่ ระบบจะคงระยะเวลาเดิม {n} คืน',{n:fixedNights}) :
      choosingEnd ? t('เลือกวันออกภายใน 30 คืน') : t('แตะวันที่เพื่อเริ่มเลือกช่วงเข้าพัก')}</p>
    <div className="picker-actions"><button className="button secondary" onClick={() => dialog.current.close()}>{t('ยกเลิก')}</button>
      <button className="button" disabled={!windowReady || !(nights >= 1 && nights <= 30) || start>last || end>lastDeparture || Boolean(rangeBlocked)} onClick={() => { onConfirm(start, end); dialog.current.close() }}>{t('ยืนยันวันที่')}</button></div>
  </div>
}

const guestMax = 100
// Same limit as lib/camp.js petMax.
export const petMax = 20
// Pets missing a kind: the count is above 0 and neither dog nor cat is ticked (lib/pet-kinds.js checkPetKinds).
export const petKindMissing = guests => (guests.pets || 0) > 0 && !(guests.petKinds || []).length

// Pets row of the guest pickers: "dog" and "cat" ticks (both may be ticked) and one count for all the pets. Ticking a
// kind with no pets counted makes it 1; a count of 0 clears the ticks. Free, and not part of the guest total.
// value = { pets, petKinds }; onChange gets the same shape.
export function PetRow({ value, onChange, note }) {
  const {t} = useI18n()
  const pets = value.pets || 0, kinds = value.petKinds || []
  const setCount = number => {
    const count = Math.max(0,Math.min(petMax,number))
    onChange({ pets:count, petKinds:count ? kinds : [] })
  }
  const toggle = kind => {
    const next = petKinds.filter(item => item === kind ? !kinds.includes(kind) : kinds.includes(item))
    onChange({ pets:next.length && !pets ? 1 : pets, petKinds:next })
  }
  return <div className="guest-row guest-row-pets">
    <div className="guest-description">
      <div className="guest-type-label"><strong>{t('สัตว์เลี้ยง')}</strong><span className="free-guest-badge">{t('ฟรี')}</span></div>
      <div className="pet-kind-picks" role="group" aria-label={t('ชนิดสัตว์เลี้ยง')}>
        {petKinds.map(kind => <label key={kind} className="pet-kind-pick" title={t(petKindLabels[kind])}>
          <input type="checkbox" checked={kinds.includes(kind)} onChange={() => toggle(kind)}/>
          {kind === 'dog' ? <DogIcon/> : <CatIcon/>}<span className="sr-only">{t(petKindLabels[kind])}</span>
        </label>)}
      </div>
      {note && <small>{t(note)}</small>}
    </div>
    <div className="guest-counter">
      <button type="button" aria-label={t('ลดจำนวนสัตว์เลี้ยง')} disabled={!pets} onClick={() => setCount(pets - 1)}><CustomerIcon name="minus"/></button>
      <GuestCountInput value={pets} label={t('สัตว์เลี้ยง')} max={petMax} onChange={setCount}/>
      <button type="button" aria-label={t('เพิ่มจำนวนสัตว์เลี้ยง')} disabled={pets >= petMax} onClick={() => setCount(pets + 1)}><CustomerIcon name="plus"/></button>
      <span>{t('ตัว')}</span>
    </div>
    {pets > 0 && !kinds.length && <p className="notice error pet-kind-warning" role="alert">{t('เลือกว่าสัตว์เลี้ยงเป็นสุนัขหรือแมว')}</p>}
  </div>
}

// Typed guest count: digits only, no leading zero, 1–100. Clearing the field means none (0).
function GuestCountInput({value,label,onChange,max = guestMax}) {
  const {t} = useI18n()
  const [draft,setDraft] = useState(null)
  const shown = draft ?? String(value)
  return <input className="guest-count-input" type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="off" enterKeyHint="done"
    aria-label={t('จำนวน{label}',{label})} value={shown} maxLength={3}
    onFocus={event => event.currentTarget.select()}
    onChange={event => {
      const digits = event.target.value.replace(/[^0-9]/g,'').replace(/^0+/,'').slice(0,3)
      const number = Math.min(guestMax,max,Number(digits || 0))
      setDraft(digits ? String(number) : '')
      onChange(number)
    }}
    onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }}
    onBlur={() => setDraft(null)}/>
}

// maxTotal (whole-camp bookings): adults + children + seniors together may not exceed it.
export function GuestPicker({ guests, setGuests, settings, rates = [], dialog, wholeCamp = false, guestInfo, guestRate, maxTotal }) {
  const {t,money,lang} = useI18n()
  const totalCount = guests.adults + guests.children + guests.seniors
  const room = key => maxTotal > 0 ? Math.max(0,maxTotal - (totalCount - guests[key])) : guestMax
  const info = normalizeGuestTypes(guestInfo)
  const detail = key => guestTypeText(info[key],'detail',lang,t)
  const note = key => guestTypeText(info[key],'note',lang,t)
  // The admin's own lines for the rate box (plots only); auto = the system's rate text is shown as well.
  const rate = normalizeGuestRate(guestRate)
  const ownLines = wholeCamp ? [] : rate.lines
  const showAuto = wholeCamp || rate.auto || !ownLines.length
  const hasWeekdayRates = rates.length ? rates.some(rate => rate.personTiers?.length) : settings?.hasWeekdayRates
  function rateRange(field) {
    const values = rates.length ? rates.map(rate => rate[field]) : [settings[field]]
    const low = Math.min(...values)
    const high = Math.max(...values)
    return low === high ? money(low) : money(low) + '–' + money(high)
  }
  function adjust(key, amount) {
    setGuests(previous => ({ ...previous, [key]: Math.max(0, Math.min(guestMax, amount > 0 ? Math.max(previous[key],room(key)) : guestMax, previous[key] + amount)) }))
  }
  // Plots: seniors are free only when an adult comes along; children need an adult or a senior with them.
  const seniorsPay = !wholeCamp && guests.adults === 0 && guests.seniors > 0
  const free = key => key !== 'adults' && !(key === 'seniors' && seniorsPay)
  const childrenAlone = !wholeCamp && guests.adults + guests.seniors === 0 && guests.children > 0
  return <div className="stack picker-content">
    <h2 id="guest-title">{t('เลือกจำนวนผู้เข้าพัก')}</h2>
    {guestTypes.map(([key, label]) => <div className="guest-row" key={key}>
      <div className="guest-description"><div className="guest-type-label"><strong>{t(label)}</strong>{free(key) && <span className="free-guest-badge">{t('ฟรี')}{note(key) && <span className="free-guest-mark" aria-hidden="true">*</span>}</span>}</div>
        {detail(key) && <small>{detail(key)}</small>}
        {free(key) && note(key) && <small className="guest-type-note"><span className="free-guest-mark">*</span> {note(key)}</small>}</div>
      <div className="guest-counter">
        <button aria-label={t('ลดจำนวน{label}',{label:t(label)})} disabled={guests[key] === 0} onClick={() => adjust(key, -1)}><CustomerIcon name="minus"/></button>
        <GuestCountInput value={guests[key]} label={t(label)} max={room(key)} onChange={number => setGuests(previous => ({...previous,[key]:number}))}/>
        <button aria-label={t('เพิ่มจำนวน{label}',{label:t(label)})} disabled={guests[key] >= Math.min(guestMax,room(key))} onClick={() => adjust(key, 1)}><CustomerIcon name="plus"/></button>
        <span>{t('คน')}</span>
      </div>
    </div>)}
    {/* Booked plots with pets show a dog / cat on the map. */}
    <PetRow value={guests} onChange={pet => setGuests(previous => ({ ...previous, ...pet }))}/>
    <div className="guest-rate"><strong>{t('อัตราค่าเข้าพัก')}</strong>
      {showAuto && (wholeCamp ? <b>{t('ราคาเหมาลานตามจำนวนผู้ใหญ่และคืนที่เข้าพัก เด็กและผู้สูงอายุไม่นับรวม')}</b> : settings?.mode === 'person' ? hasWeekdayRates
        ? <b>{t('ราคาขึ้นอยู่กับวันเข้าพักและจำนวนผู้ใหญ่ต่อล็อก ดูยอดรวมได้ที่หน้าตรวจสอบการจอง')}</b> : <b>
        {t('1 คนต่อล็อก {price} / คืน',{price:rateRange('solo_person_price')})}<br/>
        {t('2 คนขึ้นไปต่อล็อก {price} / คน / คืน',{price:rateRange('person_price')})}
      </b> : <b>{settings ? t('คิดราคาตามล็อก') : t('รอตรวจสอบราคา')}</b>)}
      {maxTotal > 0 && <b>{t('เหมาลานรับผู้เข้าพักได้สูงสุด {n} คน รวมผู้ใหญ่ เด็ก และผู้สูงอายุ',{n:maxTotal})}</b>}
      {ownLines.map((line,index) => <b className="guest-rate-line" key={index}>{lang === 'en' && line.en ? line.en : t(line.th)}</b>)}</div>
    {childrenAlone && <p className="notice error" role="alert">{t('การจองล็อกต้องมีผู้ใหญ่หรือผู้สูงอายุอย่างน้อย 1 คน')}</p>}
    <div className="picker-actions"><button className="button" disabled={petKindMissing(guests)} onClick={() => dialog.current.close()}>{t('เสร็จสิ้น')}</button></div>
  </div>
}
