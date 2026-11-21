'use server'

import { redirect } from 'next/navigation'
import { inPlace } from '../../lib/in-place'
import { isStaff } from '../../lib/auth'
import { CampError } from '../../lib/camp'
import { createAdminAddon, reviewAddon } from '../../lib/booking-addons'
import { adminUrl } from './navigation'
import { checkinFilters, checkinPosition } from './checkin-data'

// Only back to an admin page of this site.
const backTo = value => typeof value === 'string' && value.startsWith('/admin?') && !value.includes('//') ? value : adminUrl('bookings')

// From the check-in dialog: equipment added before check-in (lib/booking-addons.js).
export async function saveAdminAddon(id, query, _state, form) { return inPlace(async () => {
  if (!(await isStaff())) redirect('/admin')
  if (typeof id !== 'string' || !/^[A-F0-9]{20}$/.test(id)) return { error:'ไม่พบรายการจอง' }
  let items
  try { items = JSON.parse(String(form.get('items') || '[]')) } catch { return { error:'ข้อมูลอุปกรณ์ไม่ถูกต้อง กรุณาเลือกใหม่' } }
  const requestKey = String(form.get('requestKey') || '')
  if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(requestKey)) return { error:'กรุณาเปิดหน้าต่างใหม่แล้วลองอีกครั้ง' }
  try {
    await createAdminAddon(id,{ items, pay:String(form.get('pay') || ''), note:String(form.get('note') || '').replace(/\r\n?/g,'\n'),
      expectedAmount:Number(form.get('expectedAmount')), requestKey })
  } catch (error) {
    if (error instanceof CampError) return { error:error.message }
    throw error
  }
  redirect(adminUrl('checkin',{ ...checkinFilters(query),...checkinPosition(query),view:id,saved:'addon' }))
})}

// Approve / reject a customer's addition with its slip, or undo the admin's own (lib/booking-addons.js reviewAddon).
export async function reviewBookingAddon(data) { return inPlace(async () => {
  if (!(await isStaff())) redirect('/admin')
  const id = Number(data.get('addon'))
  const back = backTo(String(data.get('back') || ''))
  const url = new URL(back,'http://local')
  url.searchParams.delete('saved'); url.searchParams.delete('addonError')
  try {
    if (!Number.isSafeInteger(id) || id < 1) throw new CampError('ไม่พบรายการเพิ่มอุปกรณ์')
    // Undo of only some items (addon-return.jsx): [{host,code,quantity}].
    let returned = null
    if (data.get('items')) {
      try { returned = JSON.parse(String(data.get('items'))) } catch { throw new CampError('ข้อมูลอุปกรณ์ไม่ถูกต้อง กรุณาเลือกใหม่') }
    }
    await reviewAddon(id,String(data.get('decision')),returned)
    url.searchParams.set('saved','addon')
  } catch (error) {
    if (!(error instanceof CampError)) throw error
    url.searchParams.set('addonError',error.message)
  }
  redirect(url.pathname + url.search)
})}
