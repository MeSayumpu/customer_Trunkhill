import { stayPricing } from './pricing.js'
import { wholeCampCode } from './whole-camp.js'

// What adding equipment to an existing booking costs, worked out with the booking page's own pricing (stayPricing):
// each added item at its price × quantity × the booking's nights, plus how the booking's tent discount changes with it
// (an added tent can earn a discount, an added item can take one away). Pure, so the customer's page, the admin form and
// the server all show and charge the same amount.
//   lines     the booking's lines [{code,quantity,room_adults,room_seniors,room_children}]
//   rentals   the booking's rentals [{host,code,quantity}]
//   catalog   inventory rows by code (every line's item and every item that may be added)
//   additions [{host,code,quantity}]
//   booking   {adults,seniors,nights,tent_discount}
// Returns {items:[{host,code,name,quantity,amount}], lines, discountChange, amount}; amount is what the total goes up by.
export function addonQuote({ lines, rentals, catalog, additions, settings, booking }) {
  const item = code => catalog instanceof Map ? catalog.get(code) : catalog[code]
  const wholeCamp = lines.some(line => line.code === wholeCampCode)
  const rates = Array.from({ length:booking.nights }, () => ({}))
  const rowsOf = quantities => [...quantities].map(([code, quantity]) => {
    const line = lines.find(row => row.code === code)
    const guests = line?.room_adults != null ? { adults:line.room_adults, seniors:line.room_seniors, children:line.room_children } : null
    return { ...item(code), quantity, ...(guests ? { guests } : {}) }
  })
  const price = quantities => stayPricing(rowsOf(quantities), settings, booking.adults, rates, wholeCamp ? 0 : null,
    booking.seniors, quantities === before ? rentals : merged)
  const before = new Map(lines.map(line => [line.code, line.quantity]))
  const after = new Map(before)
  const merged = rentals.map(row => ({ ...row }))
  const items = []
  for (const { host, code, quantity } of additions) {
    if (!quantity) continue
    const row = item(code)
    after.set(code, (after.get(code) || 0) + quantity)
    const rental = merged.find(line => line.host === host && line.code === code)
    if (rental) rental.quantity += quantity
    else merged.push({ host, code, quantity })
    items.push({ host, code, name:row.name, quantity, amount:row.price * quantity * booking.nights })
  }
  const lineAmount = items.reduce((sum, row) => sum + row.amount, 0)
  // The discount saved on the booking can only go down to nothing (it was worked out with the prices of its day).
  const discountChange = items.length ? Math.max(price(after).discount - price(before).discount, -(booking.tent_discount ?? 0)) : 0
  return { items, lines:lineAmount, discountChange, amount:lineAmount - discountChange }
}

// How the booking's tent discount changes when the items of an earlier addition come off it while later ones stay
// (lib/booking-addons.js reviewAddon): worked out with the same pricing as addonQuote, on the booking as it is now.
//   removals [{host,code,quantity}]; the other arguments as addonQuote.
// Returns the change to bookings.tent_discount (negative when the discount goes down), never below nothing.
export function addonRemovalDiscount({ lines, rentals, catalog, removals, settings, booking }) {
  const item = code => catalog instanceof Map ? catalog.get(code) : catalog[code]
  const wholeCamp = lines.some(line => line.code === wholeCampCode)
  const rates = Array.from({ length:booking.nights }, () => ({}))
  const price = (quantities, held) => stayPricing([...quantities].filter(([, quantity]) => quantity > 0).map(([code, quantity]) => {
    const line = lines.find(row => row.code === code)
    const guests = line?.room_adults != null ? { adults:line.room_adults, seniors:line.room_seniors, children:line.room_children } : null
    return { ...item(code), quantity, ...(guests ? { guests } : {}) }
  }), settings, booking.adults, rates, wholeCamp ? 0 : null, booking.seniors, held.filter(row => row.quantity > 0)).discount
  const before = new Map(lines.map(line => [line.code, line.quantity]))
  const after = new Map(before)
  const left = rentals.map(row => ({ ...row }))
  for (const { host, code, quantity } of removals) {
    after.set(code, Math.max(0, (after.get(code) || 0) - quantity))
    const rental = left.find(row => row.host === host && row.code === code)
    if (rental) rental.quantity = Math.max(0, rental.quantity - quantity)
  }
  return Math.max(price(after, left) - price(before, rentals), -(booking.tent_discount ?? 0))
}

// The locks and rooms equipment can be added to: what the booking page lets the customer rent equipment with —
// its plots (or the whole camp) and its rooms, but not a room that was itself rented as an extra for a plot.
export function addonHosts(lines, rentals) {
  const attached = new Set(rentals.map(row => row.code))
  return lines.filter(line => line.kind !== 'gear' && !attached.has(line.code))
}
