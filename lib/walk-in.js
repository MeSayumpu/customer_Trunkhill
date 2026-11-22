// Walk-in bookings: guests who arrive at the camp without booking online. The admin or manager books for them from
// the check-in page (app/admin/walk-in.jsx). It is the customer booking (lib/camp.js reserve) with the same prices and
// stock checks, but confirmed at once: no payment window, the phone may be left out, and how the guests pay is kept in
// booking_walkins (db/checkin.sql):
//   cash     — taken at the desk;
//   transfer — paid by transfer; the slip may be attached and is kept like a customer's slip (and refused if another
//              booking already used it);
//   checkout — nothing paid yet: the booking total is added to the check-out bill (walkInDue).
// "Check-in now" checks the guests in as part of the same booking, on the arrival day only.
import { createHash, randomBytes } from 'node:crypto'
import { CampError, reserve, today } from './camp'
import { claimUpload, ensureStorage, lockStorage, storageId } from './storage'

export const walkInPayments = { cash:'เงินสด', transfer:'โอน', checkout:'เก็บตอน Check-out' }

// SQL: baht of a walk-in booking still to collect at check-out, for the booking id in `id` (0 for any other booking).
export const walkInDue = id => `COALESCE((SELECT walkin.amount_due FROM booking_walkins walkin WHERE walkin.booking=${id}),0)`

export async function createWalkIn(body, { who, pay, slip = null, checkin = false }) {
  if (!Object.hasOwn(walkInPayments, pay)) throw new CampError('เลือกวิธีรับเงิน')
  if (!['admin','manager'].includes(who)) throw new CampError('ไม่มีสิทธิ์จองหน้างาน',403)
  const withSlip = pay === 'transfer' && storageId(slip)
  if (checkin && body.arrival !== today()) throw new CampError('Check-in ทันทีได้เฉพาะเมื่อเข้าพักวันนี้')
  return reserve(body, {
    pay,
    // Storage is locked first, as a customer's slip does, so the two never wait on each other the other way round.
    before:withSlip ? connection => lockStorage(connection) : null,
    async after(connection, booking) {
      await connection.execute('INSERT INTO booking_walkins (booking,who,pay,amount_due,created_at) VALUES (?,?,?,?,UTC_TIMESTAMP())',
        [booking.id,who,pay,pay === 'checkout' ? booking.total : 0])
      if (withSlip) {
        const { content, mime, fileHash } = await claimUpload(connection,slip,'admin','slip')
        await connection.execute('INSERT IGNORE INTO payment_file_claims (file_hash,booking) VALUES (?,?)',[fileHash,booking.id])
        const [[claim]] = await connection.execute('SELECT booking FROM payment_file_claims WHERE file_hash=? FOR UPDATE',[fileHash])
        if (claim.booking !== booking.id) throw new CampError('สลิปนี้เคยใช้กับการจองอื่นแล้ว กรุณาตรวจสอบสลิป',409)
        await connection.execute(
          'INSERT INTO booking_payments (booking,token_hash,expires_at,submitted_at,mime,slip) VALUES (?,?,UTC_TIMESTAMP(),UTC_TIMESTAMP(),?,?)',
          [booking.id,createHash('sha256').update(randomBytes(32)).digest('hex'),mime,content])
        await ensureStorage(connection)
      }
      if (checkin) await connection.execute(
        `INSERT INTO booking_checkins (booking,booked_adults,booked_children,booked_seniors,booked_pets,note,added_amount,checked_in_at)
         VALUES (?,?,?,?,?,'',0,UTC_TIMESTAMP())`,
        [booking.id,booking.adults,booking.children,booking.seniors,booking.pets])
    },
  })
}
