import Link, { AdminSearchForm } from '../pending-ui'
import { today } from '../../lib/camp'
import { shiftDate, stayNights } from '../../lib/booking-dates'
import { formatDate, formatDateTime } from '../../lib/date-format'
import { AdminIcon } from './admin-icon'
import { DateField } from './date-field'
import { adminUrl } from './navigation'
import { gearPrepData, gearPrepFilters } from './gear-prep-data'
import { ChangeNote } from './booking-change-note'

const number = new Intl.NumberFormat('th-TH')

function Metric({label,value,detail,icon}) {
  return <div className="panel dashboard-metric"><dt>{label}<AdminIcon name={icon}/></dt><dd><strong>{value}</strong><small className="muted">{detail}</small></dd></div>
}

// A report for the shop: what rental equipment to get ready for the guests who arrive on a day (today by default).
export async function GearPrep({query={}}) {
  const current = today(), filters = gearPrepFilters(query,current)
  const data = await gearPrepData(filters)
  const tomorrow = shiftDate(current,1)
  const dayLabel = data.day === current ? 'วันนี้' : data.day === tomorrow ? 'พรุ่งนี้' : 'วันที่'
  return <div className="stack admin-dashboard gear-prep">
    <section className="dashboard-welcome"><div><span className="eyebrow">TRUNKHILL CAMPFIELD</span><h2>เตรียมอุปกรณ์ให้เช่า</h2>
      <p>ลูกค้าเข้าพัก{dayLabel} {formatDate(data.day)} · เฉพาะรายการที่ยืนยันแล้ว</p></div>
      <AdminSearchForm className="dashboard-range"><input type="hidden" name="section" value="gearPrep"/>
        <label>วันเข้าพัก<DateField name="day" defaultValue={data.day}/></label>
        <button className="button"><AdminIcon name="filter"/>แสดงข้อมูล</button>
        <Link className="button secondary" href={adminUrl('gearPrep')}>วันนี้</Link>
        <Link className="button secondary" href={adminUrl('gearPrep',{day:tomorrow})}>พรุ่งนี้</Link>
      </AdminSearchForm></section>
    <dl className="dashboard-metrics">
      <Metric label="ชิ้นที่ต้องเตรียม" value={number.format(data.pieces)} detail={`${number.format(data.items.length)} รายการอุปกรณ์`} icon="gear"/>
      <Metric label="เต็นท์ที่ต้องเตรียม" value={number.format(data.tents)} detail="เต็นท์และทาร์ปให้เช่า" icon="plots"/>
      <Metric label="รายการจองที่เช่าอุปกรณ์" value={number.format(data.bookings.length)} detail={`จากลูกค้าเข้าพัก ${number.format(data.arrivals)} รายการ`} icon="bookings"/>
      <Metric label="Check-in แล้ว" value={`${number.format(data.ready)} / ${number.format(data.bookings.length)}`} detail="รายการที่เช่าอุปกรณ์" icon="checkin"/>
    </dl>
    {data.waiting > 0 && <p className="notice"><AdminIcon name="pending"/> มีรายการที่ยังไม่ยืนยันซึ่งเช่าอุปกรณ์และเข้าพักวันเดียวกัน {number.format(data.waiting)} รายการ (ยังไม่นับรวมด้านล่าง)
      <Link className="text-button" href={adminUrl('bookings',{status:'review'})}> ไปตรวจสลิป →</Link></p>}

    <section className="panel stack"><div><h2><AdminIcon name="gear"/> สรุปอุปกรณ์ที่ต้องเตรียม</h2>
      <p className="small muted">ยอดรวมจากทุกรายการที่เข้าพักวันที่เลือก · "ลูกค้าพักต่อใช้อยู่" คืออุปกรณ์ที่ลูกค้าซึ่งเข้ามาก่อนหน้ายังใช้อยู่ในคืนเดียวกัน ยังไม่กลับเข้าคลัง</p></div>
      <div className="admin-table-scroll"><table className="admin-table gear-prep-totals"><thead><tr><th>อุปกรณ์</th><th>ต้องเตรียม</th><th>จำนวนรายการจอง</th><th>ลูกค้าพักต่อใช้อยู่</th><th>สต๊อกทั้งหมด</th></tr></thead>
        <tbody>{data.items.map(item => {
          const short = item.quantity + item.out > item.stock
          return <tr key={item.code} className={short ? 'gear-prep-short' : undefined}>
            <td data-label="อุปกรณ์"><strong>{item.name}</strong>{item.tent && <small className="muted"> · เต็นท์</small>}</td>
            <td data-label="ต้องเตรียม"><strong className="gear-prep-count">{number.format(item.quantity)}</strong></td>
            <td data-label="จำนวนรายการจอง">{number.format(item.bookings)}</td>
            <td data-label="ลูกค้าพักต่อใช้อยู่">{number.format(item.out)}</td>
            <td data-label="สต๊อกทั้งหมด">{number.format(item.stock)}{short && <small className="gear-prep-warning"> <AdminIcon name="warning"/> เกินสต๊อก</small>}</td>
          </tr>})}
        {!data.items.length && <tr><td colSpan={5} className="admin-empty-cell">ไม่มีอุปกรณ์ให้เช่าที่ต้องเตรียมสำหรับวันที่เลือก</td></tr>}</tbody></table></div>
    </section>

    <section className="panel stack"><div className="dashboard-section-head"><h2><AdminIcon name="checkin"/> แยกตามรายการจอง</h2>
      <Link className="text-button" href={adminUrl('checkin',{from:data.day,to:data.day})}>ไปหน้า Check-in →</Link></div>
      <p className="small muted">อุปกรณ์แยกตามล็อกหรือห้องที่ลูกค้าเลือกไว้ · รายการที่ยังไม่ Check-in แสดงก่อน</p>
      <div className="admin-table-scroll"><table className="admin-table gear-prep-bookings"><thead><tr><th>ผู้จอง</th><th>ล็อก / ห้อง</th><th>อุปกรณ์ที่ต้องเตรียม</th><th>คืน</th><th>สถานะ</th><th>จัดการ</th></tr></thead>
        <tbody>{data.bookings.map(row => <tr key={row.id}>
          <td data-label="ผู้จอง"><strong>{row.guest}</strong>{row.walkin && <span className="walk-in-badge"> Walk-in</span>}<br/>
            <small>{row.phone === '-' ? '' : row.phone}</small>{row.reference && <><br/><small className="muted">{row.reference}</small></>}<br/><small className="muted">{number.format(row.guests)} คน</small></td>
          <td data-label="ล็อก / ห้อง">{row.lodging.join(', ') || 'เช่าอุปกรณ์อย่างเดียว'}<ChangeNote change={row.change} when={false}/></td>
          <td data-label="อุปกรณ์ที่ต้องเตรียม"><ul className="gear-prep-groups">{row.groups.map((group,index) => <li key={index}>
            {(group.host || row.groups.length > 1) && <strong>{group.host || 'ไม่ระบุล็อก'}: </strong>}{group.items.map(item => item.name + ' × ' + item.quantity).join(', ')}</li>)}</ul></td>
          <td data-label="คืน">{stayNights(row.arrival,row.departure)}</td>
          <td data-label="สถานะ"><span className={'admin-status ' + (row.checked_in_at || row.checked_out ? 'confirmed' : 'pending')}>
            {row.checked_out ? 'Check-out แล้ว' : row.checked_in_at ? 'Check-in แล้ว' : 'รอ Check-in'}</span>
            {row.checked_in_at && <><br/><small>{formatDateTime(row.checked_in_at)}</small></>}</td>
          <td data-label="จัดการ"><Link className="button secondary" href={adminUrl('checkin',{view:row.id})}>เปิด Check-in</Link></td>
        </tr>)}
        {!data.bookings.length && <tr><td colSpan={6} className="admin-empty-cell">ไม่มีลูกค้าเช่าอุปกรณ์ที่เข้าพักในวันที่เลือก</td></tr>}</tbody></table></div>
    </section>
  </div>
}
