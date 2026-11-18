'use client'

import { useState } from 'react'
import { discountPerLock, lockTentDiscount, tentDiscountBlocks, tentDiscountFor } from '../../lib/pricing'

// What stayPricing takes off for these items when they are rented with one lock by this many adults, for one night.
function oneLockDiscount(items, adults) {
  const blocked = new Set(items.flatMap(tentDiscountBlocks))
  return tentDiscountFor(items.filter(item => !discountPerLock(item) && !blocked.has(item.code)), adults) + lockTentDiscount(items, adults)
}

// The discount of one tent model:
// - steps: for this many adults, each adult gets this much off per night (more adults than the largest step count as it);
// - whether it is worked out once for the whole booking or for each lock the model is rented with;
// - which other models get no discount when this one is rented with the same lock.
// others: the other tents and tarps as {code, name, price, tiers, scope, blocks}.
export function TentDiscountTiersField({tiers:initial, price, code = '', scope:initialScope = 'booking', blocks:initialBlocks = [], others = []}) {
  const [rows,setRows] = useState(() => initial.length ? initial.map(([adults,rate]) => ({adults:String(adults),rate:String(rate)})) : [{adults:'',rate:''}])
  const [scope,setScope] = useState(initialScope)
  const [blocks,setBlocks] = useState(() => initialBlocks.filter(item => others.some(other => other.code === item)))
  const change = (index,field,value) => setRows(current => current.map((row,i) => i === index ? {...row,[field]:value} : row))
  const filled = rows.filter(row => Number(row.adults) > 0 && Number(row.rate) > 0)
  const tiers = filled.map(row => [Number(row.adults),Number(row.rate)]).sort((a,b) => a[0] - b[0])
  const duplicate = new Set(tiers.map(([adults]) => adults)).size !== tiers.length
  const largest = tiers.at(-1)?.[0]
  const tent = {code:code || '(new)', kind:'gear', is_tent:true, price:Number(price) || 0, quantity:1,
    tent_discount_tiers:tiers, tent_discount_scope:scope, tent_discount_blocks:blocks}
  const item = other => ({code:other.code, kind:'gear', is_tent:true, price:other.price, quantity:1,
    tent_discount_tiers:other.tiers, tent_discount_scope:other.scope, tent_discount_blocks:other.blocks})
  // A model that already takes this one's discount away cannot be ticked here: rented together neither would get one.
  const blocksMe = other => Boolean(code) && other.blocks.includes(code)
  const baht = value => value.toLocaleString('th-TH')
  const pairAdults = largest ?? 2
  const pairs = others.filter(other => other.tiers.length || tiers.length).map(other => {
    const mine = blocksMe(other), theirs = blocks.includes(other.code)
    const total = oneLockDiscount([tent,item(other)],pairAdults)
    const alone = oneLockDiscount([tent],pairAdults), otherAlone = oneLockDiscount([item(other)],pairAdults)
    return { other, total,
      note:mine ? 'รุ่นนี้ไม่ได้ส่วนลด' : theirs ? other.name + ' ไม่ได้ส่วนลด'
        : total < alone + otherAlone ? 'ผู้ใหญ่หนึ่งคนได้ส่วนลดชิ้นเดียว เพราะเป็นรุ่นที่ลดต่อรายการจอง'
        : alone && otherAlone ? 'ได้ส่วนลดทั้งสองรุ่น' : 'มีส่วนลดรุ่นเดียว' }
  })
  return <fieldset className="inventory-edit-group inventory-edit-discount tent-tiers">
    <legend>ส่วนลดเต็นท์รุ่นนี้</legend>
    <input type="hidden" name="tentDiscountTiers" value={JSON.stringify(tiers)}/>
    <p className="small muted">ลูกค้าที่จองลานและเช่าเต็นท์รุ่นนี้จะได้ส่วนลดตามจำนวนผู้ใหญ่ที่มาพัก เช่น มา 1 คน ลดคนละ 200 บาท, มา 2 คน ลดคนละ 150 บาท ถ้าไม่ต้องการให้ส่วนลด ให้ลบทุกแถว</p>
    <div className="tent-tier-list">
      {rows.map((row,index) => <div key={index} className="tent-tier-row">
        <label>ถ้ามาพักผู้ใหญ่ (คน)
          <input type="number" min="1" max="100" value={row.adults} onChange={event => change(index,'adults',event.target.value)}/>
        </label>
        <label>ลดให้คนละ (บาท/คืน)
          <input type="number" min="0" max="100000" value={row.rate} onChange={event => change(index,'rate',event.target.value)}/>
        </label>
        <button type="button" className="button secondary" aria-label="ลบแถวนี้" disabled={rows.length === 1 && !row.adults && !row.rate}
          onClick={() => setRows(current => current.length > 1 ? current.filter((_,i) => i !== index) : [{adults:'',rate:''}])}>ลบ</button>
      </div>)}
    </div>
    {rows.length < 10 && <button type="button" className="button secondary tent-tier-add" onClick={() => setRows(current => [...current,{adults:'',rate:''}])}>+ เพิ่มแถวส่วนลด</button>}
    {duplicate && <p className="notice error" role="alert">มีแถวที่จำนวนผู้ใหญ่ซ้ำกัน กรุณาแก้ให้แต่ละแถวไม่ซ้ำกัน</p>}
    {tiers.length > 0 && !duplicate && <div className="tent-tier-example">
      <strong>ลูกค้าจะได้ส่วนลดดังนี้ (เช่า 1 หลัง ต่อ 1 คืน)</strong>
      <ul>
        {Array.from({length:largest},(_,i) => i + 1).map(adults => <li key={adults}>มา {adults} คน → ลด {baht(tentDiscountFor([tent],adults))} บาท</li>)}
        <li>มา {largest + 1} คนขึ้นไป → ลด {baht(tentDiscountFor([tent],largest + 1))} บาท (เท่ากับมา {largest} คน)</li>
      </ul>
      <p className="small muted">ส่วนลดจะไม่มากกว่าค่าเช่าเต็นท์</p>
    </div>}
    <div className="tent-scope" role="radiogroup" aria-label="วิธีนับส่วนลดเมื่อจองหลายล็อก">
      <strong>เมื่อลูกค้าจองหลายล็อกในรายการเดียว</strong>
      <label className="checkbox"><input type="radio" name="tentDiscountScope" value="booking" checked={scope === 'booking'} onChange={() => setScope('booking')}/>
        <span>ลดต่อรายการจอง <small className="muted">นับผู้ใหญ่ทั้งรายการรวมกัน และผู้ใหญ่หนึ่งคนได้ส่วนลดจากอุปกรณ์ชิ้นเดียว (แบบเดิม)</small></span></label>
      <label className="checkbox"><input type="radio" name="tentDiscountScope" value="lock" checked={scope === 'lock'} onChange={() => setScope('lock')}/>
        <span>ลดต่อล็อก <small className="muted">แต่ละล็อกที่เช่ารุ่นนี้ได้ส่วนลดของตัวเอง ตามจำนวนผู้ใหญ่ของล็อกนั้น · ไม่มีส่วนลดเมื่อเช่ากับห้องพัก</small></span></label>
    </div>
    {others.length > 0 && <div className="tent-blocks">
      <strong>ถ้าลูกค้าเช่ารุ่นนี้ รุ่นที่ติ๊กไว้จะไม่ได้ส่วนลด</strong>
      <p className="small muted">ใช้กับของที่เช่าในล็อกเดียวกัน (รุ่นที่ตั้งเป็น “ลดต่อรายการจอง” จะถูกตัดทั้งรายการ) ถ้าไม่ติ๊ก ลูกค้าจะได้ส่วนลดของทุกรุ่นรวมกัน</p>
      <ul>
        {others.map(other => <li key={other.code}>
          <label className="checkbox"><input type="checkbox" name="tentDiscountBlock" value={other.code} disabled={blocksMe(other)}
            checked={!blocksMe(other) && blocks.includes(other.code)}
            onChange={event => setBlocks(current => event.target.checked ? [...current,other.code] : current.filter(item => item !== other.code))}/>
            <span>{other.name}{blocksMe(other) && <small className="muted"> · รุ่นนั้นตั้งให้รุ่นนี้ไม่ได้ส่วนลดอยู่แล้ว จึงเลือกกลับไม่ได้</small>}</span></label>
        </li>)}
      </ul>
    </div>}
    {pairs.length > 0 && !duplicate && <div className="tent-tier-example">
      <strong>เช่าคู่กันในล็อกเดียว (ผู้ใหญ่ {pairAdults} คน · อย่างละ 1 ชิ้น · 1 คืน)</strong>
      <ul>
        {pairs.map(({other,total,note}) => <li key={other.code}>รุ่นนี้ + {other.name} → ลดรวม {baht(total)} บาท <small className="muted">({note})</small></li>)}
      </ul>
      <p className="small muted">ตัวเลขนี้ใช้ค่าที่บันทึกไว้ของรุ่นอื่น และค่าที่กำลังแก้ของรุ่นนี้</p>
    </div>}
  </fieldset>
}
