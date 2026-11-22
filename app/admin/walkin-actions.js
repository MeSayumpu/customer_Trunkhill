'use server'

import { inPlace } from '../../lib/in-place'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { sessionRole } from '../../lib/auth'
import { CampError } from '../../lib/camp'
import { StorageError } from '../../lib/storage'
import { createWalkIn } from '../../lib/walk-in'
import { adminUrl } from './navigation'
import { checkinFilters, checkinPosition } from './checkin-data'

// A walk-in booking made by the admin or manager at the camp (lib/walk-in.js). Saved, it opens in the check-in list.
export async function createWalkInBooking(query, _state, form) { return inPlace(async () => {
  const role = await sessionRole()
  if (!role) redirect('/admin')
  let body
  try { body = JSON.parse(String(form.get('booking') || '')) } catch { body = null }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error:'เลือกล็อกและจำนวนผู้เข้าพักก่อน' }
  const fields = ['arrival','departure','adults','children','seniors','pets','petKinds','items','rentalLines','expectedTotal','requestKey']
  const booking = { ...Object.fromEntries(fields.filter(key => key in body).map(key => [key,body[key]])),
    guest:String(form.get('guest') || ''), phone:String(form.get('phone') || '') }
  let result
  try {
    result = await createWalkIn(booking,{ who:role, pay:String(form.get('pay') || ''), slip:form.get('slip'), checkin:form.get('checkin') === 'on' })
  } catch (error) {
    if (error instanceof CampError || error instanceof StorageError) return { error:error.message }
    throw error
  }
  for (const path of ['/','/booking']) revalidatePath(path)
  redirect(adminUrl('checkin',{ ...checkinFilters(query),...checkinPosition(query),view:result.id,saved:'walkin' }))
})}
