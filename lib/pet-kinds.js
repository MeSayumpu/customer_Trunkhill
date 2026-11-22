// Which pets a booking brings (bookings.pet_kinds): dog, cat or both, kept as "dog", "cat" or "dog,cat" in this order.
// Pets are free and only counted (bookings.pets); when the count is above 0 at least one kind is picked, and with no
// pets there is no kind. Bookings made before kinds were asked have pets but no kinds (NULL).
// Used by the booking page, the admin pages and lib/camp.js, so it has no server-only imports.
export const petKinds = ['dog','cat']
export const petKindLabels = { dog:'สุนัข', cat:'แมว' }

// The kinds in a request or a stored value, in the fixed order; null when anything else is in it.
export function parsePetKinds(value) {
  const list = Array.isArray(value) ? value : typeof value === 'string' && value ? value.split(',') : []
  if (list.length > petKinds.length || !list.every(kind => petKinds.includes(kind))) return null
  return petKinds.filter(kind => list.includes(kind))
}

// The kinds and the count together; null when they do not fit (pets without a kind, or a kind without pets).
export function checkPetKinds(pets, value) {
  const kinds = parsePetKinds(value)
  if (!kinds || (pets > 0) !== (kinds.length > 0)) return null
  return kinds
}

// " (สุนัข, แมว)" after a pet count, translated with t; empty when no kind is known.
export function petKindsText(value, t = text => text) {
  const kinds = parsePetKinds(value) ?? []
  return kinds.length ? ' (' + kinds.map(kind => t(petKindLabels[kind])).join(', ') + ')' : ''
}

// What the camp map gets for a plot (lib/camp.js petsOnPlot): every kind brought by the bookings holding it on the
// nights asked, comma-separated; "pet" stands for a booking from before kinds were asked. Empty or null = no pets.
export function plotPets(value) {
  const list = typeof value === 'string' ? value.split(',') : []
  return { any:list.some(Boolean), dog:list.includes('dog'), cat:list.includes('cat'), unknown:list.includes('pet') }
}
