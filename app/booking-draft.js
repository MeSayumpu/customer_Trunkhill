export const draftKey = 'trunkhill-booking-draft'

export function readBookingDraft() {
  try {
    return JSON.parse(sessionStorage.getItem(draftKey))
  } catch {
    return null
  }
}

// The cart of a booking sent to the payment page, kept apart (per booking) while it waits for the slip.
export const paymentDraftKey = id => 'trunkhill-payment-draft-' + id
// Set when the payment page sends the guest back (the booking was cancelled, or its time ran out): {reason, code}.
const returnKey = 'trunkhill-booking-returned'

// Payment page → booking page: puts that booking's cart back as the booking draft. False when this tab has no cart for
// it (the payment page was opened some other way), so the caller stays where it is.
export function returnToBooking(id, reason, code) {
  try {
    const draft = sessionStorage.getItem(paymentDraftKey(id))
    if (!draft) return false
    sessionStorage.setItem(draftKey, draft)
    sessionStorage.setItem(returnKey, JSON.stringify({ reason, code, id }))
    sessionStorage.removeItem(paymentDraftKey(id))
    return true
  } catch {
    return false
  }
}

// The guest closed the payment page, or went to another page, before sending a slip: the booking is cancelled at once
// (payment-screen.jsx) and its cart kept so the booking page shows it again. In this tab (a reload, or the site's own
// links) through the same hand-back as a cancel; for a tab opened later, in localStorage — the tab's own storage ends
// with the tab. Switching to the bank app or locking the phone does not unload the page, so it keeps its hold.
const leftKey = 'trunkhill-booking-left'
const leftMaxAge = 24 * 3600 * 1000
export const leftPaymentKey = id => 'trunkhill-payment-left-' + id
export function leaveBookingPayment(id, code) {
  try {
    sessionStorage.setItem(leftPaymentKey(id), '1')
    const draft = sessionStorage.getItem(paymentDraftKey(id))
    if (draft) localStorage.setItem(leftKey, JSON.stringify({ id, code, draft, at:Date.now() }))
  } catch {}
  return returnToBooking(id, 'left', code)
}
export function paymentWasLeft(id) {
  try { return !!sessionStorage.getItem(leftPaymentKey(id)) } catch { return false }
}
// Booking page start: a cart left behind in another tab becomes this tab's draft, unless this tab has one of its own.
export function adoptLeftBooking() {
  try {
    const left = JSON.parse(localStorage.getItem(leftKey))
    localStorage.removeItem(leftKey)
    if (!left?.draft || Date.now() - left.at > leftMaxAge) return
    if (sessionStorage.getItem(returnKey) || sessionStorage.getItem(draftKey)) return
    sessionStorage.setItem(draftKey, left.draft)
    sessionStorage.setItem(returnKey, JSON.stringify({ reason:'left', code:left.code }))
  } catch {}
}

// Read by the booking page, and cleared once it has been dealt with (the page may start twice before that).
export function readBookingReturn() {
  try {
    return JSON.parse(sessionStorage.getItem(returnKey))
  } catch {
    return null
  }
}
export function clearBookingReturn() {
  try { sessionStorage.removeItem(returnKey) } catch {}
}

// Back on the booking page in the same tab after leaving the payment page (a reload, the site's own links): the cancel
// sent while the page was closing may still be on its way, so it is sent again and awaited before free plots are read —
// otherwise the guest's own cancelled booking could show their plot as taken. Nothing to do for a cart from another tab.
export async function releaseLeftBooking(returned) {
  if (returned?.reason !== 'left' || !returned.id) return
  try {
    const token = sessionStorage.getItem('trunkhill-payment-' + returned.id)
    if (token) await fetch('/api/payment?' + new URLSearchParams({ id:returned.id }),{ method:'DELETE', headers:{ Authorization:'Bearer ' + token } })
  } catch {}
}
