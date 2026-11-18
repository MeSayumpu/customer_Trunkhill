// One date format for the whole site, in Thai and in English: dd/mm/yyyy (Christian-era year), and dd/mm/yyyy hh:mm
// (24-hour, Thai time) for moments such as when a booking was made or a slip was sent.

// A calendar date as stored ('2026-11-28', or a value that starts with it) -> '28/11/2026'.
export function formatDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value ?? ''))
  return match ? `${match[3]}/${match[2]}/${match[1]}` : ''
}

const thaiClock = new Intl.DateTimeFormat('en-GB', { timeZone:'Asia/Bangkok', year:'numeric', month:'2-digit', day:'2-digit',
  hour:'2-digit', minute:'2-digit', hourCycle:'h23' })

// A moment the database keeps in UTC ('2026-11-18 13:21:58') or a Date -> '18/11/2026 20:21' in Thai time.
export function formatDateTime(value) {
  if (!value) return ''
  const date = value instanceof Date ? value : new Date(String(value).trim().replace(' ', 'T') + (/[zZ]$|[+-]\d\d:?\d\d$/.test(String(value).trim()) ? '' : 'Z'))
  if (Number.isNaN(date.getTime())) return ''
  const part = Object.fromEntries(thaiClock.formatToParts(date).map(({ type, value }) => [type, value]))
  return `${part.day}/${part.month}/${part.year} ${part.hour}:${part.minute}`
}

// '2026-11-28', '2026-11-29' -> '28/11/2026 – 29/11/2026'
export const formatDateRange = (from, to) => from === to || !to ? formatDate(from) : formatDate(from) + ' – ' + formatDate(to)
