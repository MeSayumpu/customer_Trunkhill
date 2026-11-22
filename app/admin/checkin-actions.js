'use server'

import { inPlace } from '../../lib/in-place'
import { redirect } from 'next/navigation'
import { isStaff, sessionRole } from '../../lib/auth'
import { revalidatePath } from 'next/cache'
import { CampError, petMax, today } from '../../lib/camp'
import { checkPetKinds } from '../../lib/pet-kinds'
import { movePlot } from '../../lib/plot-move'
import { transaction } from '../../lib/db'
import { adminUrl } from './navigation'
import { removeCheckinItem } from '../../lib/checkin-items'
import { releaseExpiredAddons } from '../../lib/addon-store'
import { checkinAdded, checkinFilters, checkinGear, checkinGuestMax, checkinItemMax, checkinNights, checkinNoteMax, checkinPosition } from './checkin-data'

const whole = (value, max) => {
  const text = String(value ?? '').trim()
  return /^\d{1,4}$/.test(text) && Number(text) <= max ? Number(text) : null
}

// Check-in, or a later change to it before check-out: the guests who actually came, a note, and extra rental equipment.
// Added equipment goes onto the booking (lines, total, stock) at the listed price × the nights still ahead, and its
// amount is remembered as unpaid so the check-out bill collects it.
export async function saveCheckin(id, query, _state, form) { return inPlace(async () => {
  if (!(await isStaff())) redirect('/admin')
  if (typeof id !== 'string' || !/^[A-F0-9]{20}$/.test(id)) return { error:'ไม่พบรายการจอง' }
  const guests = ['adults','children','seniors'].map(name => whole(form.get(name),checkinGuestMax))
  if (guests.includes(null) || guests[0] + guests[1] + guests[2] < 1) return { error:'ระบุจำนวนผู้เข้าพักจริงอย่างน้อย 1 คน' }
  // Pets: free, counted for the paw on the plot map. A form drawn before pets existed sends none: keep the booking's.
  const pets = form.has('pets') ? whole(form.get('pets'),petMax) : undefined
  if (pets === null) return { error:`สัตว์เลี้ยงใส่ได้ 0–${petMax} ตัว` }
  const petKinds = pets === undefined ? undefined : checkPetKinds(pets,form.getAll('petKind').map(String))
  if (petKinds === null) return { error:'เลือกว่าสัตว์เลี้ยงเป็นสุนัขหรือแมว' }
  const note = String(form.get('note') || '').replace(/\r\n?/g,'\n').trim()
  if (note.length > checkinNoteMax) return { error:`หมายเหตุต้องไม่เกิน ${checkinNoteMax} ตัวอักษร` }
  const wanted = new Map()
  for (const [name,value] of form.entries()) {
    if (!name.startsWith('add:')) continue
    const quantity = whole(value,checkinItemMax), code = name.slice(4)
    if (quantity === null || !/^[A-Z0-9][A-Z0-9-]{0,23}$/.test(code)) return { error:'จำนวนอุปกรณ์ไม่ถูกต้อง' }
    if (quantity > 0) wanted.set(code,quantity)
  }

  await releaseExpiredAddons()
  const error = await transaction(async connection => {
    const [[booking]] = await connection.execute('SELECT id,status,arrival,departure,adults,children,seniors,pets,pet_kinds FROM bookings WHERE id=? FOR UPDATE',[id])
    if (!booking || booking.status !== 'confirmed') return 'รายการจองนี้ไม่สามารถ Check-in ได้'
    if (booking.arrival > today()) return 'Check-in ได้ตั้งแต่วันเช็กอิน'
    const [[checkout]] = await connection.execute('SELECT completed_at FROM booking_checkouts WHERE booking=?',[id])
    if (checkout?.completed_at) return 'รายการนี้ Check-out แล้ว แก้ไขไม่ได้'
    // The form says how many additions it was drawn with; a second send of the same form (double click) is refused.
    const added = await checkinAdded(id,connection)
    if (String(form.get('seen')) !== String(added.length)) return 'รายการถูกแก้ไขแล้ว กรุณาเปิดใหม่เพื่อตรวจสอบข้อมูลล่าสุด'

    let amount = 0
    if (wanted.size) {
      const codes = [...wanted.keys()]
      await connection.execute(`SELECT code FROM inventory WHERE code IN (${codes.map(() => '?').join(',')}) FOR UPDATE`,codes)
      const nights = checkinNights(booking)
      const gear = await checkinGear(nights,connection,codes)
      if (gear.length !== codes.length) return 'อุปกรณ์บางรายการปิดให้เช่าแล้ว กรุณาเปิดใหม่เพื่อเลือกอีกครั้ง'
      for (const item of gear) {
        const quantity = wanted.get(item.code)
        if (quantity > item.available) return `${item.name} เหลือ ${item.available} ในคืนที่พัก ต้องการ ${quantity}`
        const line = item.price * quantity * nights.length
        amount += line
        await connection.execute(
          `INSERT INTO booking_lines (booking,code,name,quantity,amount) VALUES (?,?,?,?,?)
           ON DUPLICATE KEY UPDATE quantity=quantity+VALUES(quantity),amount=amount+VALUES(amount)`,[id,item.code,item.name,quantity,line])
        await connection.query(
          'INSERT INTO allocations (code,night,booking,quantity) VALUES ? ON DUPLICATE KEY UPDATE quantity=quantity+VALUES(quantity)',
          [nights.map(night => [item.code,night,id,quantity])])
        await connection.execute(
          'INSERT INTO booking_checkin_items (booking,code,name,quantity,unit_price,nights,amount,created_at) VALUES (?,?,?,?,?,?,?,UTC_TIMESTAMP())',
          [id,item.code,item.name,quantity,item.price,nights.length,line])
      }
    }
    await connection.execute('UPDATE bookings SET adults=?,children=?,seniors=?,pets=?,pet_kinds=?,total=total+? WHERE id=?',
      [...guests,pets ?? booking.pets,petKinds ? petKinds.join(',') || null : booking.pet_kinds,amount,id])
    await connection.execute(
      `INSERT INTO booking_checkins (booking,booked_adults,booked_children,booked_seniors,booked_pets,note,added_amount,checked_in_at)
       VALUES (?,?,?,?,?,?,?,UTC_TIMESTAMP())
       ON DUPLICATE KEY UPDATE note=VALUES(note),added_amount=added_amount+VALUES(added_amount)`,
      [id,booking.adults,booking.children,booking.seniors,booking.pets,note,amount])
    return null
  })
  if (error) return { error }
  redirect(adminUrl('checkin',{ ...checkinFilters(query),...checkinPosition(query),view:id,saved:'checkin' }))
})}

// Equipment added at check-in taken off again before check-out (a wrong item or quantity): see lib/checkin-items.js.
// To change a quantity the admin removes the line and adds the right amount in the form above.
export async function deleteCheckinItem(id, query, form) { return inPlace(async () => {
  if (!(await isStaff())) redirect('/admin')
  const item = Number(form.get('item'))
  const back = extra => adminUrl('checkin',{ ...checkinFilters(query),...checkinPosition(query),view:id,...extra })
  if (typeof id !== 'string' || !/^[A-F0-9]{20}$/.test(id) || !Number.isInteger(item) || item < 1) redirect(back({ addonError:'ไม่พบรายการอุปกรณ์นี้' }))
  const error = await transaction(connection => removeCheckinItem(connection,id,item))
  redirect(back(error ? { addonError:error } : { saved:'checkin' }))
})}

// The booking moved to another plot from the check-in day on, at the same price (lib/plot-move.js).
export async function moveBookingPlot(id, query, form) { return inPlace(async () => {
  const role = await sessionRole()
  if (!role) redirect('/admin')
  const back = extra => adminUrl('checkin',{ ...checkinFilters(query),...checkinPosition(query),view:id,...extra })
  if (typeof id !== 'string' || !/^[A-F0-9]{20}$/.test(id)) redirect(back({ moveError:'ไม่พบรายการจอง' }))
  let error = ''
  try {
    await transaction(connection => movePlot(connection,id,String(form.get('from') || ''),String(form.get('to') || ''),role))
  } catch (caught) {
    if (!(caught instanceof CampError)) throw caught
    error = caught.message
  }
  if (!error) for (const path of ['/','/booking']) revalidatePath(path)
  redirect(back(error ? { moveError:error } : { saved:'plotMove' }))
})}
