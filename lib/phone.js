// Phone numbers as the camp keeps them. A Thai number written the international way (+66 96 756 0908, 0066…, 66…)
// becomes the local 0967560908, so the customer finds the booking whichever way they type it later, and the
// admin sees one format. Spaces, dashes, dots and brackets are dropped. Used by the booking form (shown back to the
// customer when they leave the field), the server (lib/camp.js) and the database upgrade (scripts/init-db.mjs).
export function thaiPhone(value) {
  if (typeof value !== 'string') return ''
  const phone = value.replace(/[\s().-]/g, '')
  const match = /^(?:\+66|0066)0?(\d{8,9})$/.exec(phone) || /^66(\d{9})$/.exec(phone)
  return match ? '0' + match[1] : phone
}

// A phone a new booking may use: a Thai mobile (06/08/09 and 10 digits: 0967560908), a Thai landline (02–05, 07 and
// 9 digits: 021234567), or one from abroad written with its country code (+44…). A mobile missing a digit
// (097560806) is refused here, so the customer can still find the booking with the number they know.
export const validPhone = phone => /^0[689]\d{8}$/.test(phone) || /^0[2-57]\d{7}$/.test(phone) || /^\+(?!66)\d{8,15}$/.test(phone)
