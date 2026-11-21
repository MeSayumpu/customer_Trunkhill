// How long a guest has to transfer and send the slip once items are held: the same window for a new booking
// (/payment) and for equipment added to a booking later. The admin sets it (ตั้งค่า › การรับเงิน › เวลาชำระเงิน); it is
// kept in camp_options, so changing it needs no release. Read on the server with paymentMinutes (lib/camp-options.js).
export const paymentMinutesDefault = 5
export const paymentMinutesMin = 1
export const paymentMinutesMax = 120
export const normalizePaymentMinutes = value => {
  const minutes = Number(value)
  return Number.isInteger(minutes) && minutes >= paymentMinutesMin && minutes <= paymentMinutesMax ? minutes : paymentMinutesDefault
}
