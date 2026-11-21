// Booking times must read the same whatever time zone the database server runs in (Production runs on Thai time, the
// local and Dev databases on UTC). Reads the newest booking in a +07:00 session, as Production's default was, and through
// the app's pool, which sets every connection to UTC (lib/db.js). Read only.
//   node --env-file=.env.local scripts/test-db-timezone.mjs
import assert from 'node:assert/strict'
import { createConnection } from 'mysql2/promise'
import { database } from '../lib/db.js'
import { formatDateTime } from '../lib/date-format.js'

const raw = await createConnection({ uri:process.env.DATABASE_URL, dateStrings:true })
await raw.query("SET time_zone = '+07:00'")
const [[thai]] = await raw.query('SELECT id,created_at,UTC_TIMESTAMP() AS now FROM bookings ORDER BY created_at DESC LIMIT 1')
await raw.end()

const [[zone]] = await database().query('SELECT @@session.time_zone AS tz')
const [[app]] = await database().query('SELECT created_at FROM bookings WHERE id=?',[thai.id])
await database().end()

console.log('booking ' + thai.id)
console.log('  read in a +07:00 session : ' + thai.created_at + ' → shown ' + formatDateTime(thai.created_at))
console.log('  read through the app pool: ' + app.created_at + ' → shown ' + formatDateTime(app.created_at) + ' (session ' + zone.tz + ')')
assert.equal(zone.tz,'+00:00','the app pool must run in UTC')
assert.equal(Date.parse(thai.created_at.replace(' ','T') + 'Z') - Date.parse(app.created_at.replace(' ','T') + 'Z'),7 * 3600e3,
  'a +07:00 session reads 7 hours ahead; the app pool must not')
console.log('  ok')
