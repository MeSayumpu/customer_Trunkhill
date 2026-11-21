'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import { readCamp } from '../camp-request'
import { prepareUploads } from '../upload-files'
import { RentalPicker } from '../rental-picker'
import { CampHeader, MobileCampMenu, useCampDetails } from '../camp-navigation'
import { CampLoader } from '../camp-loader'
import { PendingScreen } from '../pending-ui'
import { UnavailableDialog } from '../unavailable-dialog'
import { useConfirm } from '../confirm-dialog'
import { CustomerIcon } from '../customer-icon'
import { displayDate } from '../booking-pickers'
import { useI18n } from '../i18n'
import { addonQuote } from '../../lib/addon-pricing'
import { formatDateTime } from '../../lib/date-format'
import { wholeCampCode } from '../../lib/whole-camp'
import { bookingReceiptFile, canShareReceipt, downloadReceiptFile, receiptDataUrl, receiptSaveMode } from '../booking-receipt-image'
import { useCampOptions } from '../use-camp-options'
import { PageHero } from '../page-hero'
import { PagedItems } from '../paged-items'
import { stayNights } from '../../lib/booking-dates'

// The payment QR as a file, read ahead so a tap can hand it over at once (iPhone shares only while the tap is fresh).
async function readPaymentQr() {
  const response = await fetch('/api/payment/qr',{ cache:'no-store' })
  if (!response.ok) throw new Error('qr')
  const blob = await response.blob(), type = blob.type || 'image/png'
  const extension = type.includes('jpeg') ? 'jpg' : type.includes('webp') ? 'webp' : 'png'
  return new File([blob],'Trunkhill-QR.' + extension,{ type })
}

// Equipment whose payment page was closed or left before the slip was sent: the addition is cancelled at once (its
// equipment free for others) and what was picked is kept here, in localStorage so a later tab has it too, until the
// customer opens "add equipment" for that booking again and finds it picked.
const addonLeftKey = 'trunkhill-addon-left'
const addonLeftMaxAge = 24 * 3600 * 1000
function keepLeftAddon(bookingId, items) {
  try { localStorage.setItem(addonLeftKey,JSON.stringify({ booking:bookingId, at:Date.now(),
    items:items.map(({ host, code, quantity }) => ({ host, code, quantity })) })) } catch {}
}
export function leftAddon(bookingId) {
  try {
    const left = JSON.parse(localStorage.getItem(addonLeftKey))
    if (!left || Date.now() - left.at > addonLeftMaxAge) { localStorage.removeItem(addonLeftKey); return null }
    return left.booking === bookingId && Array.isArray(left.items) ? left.items : null
  } catch { return null }
}
function clearLeftAddon() {
  try { localStorage.removeItem(addonLeftKey) } catch {}
}

const hostLabel = (host, t) => host.kind === 'plot' && host.code !== wholeCampCode ? t('ล็อก {code}',{code:host.code}) : t(host.name)

// Adding equipment to a booking already made, the way the booking page rents it: pick a lock or room, choose tents and
// equipment for it in the same rental menu, see the amount (priced like the booking page, tent discount included), then
// confirm. The items are held for the payment window, like a new booking, until the slip is sent.
export function AddonEditor({ booking, phone, onSaved, onClose }) {
  const { t, msg, money } = useI18n()
  const { paymentMinutes } = useCampOptions()
  const confirm = useConfirm()
  const [options, setOptions] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [retry, setRetry] = useState(0)
  const [host, setHost] = useState('')
  const [picked, setPicked] = useState({})
  const [draft, setDraft] = useState({})
  const [unavailable, setUnavailable] = useState(null)
  // 'all' or 'short' when equipment picked before leaving the payment page was put back (some no longer free).
  const [restored, setRestored] = useState('')
  const request = useRef(null)
  const dialog = useRef(null)
  const { dialogs, ...menuActions } = useCampDetails()
  useEffect(() => { window.scrollTo({ top:0, behavior:'instant' }) },[])
  useEffect(() => {
    let current = true
    setOptions(null); setError('')
    readCamp('/api/camp',{ action:'addonOptions', id:booking.id, phone })
      .then(data => {
        if (!current) return
        setOptions(data); setHost(previous => previous || data.hosts[0]?.code || '')
        // Picked before the payment page was left: back in the menu, cut to what is free now.
        const left = leftAddon(booking.id)
        if (!left) return
        clearLeftAddon()
        const free = Object.fromEntries(data.gear.map(code => [code,data.catalog[code].available]))
        const hosts = new Set(data.hosts.map(row => row.code))
        const restored = {}
        let short = false
        for (const { host:lock, code, quantity } of left) {
          if (!hosts.has(lock) || !(code in free)) { short = true; continue }
          const kept = Math.min(quantity,free[code])
          if (kept < quantity) short = true
          free[code] -= kept
          if (kept > 0) restored[lock] = { ...restored[lock], [code]:(restored[lock]?.[code] || 0) + kept }
        }
        setPicked(restored)
        setRestored(short ? 'short' : 'all')
      })
      .catch(e => { if (current) setError(e.message) })
    return () => { current = false }
  },[booking.id,phone,retry])
  const additions = Object.entries(picked).flatMap(([lock, items]) =>
    Object.entries(items).filter(([, quantity]) => quantity > 0).map(([code, quantity]) => ({ host:lock, code, quantity })))
  const key = JSON.stringify(additions)
  const quote = useMemo(() => options ? addonQuote({ ...options, additions, booking:options.pricing }) : null,[options,key])
  const pickedElsewhere = code => additions.filter(row => row.code === code && row.host !== host).reduce((sum, row) => sum + row.quantity,0)
  // The rental menu counts what is still free after what this booking already picked for its other locks.
  const rows = options ? options.gear.map(code => options.catalog[code])
    .map(row => ({ ...row, available:Math.max(0,row.available - pickedElsewhere(row.code)) })) : []
  const hostRow = options?.hosts.find(row => row.code === host)
  function openPicker(code) {
    setHost(code)
    setDraft({ ...picked[code] })
    dialog.current.showModal()
  }
  async function discard() {
    if (additions.length && !(await confirm({ title:'ออกโดยไม่บันทึก?', message:'อุปกรณ์ที่เลือกไว้จะไม่ถูกเพิ่ม การจองเดิมจะไม่เปลี่ยนแปลง',
      confirmLabel:'ทิ้งรายการที่เลือก', cancelLabel:'เลือกต่อ' }))) return
    onClose()
  }
  // The menu read again with what is free now, keeping the page and any message on it as they are.
  async function reloadOptions() {
    try { setOptions(await readCamp('/api/camp',{ action:'addonOptions', id:booking.id, phone })) } catch {}
  }
  // Someone else took some of the picked equipment first (or the camp stopped renting it): the same "not free" dialog as
  // the booking page lists everything picked and marks what cannot be added. Nothing was held or charged.
  function showUnavailable(list) {
    const failed = new Map(list.map(item => [item.code,item]))
    const note = item => !item ? t('ยังว่าง') : item.closed ? t('ปิดให้เช่าแล้ว')
      : item.left > 0 ? t('เหลือ {left} ต้องการ {wanted}',{left:item.left,wanted:item.wanted}) : t('ไม่ว่างแล้ว')
    setUnavailable({ left:Object.fromEntries(list.map(item => [item.code,item.left])), rows:additions.map(row => ({
      code:row.host + ':' + row.code,
      label:t(options.catalog[row.code]?.name || row.code) + ' × ' + row.quantity + ' · ' + hostLabel(options.hosts.find(item => item.code === row.host) || { code:row.host, name:row.host },t),
      ok:!failed.has(row.code), note:note(failed.get(row.code)),
    })) })
  }
  // Back to the menu: what is still free stays picked, and equipment that ran short is cut down to what is left.
  function chooseAgain() {
    const left = { ...unavailable?.left }
    setPicked(Object.fromEntries(Object.entries(picked).map(([lock, items]) => [lock,Object.fromEntries(
      Object.entries(items).map(([code, quantity]) => {
        if (!(code in left)) return [code,quantity]
        const kept = Math.min(quantity,left[code])
        left[code] -= kept
        return [code,kept]
      }))])))
    setUnavailable(null)
  }
  async function save() {
    if (!quote?.items.length || busy) return
    const payload = { id:booking.id, phone, items:additions, expectedAmount:quote.amount }
    const fingerprint = JSON.stringify(payload)
    if (request.current?.fingerprint !== fingerprint) request.current = { fingerprint, key:crypto.randomUUID() }
    setBusy(true); setError('')
    try {
      onSaved(await readCamp('/api/camp',{ ...payload, action:'createAddon', requestKey:request.current.key }))
      request.current = null
    } catch (e) {
      if (e.unavailable?.length) showUnavailable(e.unavailable)
      else setError(e.message)
      // Stock or prices changed: the menu is read again with what is free now.
      if (e.status === 409) await reloadOptions()
    } finally { setBusy(false) }
  }

  return <div className="camp-home flow-page booking-editor-page">
    {busy && <PendingScreen label="กำลังตรวจสต๊อกและกันอุปกรณ์…"/>}
    <CampHeader lookup onCampInfo={menuActions.onCampInfo} onZoneDetails={menuActions.onZoneDetails}/>
    <main className="camp-shell stack flow-shell">
      <section className="panel stack"><h1>{t('เพิ่มอุปกรณ์ให้การจองนี้')}</h1>
        <ul className="booking-edit-rules">
          <li>{t('รหัสเดิม')} <strong>{booking.reference || booking.id}</strong> · {displayDate(booking.arrival)} – {displayDate(booking.departure)}</li>
          <li>{t('คิดราคาเหมือนตอนจอง: ราคาต่อคืน × ทุกคืนที่พัก และคำนวณส่วนลดเต็นท์ให้ใหม่')}</li>
          <li>{t('ชำระส่วนที่เพิ่มด้วยการโอนและแนบสลิปภายใน {n} นาที แคมป์จะตรวจสลิปอีกครั้ง',{n:paymentMinutes})}</li>
          <li>{t('ใช้สิทธิ์เปลี่ยนแปลง 1 ครั้ง (ใช้แล้ว {used}/{limit} ครั้ง) ได้คืนถ้ายกเลิกหรือไม่ผ่านการตรวจ',{used:booking.changes_used??booking.reschedule_count,limit:booking.reschedule_limit??3})}</li>
        </ul>
        {restored && <p className="notice" role="status">{t(restored === 'all'
          ? 'นำอุปกรณ์ที่เลือกไว้ครั้งก่อนกลับมาแล้ว ตรวจสอบแล้วกดยืนยันเพื่อชำระเงินอีกครั้ง'
          : 'นำอุปกรณ์ที่เลือกไว้ครั้งก่อนกลับมาแล้ว บางรายการไม่ว่างแล้วจึงถูกตัดออก ตรวจสอบแล้วกดยืนยันเพื่อชำระเงินอีกครั้ง')}</p>}
        <button type="button" className="button secondary danger-text" disabled={busy} onClick={discard}><CustomerIcon name="back"/>{t('กลับโดยไม่บันทึก')}</button>
      </section>
      {!options ? <section className="panel stack">
        {error ? <><p className="notice error" role="alert">{msg(error)}</p>
          <button type="button" className="button secondary" onClick={() => setRetry(n => n + 1)}>{t('ตรวจสอบอีกครั้ง')}</button></>
          : <CampLoader label={t('กำลังตรวจสต๊อกอุปกรณ์…')}/>}
      </section> : <>
        <section className="panel stack" aria-labelledby="addon-hosts-title"><h2 id="addon-hosts-title">{t('เลือกล็อกหรือห้องที่จะเพิ่มอุปกรณ์')}</h2>
          {options.hosts.map(row => {
            // Under each lock: what was already booked with it, then what is being added now.
            const booked = options.rentals.filter(rental => rental.host === row.code)
            const adding = options.gear.filter(code => picked[row.code]?.[code] > 0)
            return <div className="addon-host" key={row.code}>
              <div className="review-cost"><strong>{hostLabel(row,t)}</strong>
                <button type="button" className="button secondary" disabled={busy} onClick={() => openPicker(row.code)}><CustomerIcon name="gear"/>{t('เลือกอุปกรณ์')}</button></div>
              {(booked.length > 0 || adding.length > 0) && <ul className="addon-host-items">
                {booked.map(rental => <li key={'old' + rental.code}><span className="addon-tag">{t('เดิม')}</span><span>{t(options.catalog[rental.code]?.name || rental.code)} × {rental.quantity}</span></li>)}
                {adding.map(code => <li key={'new' + code} className="addon-new"><span className="addon-tag">{t('เพิ่ม')}</span><span>{t(options.catalog[code].name)} × {picked[row.code][code]}</span></li>)}
              </ul>}
            </div>
          })}
          {/* Equipment of older bookings that was not tied to a lock. */}
          {(() => {
            const loose = options.lines.filter(line => line.kind === 'gear').map(line => ({ ...line,
              quantity:line.quantity - options.rentals.filter(rental => rental.code === line.code).reduce((sum, rental) => sum + rental.quantity,0) }))
              .filter(line => line.quantity > 0)
            return loose.length > 0 && <div className="addon-host"><strong>{t('อุปกรณ์เดิมที่ไม่ระบุล็อก')}</strong>
              <ul className="addon-host-items">{loose.map(line => <li key={line.code}><span className="addon-tag">{t('เดิม')}</span><span>{t(line.name)} × {line.quantity}</span></li>)}</ul></div>
          })()}
        </section>
        <section className="panel stack" aria-live="polite"><h2>{t('สรุปอุปกรณ์ที่เพิ่ม')}</h2>
          {!quote.items.length && <p className="muted">{t('ยังไม่ได้เลือกอุปกรณ์')}</p>}
          {quote.items.map(row => <div className="review-cost" key={row.host + row.code}>
            <span>{t(row.name)} × {row.quantity} <small>· {hostLabel(options.hosts.find(item => item.code === row.host),t)}</small></span><span>{money(row.amount)}</span></div>)}
          {quote.discountChange > 0 && <div className="review-cost"><span>{t('ส่วนลดค่าเช่าเต็นท์')}</span><strong>−{money(quote.discountChange)}</strong></div>}
          {quote.discountChange < 0 && <div className="review-cost"><span>{t('ส่วนลดค่าเช่าเต็นท์ลดลง')}</span><strong>+{money(-quote.discountChange)}</strong></div>}
          <div className="review-cost"><span>{t('ยอดจองเดิม')}</span><span>{money(booking.total)}</span></div>
          <div className="review-cost review-total"><strong>{t('ยอดที่ต้องชำระเพิ่ม')}</strong><strong>{money(quote.amount)}</strong></div>
          {error && <p className="notice error" role="alert">{msg(error)}</p>}
          <button type="button" className="button" disabled={busy || !quote.items.length} onClick={save}>
            {quote.amount > 0 ? t('ยืนยันและไปชำระเงิน {amount}',{amount:money(quote.amount)}) : t('ยืนยันเพิ่มอุปกรณ์')}</button>
        </section>
      </>}
    </main>
    <RentalPicker dialog={dialog} rows={rows} draft={draft} setDraft={setDraft} hostName={hostRow ? hostLabel(hostRow,t) : ''}
      onConfirm={quantities => { setPicked(previous => ({ ...previous, [host]:quantities })); setError('') }}/>
    <UnavailableDialog rows={unavailable?.rows ?? null} onBack={chooseAgain} title={t('เพิ่มอุปกรณ์ไม่ได้ มีรายการที่ไม่ว่างแล้ว')}
      message={t('ระหว่างที่เลือก มีผู้อื่นจองอุปกรณ์บางรายการไปก่อน ระบบยังไม่ได้เพิ่มรายการใด และการจองเดิมไม่เปลี่ยนแปลง กรุณากลับไปเลือกใหม่')}/>
    <MobileCampMenu page="lookup" {...menuActions}/>{dialogs}
  </div>
}

const addonStatus = row => row.status === 'cancelled' ? 'ไม่ผ่านการตรวจ · คืนอุปกรณ์แล้ว' : row.status === 'confirmed' ? 'ยืนยันแล้ว' : row.submitted_at ? 'รอแคมป์ตรวจสลิป' : 'รอชำระเงิน'
const addonTone = row => row.status === 'cancelled' ? 'cancelled' : row.status === 'confirmed' ? 'confirmed' : 'waiting'
// How the money of an addition is settled: the customer's own slip, or what the admin chose when adding it.
const addonPaid = row => row.source !== 'admin' ? 'ยอดที่ชำระเพิ่ม' : row.pay === 'checkout' ? 'ชำระที่แคมป์ตอน Check-out' : 'แคมป์รับเงินแล้ว'

// The booking page's list of equipment added later. One still waiting for its slip takes the whole page instead
// (AddonPayment), since it runs against the clock.
export function BookingAddons({ booking }) {
  const { t, money } = useI18n()
  if (!booking.addons?.length) return null
  return <section className="panel stack" aria-labelledby="booking-addons-title">
    <h2 id="booking-addons-title"><CustomerIcon name="gear"/> {t('อุปกรณ์ที่เพิ่มภายหลัง')}</h2>
    <ol className="addon-history">
      {booking.addons.map(row => <li className={'addon-entry addon-entry-' + addonTone(row)} key={row.id}>
        <div className="addon-entry-head">
          <span className="addon-chip"><CustomerIcon name={{ cancelled:'close', confirmed:'check', waiting:'clock' }[addonTone(row)]}/>{t(addonStatus(row))}</span>
          <small className="muted">{formatDateTime(row.created_at)} · {t(row.source === 'admin' ? 'แคมป์เพิ่มให้' : 'เพิ่มโดยผู้จอง')}</small>
        </div>
        {row.status === 'cancelled' && row.note && <p className="small notice error">{t(row.note)}</p>}
        {(row.items.length > 0 || row.discount_change !== 0) && <div className="addon-entry-items">
          {row.items.map((item, index) => <div className="review-cost" key={index}><span>{t(item.name)} × {item.quantity}</span><span>{money(item.amount)}</span></div>)}
          {row.discount_change > 0 && <div className="review-cost"><span>{t('ส่วนลดค่าเช่าเต็นท์')}</span><span>−{money(row.discount_change)}</span></div>}
          {row.discount_change < 0 && <div className="review-cost"><span>{t('ส่วนลดค่าเช่าเต็นท์ลดลง')}</span><span>+{money(-row.discount_change)}</span></div>}
        </div>}
        <div className="addon-entry-total"><span>{t(addonPaid(row))}</span><strong>{money(row.amount)}</strong></div>
      </li>)}
    </ol>
  </section>
}

// Added equipment waiting for its slip: the booking page gives way to AddonPayment, a page of its own.
export const waitingAddon = booking => booking?.addons?.find(row => row.status === 'pending' && !row.submitted_at)

// Once its slip is sent, the addition shows at the top of the booking page with its proof image.
export function AddonSentPanel({ booking }) {
  const sent = booking.addons?.find(row => row.status === 'pending' && row.submitted_at)
  return sent ? <AddonSent key={sent.id} booking={booking} addon={sent}/> : null
}

// Lines of the proof image: what was booked before, then the added items tagged "เพิ่ม" (and the change in tent discount
// they made). The booking's lines already include the added quantities, so those are taken back off the earlier rows.
// The image shows 6 rows: when there are more, earlier rows give way so the added ones are always on it.
const proofRows = 6
function proofItems(lines, addon) {
  const added = new Map()
  for (const item of addon.items) added.set(item.code,{ quantity:(added.get(item.code)?.quantity || 0) + item.quantity, amount:(added.get(item.code)?.amount || 0) + item.amount })
  const before = lines.map(line => {
    const extra = added.get(line.code)
    return extra ? { ...line, quantity:line.quantity - extra.quantity, amount:line.amount - extra.amount } : line
  }).filter(line => line.quantity > 0)
  const extra = [
    ...addon.items.map(item => ({ name:item.name, quantity:item.quantity, amount:item.amount, added:true })),
    ...(addon.discount_change ? [{ name:addon.discount_change > 0 ? 'ส่วนลดค่าเช่าเต็นท์' : 'ส่วนลดค่าเช่าเต็นท์ลดลง', amount:-addon.discount_change, added:true }] : []),
  ]
  const room = Math.max(0,proofRows - extra.length)
  return [...before.slice(0,room),...extra,...before.slice(room)]
}

// After the slip of added equipment is sent: the same proof image as the booking's payment page, now with the added
// items and the new total, saved the same way on each device (see receiptSaveMode).
function AddonSent({ booking, addon }) {
  const { contacts } = useCampOptions()
  const i18n = { ...useI18n(), phone:contacts.tel }
  const { t, money } = i18n
  const [receipt, setReceipt] = useState(null)
  const [receiptUrl, setReceiptUrl] = useState('')
  const [showReceipt, setShowReceipt] = useState(false)
  const [message, setMessage] = useState('')
  // Lines already hold the added items; the camp has not checked the extra slip yet, so the proof says so.
  const proof = { ...booking, items:proofItems(booking.lines,addon), status:'pending' }
  const key = 'trunkhill-addon-receipt-' + addon.id
  useEffect(() => {
    let current = true
    bookingReceiptFile(proof,i18n).then(file => {
      if (!current) return
      setReceipt(file)
      // Same as the booking's payment page: in-app browsers get the image to press, computers a download once.
      if (receiptSaveMode() === 'inapp') { setShowReceipt(true); setMessage('แอปนี้อาจไม่ให้ดาวน์โหลด กดค้างที่รูปด้านล่างแล้วเลือกบันทึกรูป หรือแคปหน้าจอ'); return }
      let done = false
      try { done = !!sessionStorage.getItem(key) } catch {}
      if (!done && !matchMedia('(pointer:coarse)').matches) {
        downloadReceiptFile(file)
        try { sessionStorage.setItem(key,'1') } catch {}
      }
    }).catch(() => {})
    return () => { current = false }
  },[addon.id])
  useEffect(() => {
    if (!receipt) return
    let current = true
    receiptDataUrl(receipt).then(url => { if (current) setReceiptUrl(url) },() => {})
    return () => { current = false }
  },[receipt])
  async function save() {
    const mode = receiptSaveMode()
    const fallback = text => { setShowReceipt(true); setMessage(text) }
    let file
    try { file = receipt || await bookingReceiptFile(proof,i18n); if (!receipt) setReceipt(file) }
    catch { fallback('สร้างรูปไม่สำเร็จ กรุณาแคปหน้าจอนี้เก็บไว้เป็นหลักฐานแทน'); return }
    if (mode === 'inapp') { fallback('แอปนี้อาจไม่ให้ดาวน์โหลด กดค้างที่รูปด้านล่างแล้วเลือกบันทึกรูป หรือแคปหน้าจอ'); return }
    if (mode === 'share' && canShareReceipt(file)) {
      try { await navigator.share({ files:[file] }); setMessage(''); return }
      catch (error) {
        if (error?.name === 'AbortError') return
        fallback('แตะปุ่มอีกครั้งเพื่อบันทึก หรือกดค้างที่รูปด้านล่างแล้วเลือกบันทึกลงในรูปภาพ'); return
      }
    }
    try { downloadReceiptFile(file) } catch {}
    if (matchMedia('(pointer:coarse)').matches) fallback('บันทึกรูปลงเครื่องแล้ว (ดูในแอปรูปภาพหรือโฟลเดอร์ดาวน์โหลด) หากไม่พบ กดค้างที่รูปด้านล่างแล้วเลือกบันทึกรูป')
    else setMessage('')
  }
  // Not settled yet: shown as waiting (clock, warm colours), with what it holds back until the camp has checked it.
  return <section className="panel addon-sent" aria-labelledby="addon-sent-title">
    <span className="addon-sent-icon" aria-hidden="true"><CustomerIcon name="clock"/></span>
    <div className="addon-sent-body">
      <h2 id="addon-sent-title">{t('ส่งสลิปยอดที่เพิ่มแล้ว · รอแคมป์ตรวจสอบ')}</h2>
      <div className="addon-sent-amount"><span>{t('ยอดที่โอนเพิ่ม')}</span><strong>{money(addon.amount)}</strong></div>
      <p className="small addon-sent-items">{addon.items.map(item => t(item.name) + ' × ' + item.quantity).join(' · ')}</p>
      <p className="small muted">{t('ระหว่างรอ ยังเพิ่มอุปกรณ์หรือเลื่อนการจองไม่ได้ เมื่อแคมป์ตรวจแล้ว สถานะจะเปลี่ยนในหน้านี้')}</p>
      <button type="button" className="button secondary" onClick={save}><CustomerIcon name="download"/> {t('บันทึกรูปหลักฐานการจอง')}</button>
      {message && <p className="small muted" role="status">{t(message)}</p>}
      {showReceipt && receiptUrl && <img className="receipt-preview" src={receiptUrl} alt={t('รูปหลักฐานการจอง')}/>}
    </div>
  </section>
}

// Payment of added equipment, laid out like the booking's payment page (app/payment/payment-screen.jsx): the summary
// on one side, the way to pay, time left and the slip on the other.
export function AddonPayment({ booking, phone, addon, onChanged }) {
  const { t, msg, money } = useI18n()
  const confirm = useConfirm()
  const { dialogs, ...menuActions } = useCampDetails()
  useEffect(() => { window.scrollTo({ top:0, behavior:'instant' }) },[])
  const payment = booking.addon_payment
  const [deadline] = useState(() => Date.now() + addon.remaining * 1000)
  const [seconds, setSeconds] = useState(addon.remaining)
  const [method, setMethod] = useState(payment?.recipient ? 'qr' : 'bank')
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState('')
  useEffect(() => {
    const update = () => setSeconds(Math.max(0,Math.ceil((deadline - Date.now()) / 1000)))
    update()
    const timer = setInterval(update,250)
    return () => clearInterval(timer)
  },[deadline])
  useEffect(() => {
    if (!file || !file.type.startsWith('image/')) { setPreview(''); return }
    const url = URL.createObjectURL(file); setPreview(url); return () => URL.revokeObjectURL(url)
  },[file])
  const expired = seconds === 0
  // Closing the tab, reloading, or going to another page before the slip is sent cancels the addition at once, like the
  // booking's payment page (app/payment/payment-screen.jsx), and keeps what was picked for "add equipment" next time.
  // Switching to the bank app, minimising or locking the phone does not unload the page, so the hold stays.
  const holding = useRef(false)
  holding.current = !busy && !expired && addon.status === 'pending' && !addon.submitted_at
  const leavePage = useRef(null)
  leavePage.current = () => {
    if (!holding.current) return
    holding.current = false
    keepLeftAddon(booking.id,addon.items)
    fetch('/api/camp',{ method:'POST', keepalive:true, headers:{ 'Content-Type':'application/json' },
      body:JSON.stringify({ action:'cancelAddon', id:booking.id, phone, addon:addon.id }) }).catch(() => {})
  }
  useEffect(() => {
    const path = location.pathname
    const hide = () => leavePage.current()
    // Back here from the browser's memory after leaving: the addition is gone, show the search again.
    const show = event => { if (event.persisted && !holding.current) location.reload() }
    addEventListener('pagehide',hide)
    addEventListener('pageshow',show)
    return () => {
      removeEventListener('pagehide',hide)
      removeEventListener('pageshow',show)
      // Left through the site's own links; not when the slip was sent or the addition cancelled here (same page).
      if (location.pathname !== path) leavePage.current()
    }
  },[])
  const countdown = String(Math.floor(seconds / 60)).padStart(2,'0') + ':' + String(seconds % 60).padStart(2,'0')
  const bank = payment?.bank_name && payment?.bank_account
  // Saving the QR to scan it from the bank app on the same phone, the same way as the booking's payment page.
  const [qrFile, setQrFile] = useState(null)
  const [qrMessage, setQrMessage] = useState('')
  const showsQr = Boolean(payment?.recipient && !expired)
  useEffect(() => {
    if (!showsQr || qrFile) return
    let current = true
    readPaymentQr().then(file => { if (current) setQrFile(file) },() => {})
    return () => { current = false }
  },[showsQr,qrFile])
  async function saveQr() {
    const mode = receiptSaveMode()
    if (mode === 'inapp') { setQrMessage('แอปนี้อาจไม่ให้ดาวน์โหลด กดค้างที่รูป QR ด้านบนแล้วเลือกบันทึกรูป หรือแคปหน้าจอ'); return }
    let file = qrFile
    if (!file) {
      try { file = await readPaymentQr(); setQrFile(file) }
      catch { setQrMessage('โหลดรูป QR ไม่สำเร็จ กดค้างที่รูป QR ด้านบนแล้วเลือกบันทึกรูป หรือแคปหน้าจอ'); return }
    }
    if (mode === 'share' && canShareReceipt(file)) {
      try { await navigator.share({ files:[file] }); setQrMessage(''); return }
      catch (error) {
        if (error?.name === 'AbortError') return
        setQrMessage('แตะปุ่มอีกครั้งเพื่อบันทึก หรือกดค้างที่รูป QR ด้านบนแล้วเลือกบันทึกลงในรูปภาพ'); return
      }
    }
    try { downloadReceiptFile(file) } catch {}
    setQrMessage(matchMedia('(pointer:coarse)').matches ? 'บันทึกรูป QR ลงเครื่องแล้ว (ดูในแอปรูปภาพหรือโฟลเดอร์ดาวน์โหลด) หากไม่พบ กดค้างที่รูป QR ด้านบนแล้วเลือกบันทึกรูป' : '')
  }
  async function send(event) {
    event.preventDefault()
    if (busy || expired) return
    const form = new FormData(event.currentTarget)
    setBusy(true); setError('')
    try {
      await prepareUploads(form,{ addon:addon.id, phone })
      onChanged(await readCamp('/api/camp',{ action:'submitAddonSlip', id:booking.id, phone, addon:addon.id, slip:form.get('slip') }))
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  async function cancel() {
    if (busy || !(await confirm({ title:'ยกเลิกการเพิ่มอุปกรณ์?', message:'อุปกรณ์ที่กันไว้จะถูกคืนทันที หากโอนเงินแล้ว กรุณาส่งสลิปหรือติดต่อแคมป์แทน',
      confirmLabel:'ยกเลิกการเพิ่มอุปกรณ์', cancelLabel:'ชำระเงินต่อ' }))) return
    setBusy(true); setError('')
    try { onChanged(await readCamp('/api/camp',{ action:'cancelAddon', id:booking.id, phone, addon:addon.id })) }
    catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  async function refresh() {
    try { onChanged(await readCamp('/api/camp',{ action:'lookup', id:booking.id, phone })) } catch (e) { setError(e.message) }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(payment.bank_account); setCopied('คัดลอกเลขบัญชีแล้ว') }
    catch { setCopied('คัดลอกอัตโนมัติไม่ได้ กรุณากดค้างที่เลขบัญชีเพื่อเลือกและคัดลอก') }
  }
  const code = booking.reference || booking.id
  // The booking's total already holds the added amount (lib/addon-store.js applyAddon).
  const before = booking.total - addon.amount
  return <div className="camp-home customer-compact payment-home">
    {busy && <PendingScreen label="กำลังส่งและตรวจสลิปซ้ำ…"/>}
    <CampHeader lookup onCampInfo={menuActions.onCampInfo} onZoneDetails={menuActions.onZoneDetails}/>
    <PageHero aria-hidden="true"/>
    <main className="camp-shell payment-shell">
      <h1 className="payment-title">{t('ชำระเงินส่วนที่เพิ่ม')}</h1>
      <div className="payment-grid">
        <section className="panel stack payment-card payment-summary-card">
          <h2>{t('สรุปการจอง')}</h2>
          <div className="notice"><small>{t('เลขอ้างอิง')}</small><br/><strong>{code}</strong></div>
          <div className="review-cost"><span>{t('วันเข้าพัก')}</span><strong>{displayDate(booking.arrival)}</strong></div>
          <div className="review-cost"><span>{t('วันออก')}</span><strong>{displayDate(booking.departure)} · {t('{n} คืน',{n:stayNights(booking.arrival,booking.departure)})}</strong></div>
          <p>{t('ผู้ใหญ่')} {booking.adults} · {t('เด็ก')} {booking.children} · {t('ผู้สูงอายุ')} {booking.seniors}</p>
          <h3>{t('สรุปอุปกรณ์ที่เพิ่ม')}</h3>
          <PagedItems items={addon.items} size={3} label={t('สรุปอุปกรณ์ที่เพิ่ม')}>{page => page.map((item, index) =>
            <div className="review-cost" key={index}><span>{t(item.name)} × {item.quantity}</span><span>{money(item.amount)}</span></div>)}</PagedItems>
          {addon.discount_change > 0 && <div className="review-cost"><span>{t('ส่วนลดค่าเช่าเต็นท์')}</span><strong>−{money(addon.discount_change)}</strong></div>}
          {addon.discount_change < 0 && <div className="review-cost"><span>{t('ส่วนลดค่าเช่าเต็นท์ลดลง')}</span><strong>+{money(-addon.discount_change)}</strong></div>}
          <div className="review-cost review-lodging-subtotal"><span>{t('ยอดจองเดิม')}</span><span>{money(before)}</span></div>
          <div className="review-total review-cost"><strong>{t('ยอดที่ต้องชำระเพิ่ม')}</strong><strong>{money(addon.amount)}</strong></div>
          <p className="small muted">{t('หลังส่งสลิป แคมป์จะตรวจสอบการชำระเงินก่อนยืนยันรายการ')}</p>
        </section>
        <section className="panel stack payment-card payment-method-card">
          <h2>{t('วิธีการชำระเงิน')}</h2>
          {!expired && <div className="customer-switch" aria-label={t('ช่องทางโอนเงิน')}>
            <button type="button" aria-pressed={method === 'qr'} onClick={() => setMethod('qr')}><CustomerIcon name="qr"/> {t('สแกน QR')}</button>
            <button type="button" aria-pressed={method === 'bank'} onClick={() => setMethod('bank')}><CustomerIcon name="bank"/> {t('โอนเลขบัญชี')}</button>
          </div>}
          {!expired && method === 'bank' && <section className="notice stack" aria-label={t('โอนผ่านบัญชีธนาคาร')}>
            <strong>{t('โอนผ่านบัญชีธนาคาร')}</strong><div className="payment-amount"><span>{t('ยอดที่ต้องโอนเพิ่ม')}</span><strong>{money(addon.amount)}</strong></div>
            {bank ? <>
              <p>{t('ธนาคาร:')} <strong>{t(payment.bank_name)}</strong></p>
              {payment.recipient && <p>{t('ชื่อบัญชี:')} <strong>{t(payment.recipient)}</strong></p>}
              <label>{t('เลขบัญชี')}<input readOnly value={payment.bank_account} aria-label={t('เลขบัญชีธนาคาร')} onFocus={event => event.target.select()} style={{fontSize:'1.25rem',fontWeight:700,letterSpacing:'.06em',width:'100%'}}/></label>
              <button type="button" className="button secondary" onClick={copy}><CustomerIcon name="copy"/> {t('คัดลอกเลขบัญชี')}</button>
              <p role="status" className="small">{t(copied)}</p>
              <p>{t('โอนยอด {amount} และตรวจชื่อผู้รับในแอปธนาคารก่อนยืนยัน จากนั้นแนบสลิปด้านล่าง',{amount:money(addon.amount)})}</p>
            </> : <p>{t('แคมป์ยังไม่ได้ระบุบัญชีธนาคาร กรุณาติดต่อแคมป์เพื่อขอข้อมูลก่อนโอน')}</p>}
          </section>}
          {!expired && payment?.recipient && method === 'qr' && <div className="payment-qr">
            <div className="payment-amount"><span>{t('ยอดที่ต้องโอนเพิ่ม')}</span><strong>{money(addon.amount)}</strong></div><div className="payment-qr-heading"><span>{t('สแกน QR เพื่อโอนเงิน')}</span><strong>{payment.recipient}</strong></div>
            <a className="payment-qr-image" href="/api/payment/qr" target="_blank" rel="noreferrer" aria-label={t('เปิด QR รับเงินขนาดเต็มในแท็บใหม่')}>
              <img loading="lazy" decoding="async" src="/api/payment/qr" alt={t('QR รับเงินของแคมป์ กดเพื่อดูขนาดเต็ม')} width="360" height="360"/>
            </a>
            <div className="payment-qr-actions">
              <a className="button secondary" href="/api/payment/qr" target="_blank" rel="noreferrer"><CustomerIcon name="expand"/> {t('ขยาย QR')}</a>
              <button type="button" className="button secondary" onClick={saveQr}><CustomerIcon name="download"/> {t('บันทึกรูป QR')}</button>
            </div>
            {qrMessage && <p role="status" className="small muted">{t(qrMessage)}</p>}
            <p className="small muted">{t('ใช้มือถือเครื่องเดียว: บันทึกรูป แล้วเลือกรูปจากแอปธนาคารเพื่อสแกน')}</p>
          </div>}
          {!payment?.recipient && !expired && <p className="notice error">{t('แคมป์ยังไม่ได้ตั้งค่า QR รับเงิน')}</p>}

          {expired ? <p className="notice error payment-cancelled"><CustomerIcon name="cry"/>{t('หมดเวลาชำระเงิน ระบบคืนอุปกรณ์ที่กันไว้แล้ว')}</p>
            : <p className="payment-timer">{t('กรุณาชำระและส่งสลิปภายใน')} <strong>{countdown}</strong></p>}
          {!expired && <form className="stack" onSubmit={send}>
            <label className="payment-upload">{t('แนบสลิปการโอน')}
              <span className="small muted">{t('JPG, PNG, WebP หรือ PDF · ใช้พื้นที่จัดเก็บร่วมกับระบบ')}</span>
              <span className="button secondary upload-trigger"><CustomerIcon name="upload"/> {file ? t('เปลี่ยนไฟล์สลิป') : t('เลือกไฟล์สลิป')}</span>
              {file && <span className="upload-filename">{file.name}</span>}
              <input className="upload-input" type="file" name="slip" accept="image/jpeg,image/png,image/webp,application/pdf" required disabled={busy || !payment?.recipient}
                onChange={event => { setError(''); setFile(event.target.files?.[0] || null) }}/>
            </label>
            {preview && <img loading="lazy" decoding="async" className="slip-preview" src={preview} alt={t('ตัวอย่างสลิปที่เลือก')}/>}
            {file?.type === 'application/pdf' && <p className="notice"><CustomerIcon name="receipt"/> {t('เลือกไฟล์ PDF แล้ว: {name}',{name:file.name})}</p>}
            <p className="small muted">{t('ใช้สลิปของยอดที่โอนเพิ่มนี้เท่านั้น ห้ามใช้สลิปเดิมของการจอง')}</p>
            <button className="button" disabled={busy || !payment?.recipient}>{busy ? t('กำลังตรวจสลิป…') : t('ส่งสลิปเพื่อตรวจสอบ →')}</button>
          </form>}
          {error && <p className="notice error" role="alert">{msg(error)}</p>}
          <details className="notice">
            <summary>{t('มีปัญหาในการชำระเงิน?')}</summary>
            <div className="stack">
              <p><strong>{t('ใช้มือถือเครื่องเดียว:')}</strong> {t('บันทึกรูป QR แล้วเลือกรูปในแอปธนาคาร หรือเลือกโอนด้วยเลขบัญชี')}</p>
              <p><strong>{t('ยอดหรือชื่อผู้รับไม่ตรง:')}</strong> {t('อย่าเพิ่งยืนยันโอน ให้ตรวจยอดจองและข้อมูลรับเงิน หากยังไม่ตรงให้ติดต่อแคมป์')}</p>
              <p><strong>{t('โอนแล้วแต่ส่งสลิปไม่ได้ / หมดเวลา:')}</strong> {t('อย่าโอนซ้ำหรือจองใหม่เพื่อชำระซ้ำ เก็บสลิปและรหัสจอง {code} แล้วติดต่อแคมป์',{code})}</p>
              <p><strong>{t('โอนขาด โอนเกิน หรือโอนซ้ำ:')}</strong> {t('เก็บหลักฐานทุกรายการแล้วติดต่อแคมป์เพื่อตรวจยอดก่อนชำระเพิ่ม')}</p>
              <button type="button" className="button secondary" onClick={menuActions.onCampInfo}>{t('ดูข้อมูลติดต่อแคมป์')}</button>
            </div>
          </details>
          {expired && <button type="button" className="button secondary" onClick={refresh}>{t('โหลดข้อมูลการจองใหม่')}</button>}
        </section>
      </div>
      {!expired && <div className="payment-cancel-area">
        <button className="button secondary danger-text" type="button" disabled={busy} onClick={cancel}>
          <CustomerIcon name="remove"/>{t('ยกเลิกการเพิ่มอุปกรณ์')}
        </button>
      </div>}
    </main>
    <MobileCampMenu page="lookup" {...menuActions}/>{dialogs}
  </div>
}
