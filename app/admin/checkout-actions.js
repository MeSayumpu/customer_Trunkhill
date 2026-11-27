'use server'

import { inPlace } from '../../lib/in-place'
import { redirect } from 'next/navigation'
import { isAdmin, isStaff } from '../../lib/auth'
import { today } from '../../lib/camp'
import { database, transaction } from '../../lib/db'
import { maxExtraSatang, checkoutChargeField, checkoutChargeFields, checkoutChargeTotals, checkoutDue, decimalUnits, electricityFormula, electricityFormulaKey, hasUnallocatedCheckoutCharges, maxFreeUnitsMilli, maxRateSatang, savedCheckoutCharges } from '../../lib/checkout-pricing'
import { promptpayId } from '../../lib/promptpay'
import { adminUrl } from './navigation'
import { addonCheckoutAmount } from '../../lib/addon-store'
import { walkInDue } from '../../lib/walk-in'
import { releaseNightsFrom } from '../../lib/checkin-items'
import { checkoutFilters, checkoutLodgingCodes, checkoutOccupancy, checkoutPosition, checkoutSettings } from './checkout-data'

export async function saveCheckoutSettings(_state, form) { return inPlace(async () => {
  if (!(await isAdmin())) redirect('/admin')
  const rate = decimalUnits(form.get('rate'),2,maxRateSatang)
  const freePerGuest = decimalUnits(form.get('freePerGuest'),3,maxFreeUnitsMilli)
  const recipient = String(form.get('promptpay') || '').trim()
  const promptpay = recipient ? promptpayId(recipient) : null
  if (rate === null) return { error:'ระบุค่าไฟต่อหน่วยเป็นตัวเลขตั้งแต่ 0 ถึง 999.99 บาท' }
  if (freePerGuest === null) return { error:'ระบุหน่วยไฟฟรีต่อคนตั้งแต่ 0 ถึง 999.999 หน่วย' }
  if (recipient && !promptpay) return { error:'ระบุเบอร์มือถือพร้อมเพย์ 10 หลัก หรือเลขบัตรประชาชน / เลขผู้เสียภาษี 13 หลัก' }
  await database().execute(
    `INSERT INTO checkout_settings (id,electricity_rate,free_units_per_guest,promptpay) VALUES (1,?,?,?)
     ON DUPLICATE KEY UPDATE electricity_rate=VALUES(electricity_rate),free_units_per_guest=VALUES(free_units_per_guest),
       promptpay=VALUES(promptpay)`,[rate,freePerGuest,promptpay])
  redirect(adminUrl('checkoutSettings',{saved:'checkoutSettings'}))
})}

export async function saveCheckout(id, query, _state, form) { return inPlace(async () => {
  if (!(await isStaff())) redirect('/admin')
  if (typeof id !== 'string' || !/^[A-F0-9]{20}$/.test(id)) return { error:'ไม่พบรายการจอง' }
  const finishing = form.get('intent') === 'complete'
  const version = String(form.get('version'))
  const note = String(form.get('note') || '').trim()
  if (!finishing && note.length > 500) return { error:'หมายเหตุต้องไม่เกิน 500 ตัวอักษร' }
  // Guests who actually stayed (used for the free electricity) and the charge the admin sets for the extra ones.
  const guests = ['adults','children','seniors'].map(name => /^\d{1,3}$/.test(String(form.get(name) ?? '').trim()) ? Number(form.get(name)) : null)
  const guestAmount = decimalUnits(String(form.get('guestAmount') ?? '').trim() || '0',2,maxExtraSatang)
  if (!finishing && (guests.includes(null) || guests[0] + guests[1] + guests[2] < 1)) return { error:'ระบุจำนวนผู้เข้าพักอย่างน้อย 1 คน' }
  if (!finishing && guestAmount === null) return { error:'ค่าผู้เข้าพักเพิ่มไม่ถูกต้อง' }
  // What the admin takes off the bill, for example when a charge came out too high.
  const discount = decimalUnits(String(form.get('discount') ?? '').trim() || '0',2,maxExtraSatang)
  if (!finishing && discount === null) return { error:'ส่วนลดไม่ถูกต้อง' }

  const error = await transaction(async connection => {
    const [[booking]] = await connection.execute(
      `SELECT b.arrival,b.status,${checkoutOccupancy} FROM bookings b WHERE b.id=? FOR UPDATE`,[id])
    if (!booking || booking.status !== 'confirmed') return 'รายการจองนี้ไม่สามารถ Check-out ได้'
    if (booking.arrival > today()) return 'สามารถ Check-out ได้ตั้งแต่วันเช็กอิน'
    const [[checkout]] = await connection.execute('SELECT * FROM booking_checkouts WHERE booking=?',[id])
    // Unpaid equipment: added at check-in, and added by the admin before it to be collected now.
    const [[checkin]] = await connection.execute(`SELECT ci.added_amount + ${addonCheckoutAmount('ci.booking')} + ${walkInDue('ci.booking')} AS added_amount FROM booking_checkins ci WHERE ci.booking=?`,[id])
    if (!checkin) return 'ต้อง Check-in ก่อนจึงจะ Check-out ได้'
    if (checkout?.completed_at) return 'รายการนี้ Check-out แล้ว'
    if (version !== String(checkout?.version ?? 0)) return 'รายการถูกแก้ไขแล้ว กรุณาเปิดใหม่เพื่อตรวจสอบยอดล่าสุด'
    if (finishing) {
      if (!checkout) return 'บันทึกยอดค่าใช้จ่ายก่อนยืนยัน Check-out'
      const [[openAddon]] = await connection.execute("SELECT id FROM booking_addons WHERE booking=? AND status='pending' LIMIT 1",[id])
      if (openAddon) return 'มีรายการเพิ่มอุปกรณ์ของลูกค้ารอตรวจสลิป กรุณาอนุมัติหรือปฏิเสธในหน้ารายการจองก่อน'
      if (checkoutDue({ ...checkout,checkin_amount:checkin.added_amount }) > 0 && form.get('received') !== 'on') return 'ยืนยันว่าได้รับยอดชำระเพิ่มเติมแล้ว'
      await connection.execute('UPDATE booking_checkouts SET completed_at=UTC_TIMESTAMP() WHERE booking=?',[id])
      // Leaving before the departure day: tonight and the nights after it are free to book again (lots, rooms,
      // tents and equipment). On the departure day itself there is nothing left to give back.
      await releaseNightsFrom(connection,id,today())
      // Lets the list of open stays skip this one without reading its check-out.
      await connection.execute('UPDATE booking_checkins SET checked_out=TRUE WHERE booking=?',[id])
      return null
    }

    const codes = await checkoutLodgingCodes(connection,id)
    const keep = form.get('chargeMode') === 'keep'
    if (keep && !hasUnallocatedCheckoutCharges(checkout,codes.length)) return 'กรุณาเปิดรายการใหม่เพื่อตรวจสอบยอด'
    const settings = await checkoutSettings(connection)
    const formula = electricityFormula({ ...booking,...checkout },settings,!keep && form.get('useCurrentFormula') === 'on')
    if (electricityFormulaKey(formula) !== form.get('formula')) return 'สูตรค่าไฟเปลี่ยนแล้ว กรุณาเปิดรายการใหม่เพื่อตรวจสอบยอด'
    // Each lock sends its own guests: they are that lock's free electricity.
    const charges = keep ? savedCheckoutCharges(checkout) : checkoutChargeTotals((codes.length ? codes : ['']).map(code =>
      Object.fromEntries([...checkoutChargeFields,'guests'].map(field => [field,form.get(checkoutChargeField(field,code))]))),formula)
    if (!charges) return 'ตรวจสอบจำนวนคน จำนวนหน่วยไฟและค่าใช้จ่ายรายล็อก รวมถึงยอดรวมของแต่ละประเภท'
    const {units,electricity,damage,other} = charges
    // A discount only lowers what is collected now; it cannot turn the check-out into a refund.
    if (discount > electricity + damage + other + guestAmount + Number(checkin.added_amount) * 100) return 'ส่วนลดมากกว่ายอดที่ต้องชำระเพิ่ม'
    // The booking-wide number is kept as the sum of the locks (a whole-camp stay and kept charges have no per-lock guests).
    const freeGuests = charges.lines?.every(line => line.guests != null)
      ? charges.lines.reduce((sum,line) => sum + line.guests,0) : checkout?.free_guests ?? null
    const lodgingCharges = !keep && codes.length
      ? JSON.stringify(Object.fromEntries(codes.map((code,index) => [code,charges.lines[index]]))) : null
    const recipient = checkout?.promptpay ?? settings.promptpay
    await connection.execute(
      `INSERT INTO booking_checkouts (booking,units_milli,electricity_rate,free_units_per_guest,electricity_amount,damage_amount,other_amount,lodging_charges,note,promptpay,guest_amount,free_guests,discount_amount)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE units_milli=VALUES(units_milli),electricity_rate=VALUES(electricity_rate),guest_amount=VALUES(guest_amount),free_guests=VALUES(free_guests),
       discount_amount=VALUES(discount_amount),
       free_units_per_guest=VALUES(free_units_per_guest),electricity_amount=VALUES(electricity_amount),
       damage_amount=VALUES(damage_amount),other_amount=VALUES(other_amount),lodging_charges=VALUES(lodging_charges),
       note=VALUES(note),promptpay=VALUES(promptpay),version=version+1`,
      [id,units,formula.rate,formula.freePerGuest,electricity,damage,other,lodgingCharges,note,recipient,guestAmount,freeGuests,discount])
    await connection.execute('UPDATE bookings SET adults=?,children=?,seniors=? WHERE id=?',[...guests,id])
    return null
  })
  if (error) return { error }
  // The list keeps the status filter and page the admin was on, also after confirming the check-out.
  const filters = checkoutFilters(query)
  redirect(adminUrl('checkout',{ ...filters,...checkoutPosition(query),view:id,saved:finishing ? 'checkout' : 'checkoutDraft' }))
})}
