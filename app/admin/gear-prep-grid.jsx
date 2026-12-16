'use client'
import { useState } from 'react'
import Link from '../pending-ui'
import { adminUrl } from './navigation'
import { AdminIcon } from './admin-icon'
import { ChangeNote } from './booking-change-note'

const number = new Intl.NumberFormat('th-TH')
const statusLabel = { waiting:'รอ Check-in', in:'Check-in แล้ว', done:'Check-out แล้ว' }
const statusState = { waiting:'pending', in:'staying', done:'done' }

// The gear report laid out like the dashboard's booking calendar (dashboard-calendar.jsx): zones down the side (open one
// to see its locks), one column per piece of equipment instead of one per day. Data from gear-prep-data.js gearGrid.
export function GearPrepGrid({grid, items}) {
  const [open,setOpen] = useState(() => grid.filter(zone => zone.rows.length).map(zone => zone.zone))
  const toggle = zone => setOpen(open.includes(zone) ? open.filter(z => z !== zone) : [...open,zone])
  const total = counts => items.reduce((n,item) => n + (counts[item.code] ?? 0),0)
  const cell = (counts,code) => counts[code] ? number.format(counts[code]) : <span className="muted">–</span>
  const withGear = grid.filter(zone => zone.rows.length).map(zone => zone.zone)
  return <section className="panel stack dashboard-calendar gear-prep-grid">
    <div className="dashboard-section-head"><h2><AdminIcon name="gearPrep"/> อุปกรณ์แยกตามโซนและล็อก</h2>
      <div className="dashboard-calendar-legend"><span data-state="pending">รอ Check-in</span><span data-state="staying">Check-in แล้ว</span><span data-state="closed">Check-out แล้ว</span></div></div>
    <div className="dashboard-section-head"><p className="small muted">คลิกชื่อโซนเพื่อดูรายล็อก · ตัวเลขคือจำนวนชิ้นที่ต้องเตรียม · กดชื่อผู้จองเพื่อเปิด Check-in</p>
      {items.length > 0 && <div className="actions">
        <button type="button" className="button secondary" onClick={() => setOpen(withGear)}>ขยายทั้งหมด</button>
        <button type="button" className="button secondary" onClick={() => setOpen([])}>ย่อทั้งหมด</button></div>}</div>
    {items.length ? <div className="dashboard-calendar-scroll" tabIndex={0} role="region" aria-label="ตารางอุปกรณ์แยกโซน">
      <table className="dashboard-calendar-table">
        <thead><tr><th scope="col">โซน / ล็อก</th>
          {items.map(item => <th key={item.code} scope="col">{item.name}{item.tent && <small className="gear-prep-head-note">เต็นท์</small>}</th>)}
          <th scope="col">รวม</th></tr></thead>
        <tbody>{grid.map(zone => {
          const isOpen = open.includes(zone.zone), sum = total(zone.counts)
          return [<tr key={zone.zone || 'other'} className="dashboard-zone-row">
            <th scope="row"><button type="button" onClick={() => toggle(zone.zone)} aria-expanded={isOpen} className="dashboard-zone-toggle" disabled={!zone.rows.length}>
              <AdminIcon name={isOpen ? 'down' : 'right'}/>{zone.label}<small>{zone.rows.length ? `${zone.rows.length} ล็อกที่มีอุปกรณ์` : 'ไม่มีอุปกรณ์'}</small></button></th>
            {items.map(item => <td key={item.code} data-state={zone.counts[item.code] ? 'confirmed' : 'free'}>
              <button type="button" className="dashboard-zone-count" onClick={() => toggle(zone.zone)} disabled={!zone.rows.length} aria-label={`ดูรายล็อก ${zone.label}`}>{cell(zone.counts,item.code)}</button></td>)}
            <td data-state={sum ? 'full' : 'free'}><strong>{sum ? number.format(sum) : <span className="muted">–</span>}</strong></td></tr>,
          ...(isOpen ? zone.rows.map(row => <tr key={row.key}>
            <th scope="row" className="gear-prep-lock"><strong>{row.label}</strong>{row.unplaced && <small className="muted"> (ไม่ระบุล็อก)</small>}
              <Link className="dashboard-calendar-booking" data-state={statusState[row.status]} href={adminUrl('checkin',{view:row.booking})}
                title={`${row.guest} · ${statusLabel[row.status]}`}>{row.guest}<small>{statusLabel[row.status]}</small></Link>
              <ChangeNote change={row.change} when={false}/></th>
            {items.map(item => <td key={item.code} data-state={row.counts[item.code] ? 'booked' : 'free'}>{cell(row.counts,item.code)}</td>)}
            <td><strong>{number.format(total(row.counts))}</strong></td></tr>) : [])]
        })}</tbody>
        <tfoot>
          <tr className="gear-prep-foot"><th scope="row">รวมต้องเตรียม</th>{items.map(item => <td key={item.code}><strong className="gear-prep-count">{number.format(item.quantity)}</strong></td>)}
            <td><strong className="gear-prep-count">{number.format(items.reduce((n,item) => n + item.quantity,0))}</strong></td></tr>
          <tr className="gear-prep-foot"><th scope="row">ลูกค้าพักต่อใช้อยู่</th>{items.map(item => <td key={item.code}>{number.format(item.out)}</td>)}<td/></tr>
          <tr className="gear-prep-foot"><th scope="row">สต๊อกทั้งหมด</th>{items.map(item => <td key={item.code}>{number.format(item.stock)}</td>)}<td/></tr>
          <tr className="gear-prep-foot"><th scope="row">เหลือในคลัง</th>{items.map(item => {
            const left = item.stock - item.out - item.quantity
            return <td key={item.code} className={left < 0 ? 'gear-prep-short' : undefined}>{number.format(left)}{left < 0 && <small className="gear-prep-warning"><br/><AdminIcon name="warning"/> เกินสต๊อก</small>}</td>})}<td/></tr>
        </tfoot>
      </table></div>
      : <p className="dashboard-empty">ไม่มีอุปกรณ์ให้เช่าที่ต้องเตรียมสำหรับวันที่เลือก</p>}
  </section>
}
