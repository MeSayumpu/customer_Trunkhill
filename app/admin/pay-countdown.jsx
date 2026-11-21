'use client'
import { useEffect, useState } from 'react'

// A booking still inside its payment window with no slip yet: the customer is on the payment page (or has it in the
// background while transferring). Counts down to the moment the system cancels it and frees its plots.
// seconds: what was left when the page was drawn (booking_payments.expires_at − now).
export function PayCountdown({ seconds, long }) {
  const [deadline] = useState(() => Date.now() + Math.max(0, Number(seconds) || 0) * 1000)
  const [left, setLeft] = useState(Math.max(0, Number(seconds) || 0))
  useEffect(() => {
    const update = () => setLeft(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)))
    update()
    const timer = setInterval(update, 1000)
    return () => clearInterval(timer)
  }, [deadline])
  const clock = String(Math.floor(left / 60)).padStart(2, '0') + ':' + String(left % 60).padStart(2, '0')
  if (!left) return <small className="pay-countdown" data-over>{long ? 'หมดเวลาชำระเงินแล้ว ระบบยกเลิกและคืนล็อกให้อัตโนมัติ' : 'หมดเวลาชำระเงิน'}</small>
  return <small className="pay-countdown">{long
    ? `ลูกค้ากำลังชำระเงิน · เหลือเวลา ${clock} นาที ถ้าไม่ส่งสลิปภายในเวลา ระบบจะยกเลิกและคืนล็อกให้อัตโนมัติ`
    : `เหลือ ${clock}`}</small>
}
