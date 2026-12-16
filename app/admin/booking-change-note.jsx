import { AdminIcon } from './admin-icon'
import { formatDateTime } from '../../lib/date-format'

// One line under a booking that the customer moved to other dates or locks (lib/booking-changes.js).
export function ChangeNote({change, when = true}) {
  if (!change) return null
  return <small className="booking-change-note" title={`ลูกค้าเปลี่ยนเอง ${change.count} ครั้ง · ล่าสุด ${formatDateTime(change.changedAt)}`}>
    <AdminIcon name="move"/><span><strong>ลูกค้าเปลี่ยน:</strong> {change.text}{when && <span className="booking-change-when"> · {formatDateTime(change.changedAt)}</span>}</span>
  </small>
}
