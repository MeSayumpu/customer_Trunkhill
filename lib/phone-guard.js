import { thaiPhone } from './phone'

export const guardPhone = value => thaiPhone(String(value || ''))

export async function lockPhoneGuard(connection,value) {
  const phone=guardPhone(value)
  await connection.execute('INSERT IGNORE INTO booking_phone_guards (phone) VALUES (?)',[phone])
  const [[row]]=await connection.execute('SELECT * FROM booking_phone_guards WHERE phone=? FOR UPDATE',[phone])
  return row
}
