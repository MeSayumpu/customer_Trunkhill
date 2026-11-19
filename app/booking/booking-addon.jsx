'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import { readCamp } from '../camp-request'
import { prepareUploads } from '../upload-files'
import { RentalPicker } from '../rental-picker'
import { CampHeader, MobileCampMenu, useCampDetails } from '../camp-navigation'
import { CampLoader } from '../camp-loader'
import { PendingScreen } from '../pending-ui'
import { useConfirm } from '../confirm-dialog'
import { CustomerIcon } from '../customer-icon'
import { displayDate } from '../booking-pickers'
import { useI18n } from '../i18n'
import { addonQuote } from '../../lib/addon-pricing'
import { formatDateTime } from '../../lib/date-format'
import { wholeCampCode } from '../../lib/whole-camp'
import { bookingReceiptFile, canShareReceipt, downloadReceiptFile, receiptDataUrl, receiptSaveMode } from '../booking-receipt-image'
import { useCampOptions } from '../use-camp-options'

// The payment QR as a file, read ahead so a tap can hand it over at once (iPhone shares only while the tap is fresh).
async function readPaymentQr() {
  const response = await fetch('/api/payment/qr',{ cache:'no-store' })
  if (!response.ok) throw new Error('qr')
  const blob = await response.blob(), type = blob.type || 'image/png'
  const extension = type.includes('jpeg') ? 'jpg' : type.includes('webp') ? 'webp' : 'png'
  return new File([blob],'Trunkhill-QR.' + extension,{ type })
}

const hostLabel = (host, t) => host.kind === 'plot' && host.code !== wholeCampCode ? t('ล็อก {code}',{code:host.code}) : t(host.name)

// Adding equipment to a booking already made, the way the booking page rents it: pick a lock or room, choose tents and
// equipment for it in the same rental menu, see the amount (priced like the booking page, tent discount included), then
// confirm. The items are held for the payment window, like a new booking, until the slip is sent.
export function AddonEditor({ booking, phone, onSaved, onClose }) {
  const { t, msg, money } = useI18n()
  const confirm = useConfirm()
  const [options, setOptions] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [retry, setRetry] = useState(0)
  const [host, setHost] = useState('')
  const [picked, setPicked] = useState({})
  const [draft, setDraft] = useState({})
  const request = useRef(null)
  const dialog = useRef(null)
  const { dialogs, ...menuActions } = useCampDetails()
  useEffect(() => { window.scrollTo({ top:0, behavior:'instant' }) },[])
  useEffect(() => {
    let current = true
    setOptions(null); setError('')
    readCamp('/api/camp',{ action:'addonOptions', id:booking.id, phone })
      .then(data => { if (!current) return; setOptions(data); setHost(previous => previous || data.hosts[0]?.code || '') })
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
      setError(e.message)
      // Stock or prices changed: the menu is read again with what is free now.
      if (e.status === 409) setRetry(n => n + 1)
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
          <li>{t('ชำระส่วนที่เพิ่มด้วยการโอนและแนบสลิปภายใน 5 นาที แคมป์จะตรวจสลิปอีกครั้ง')}</li>
          <li>{t('ไม่ใช้สิทธิ์เลื่อนการจอง')}</li>
        </ul>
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
    <MobileCampMenu page="lookup" {...menuActions}/>{dialogs}
  </div>
}

const addonStatus = row => row.status === 'cancelled' ? 'ไม่ผ่านการตรวจ · คืนอุปกรณ์แล้ว' : row.status === 'confirmed' ? 'ยืนยันแล้ว' : row.submitted_at ? 'รอแคมป์ตรวจสลิป' : 'รอชำระเงิน'

// The booking page's list of equipment added later. The payment of one waiting for its slip is shown at the top of the
// page instead (AddonPaymentPanel), since it runs against the clock.
export function BookingAddons({ booking }) {
  const { t, money } = useI18n()
  if (!booking.addons?.length) return null
  return <section className="panel stack" aria-labelledby="booking-addons-title">
    <h2 id="booking-addons-title"><CustomerIcon name="gear"/> {t('อุปกรณ์ที่เพิ่มภายหลัง')}</h2>
    {booking.addons.map(row => <div className="stack" key={row.id}>
      <div className="review-cost"><strong>{formatDateTime(row.created_at)}</strong><span className={'notice' + (row.status === 'cancelled' ? ' error' : '')}>{t(addonStatus(row))}</span></div>
      {row.status === 'cancelled' && row.note && <p className="small notice error">{t(row.note)}</p>}
      {row.items.map((item, index) => <div className="review-cost" key={index}><span>{t(item.name)} × {item.quantity}</span><span>{money(item.amount)}</span></div>)}
      {row.discount_change > 0 && <div className="review-cost"><span>{t('ส่วนลดค่าเช่าเต็นท์')}</span><span>−{money(row.discount_change)}</span></div>}
      {row.discount_change < 0 && <div className="review-cost"><span>{t('ส่วนลดค่าเช่าเต็นท์ลดลง')}</span><span>+{money(-row.discount_change)}</span></div>}
      <div className="review-cost review-total"><strong>{row.source === 'admin' ? t('แคมป์เพิ่มให้') : t('ยอดที่ชำระเพิ่ม')}</strong><strong>{money(row.amount)}</strong></div>
    </div>)}
  </section>
}

// Payment of added equipment, laid out short enough for a phone: amount and time left in one bar, one way to pay at a
// time (QR or account number, like the booking's payment page), then the slip right under it.
export function AddonPaymentPanel({ booking, phone, onChanged }) {
  const waiting = booking.addons?.find(row => row.status === 'pending' && !row.submitted_at)
  if (waiting) return <AddonPayment key={waiting.id} booking={booking} phone={phone} addon={waiting} onChanged={onChanged}/>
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
  return <section className="panel stack addon-payment addon-sent" aria-labelledby="addon-sent-title">
    <span className="payment-check" aria-hidden="true"><CustomerIcon name="check"/></span>
    <h2 id="addon-sent-title">{t('ส่งสลิปยอดที่เพิ่มแล้ว')}</h2>
    <p>{t('แคมป์จะตรวจสอบยอดที่โอนเพิ่ม')} · {money(addon.amount)}</p>
    <p className="small muted addon-payment-items">{addon.items.map(item => t(item.name) + ' × ' + item.quantity).join(' · ')}</p>
    <button type="button" className="button" onClick={save}><CustomerIcon name="download"/> {t('บันทึกรูปหลักฐานการจอง')}</button>
    {message && <p className="small muted" role="status">{t(message)}</p>}
    {showReceipt && receiptUrl && <img className="receipt-preview" src={receiptUrl} alt={t('รูปหลักฐานการจอง')}/>}
  </section>
}

function AddonPayment({ booking, phone, addon, onChanged }) {
  const { t, msg, money } = useI18n()
  const confirm = useConfirm()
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
  return <section className="panel stack addon-payment" aria-labelledby="addon-payment-title">
    {busy && <PendingScreen label="กำลังส่งและตรวจสลิปซ้ำ…"/>}
    <h2 id="addon-payment-title"><CustomerIcon name="receipt"/> {t('ชำระเงินส่วนที่เพิ่ม')}</h2>
    <p className="small muted addon-payment-items">{addon.items.map(item => t(item.name) + ' × ' + item.quantity).join(' · ')}</p>
    <div className="addon-payment-bar">
      <div><span>{t('ยอดที่ต้องโอนเพิ่ม')}</span><strong>{money(addon.amount)}</strong></div>
      {!expired && <div className="addon-payment-clock"><span>{t('เหลือเวลา')}</span><strong>{countdown}</strong></div>}
    </div>
    {expired ? <>
      <p className="notice error">{t('หมดเวลาชำระเงิน ระบบคืนอุปกรณ์ที่กันไว้แล้ว')}</p>
      <button type="button" className="button secondary" onClick={refresh}>{t('โหลดข้อมูลการจองใหม่')}</button>
    </> : <>
      <div className="addon-payment-step"><span className="addon-step-number">1</span><strong>{t('โอนเงิน')}</strong></div>
      {payment?.recipient && bank && <div className="customer-switch" aria-label={t('ช่องทางโอนเงิน')}>
        <button type="button" aria-pressed={method === 'qr'} onClick={() => setMethod('qr')}><CustomerIcon name="qr"/> {t('สแกน QR')}</button>
        <button type="button" aria-pressed={method === 'bank'} onClick={() => setMethod('bank')}><CustomerIcon name="bank"/> {t('โอนเลขบัญชี')}</button>
      </div>}
      {method === 'qr' && payment?.recipient && <div className="addon-payment-qr">
        <a href="/api/payment/qr" target="_blank" rel="noreferrer" aria-label={t('เปิด QR รับเงินขนาดเต็มในแท็บใหม่')}>
          <img loading="lazy" decoding="async" src="/api/payment/qr" alt={t('QR รับเงินของแคมป์ กดเพื่อดูขนาดเต็ม')} width="360" height="360"/></a>
        <div className="stack">
          <span className="small muted">{t('ชื่อบัญชี:')}</span><strong>{payment.recipient}</strong>
          <button type="button" className="button" onClick={saveQr}><CustomerIcon name="download"/> {t('บันทึกรูป QR')}</button>
          <a className="button secondary" href="/api/payment/qr" target="_blank" rel="noreferrer"><CustomerIcon name="expand"/> {t('ขยาย QR')}</a>
        </div>
      </div>}
      {method === 'qr' && payment?.recipient && <p className="small muted">{qrMessage ? t(qrMessage) : t('ใช้มือถือเครื่องเดียว: บันทึกรูป แล้วเลือกรูปจากแอปธนาคารเพื่อสแกน')}</p>}
      {(method === 'bank' || !payment?.recipient) && (bank ? <div className="addon-payment-bank">
        <span>{t(payment.bank_name)}{payment.recipient ? ' · ' + payment.recipient : ''}</span>
        <div><strong>{payment.bank_account}</strong>
          <button type="button" className="button secondary" onClick={copy}><CustomerIcon name="copy"/> {t('คัดลอก')}</button></div>
        {copied && <p role="status" className="small">{t(copied)}</p>}
      </div> : <p className="notice error">{t('แคมป์ยังไม่ได้ตั้งค่า QR รับเงิน')}</p>)}
      <div className="addon-payment-step"><span className="addon-step-number">2</span><strong>{t('แนบสลิปการโอน')}</strong></div>
      <form className="stack" onSubmit={send}>
        <label className="addon-slip-pick">
          <span className="button secondary upload-trigger"><CustomerIcon name="upload"/> {file ? t('เปลี่ยนไฟล์สลิป') : t('เลือกไฟล์สลิป')}</span>
          <span className="small muted">{file ? file.name : t('JPG, PNG, WebP หรือ PDF')}</span>
          <input className="upload-input" type="file" name="slip" accept="image/jpeg,image/png,image/webp,application/pdf" required disabled={busy || !payment?.recipient}
            onChange={event => { setError(''); setFile(event.target.files?.[0] || null) }}/>
        </label>
        {preview && <img className="addon-slip-preview" src={preview} alt={t('ตัวอย่างสลิปที่เลือก')}/>}
        <p className="small muted">{t('ใช้สลิปของยอดที่โอนเพิ่มนี้เท่านั้น ห้ามใช้สลิปเดิมของการจอง')}</p>
        {error && <p className="notice error" role="alert">{msg(error)}</p>}
        <button className="button" disabled={busy || !payment?.recipient || !file}>{t('ส่งสลิปเพื่อตรวจสอบ →')}</button>
      </form>
      <button type="button" className="text-button danger-text addon-payment-cancel" disabled={busy} onClick={cancel}>{t('ยกเลิกการเพิ่มอุปกรณ์')}</button>
    </>}
    {expired && error && <p className="notice error" role="alert">{msg(error)}</p>}
  </section>
}
