'use client'

import './cafe.css'
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { AdminIcon } from './admin-icon'
import { useConfirm } from '../confirm-dialog'
import { saveCafeMenuAction } from './cafe-actions'

/*
  Cafe drink orders for one sales round. The orders never go to the server: the round lives in this browser's
  localStorage, so a refresh keeps it, but each phone or tablet only sees its own orders. Clearing the round empties
  the orders. The menu of drinks to tap is the one thing kept in the database (lib/cafe-menu.js), so every device
  shares it.
*/

const roundKey = 'trunkhill-cafe-round'

const statuses = { waiting:'รอทำ', making:'กำลังทำ', done:'เสร็จแล้ว' }
const methods = { cash:'เงินสด', transfer:'โอน / QR' }
// Sweetness per drink, in percent of the usual sugar. Left unpicked when it does not matter for the drink.
const sweetLevels = [0,25,50,75,100]
// What the barista needs besides the drink: sweetness, then the free-text note.
const lineDetail = line => [line.sweet != null && 'หวาน ' + line.sweet + '%', line.note].filter(Boolean).join(' · ')
const tabs = [['dashboard','ภาพรวม','dashboard'],['monitor','ออเดอร์','cafeOrders'],['sales','รายได้ / การขาย','revenue']]

const number = new Intl.NumberFormat('th-TH')
const baht = value => number.format(value) + ' บาท'
const pad = value => String(value).padStart(2,'0')
const clock = iso => { const date = new Date(iso); return pad(date.getHours()) + ':' + pad(date.getMinutes()) }
const stamp = iso => { const date = new Date(iso); return `${pad(date.getDate())}/${pad(date.getMonth()+1)}/${date.getFullYear()} ${clock(iso)}` }
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2,7)
const whole = (value, min, max) => Math.min(max,Math.max(min,Math.round(Number(value) || 0)))
const text = (value, max) => typeof value === 'string' ? value.slice(0,max) : ''

const newRound = () => ({ id:newId(), startedAt:new Date().toISOString(), nextNo:1, orders:[] })

// Whatever was stored is checked line by line, so an old or damaged value cannot break the page.
function cleanLine(line) {
  return { name:text(line?.name,80).trim(), qty:whole(line?.qty,1,99), price:whole(line?.price,0,100000), note:text(line?.note,120),
    sweet:sweetLevels.includes(line?.sweet) ? line.sweet : null, done:line?.done === true }
}
function cleanRound(value) {
  if (!value || typeof value !== 'object' || !Array.isArray(value.orders)) return newRound()
  const orders = value.orders.filter(order => order && Array.isArray(order.lines)).map(order => ({
    id:text(order.id,40) || newId(), no:whole(order.no,1,1e6), at:text(order.at,40) || new Date().toISOString(),
    customer:text(order.customer,60), lines:order.lines.map(cleanLine).filter(line => line.name),
    method:Object.hasOwn(methods,order.method) ? order.method : 'cash', paid:!!order.paid,
    status:Object.hasOwn(statuses,order.status) ? order.status : 'waiting',
  })).filter(order => order.lines.length)
  return { id:text(value.id,40) || newId(), startedAt:text(value.startedAt,40) || new Date().toISOString(),
    nextNo:Math.max(whole(value.nextNo,1,1e6),...orders.map(order => order.no + 1)), orders }
}

function useStored(key, clean) {
  const [value,setValue] = useState(null)
  useEffect(() => {
    const read = () => {
      let stored = null
      try { stored = JSON.parse(localStorage.getItem(key)) } catch {}
      setValue(clean(stored))
    }
    read()
    // Another tab of this browser changed it.
    const sync = event => { if (event.key === key || event.key === null) read() }
    window.addEventListener('storage',sync)
    return () => window.removeEventListener('storage',sync)
  },[key,clean])
  const update = useCallback(change => setValue(previous => {
    const next = typeof change === 'function' ? change(previous) : change
    try { localStorage.setItem(key,JSON.stringify(next)) } catch {}
    return next
  }),[key])
  return [value,update]
}

const orderTotal = order => order.lines.reduce((sum,line) => sum + line.qty * line.price,0)
const orderCups = order => order.lines.reduce((sum,line) => sum + line.qty,0)

export function CafePage({ menu:savedMenu }) {
  const [round,setRound] = useStored(roundKey,cleanRound)
  const [menu,setMenu] = useState(savedMenu)
  const [tab,setTab] = useState('dashboard')
  const confirm = useConfirm()

  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get('tab')
    if (tabs.some(([key]) => key === wanted)) setTab(wanted)
  },[])
  function openTab(key) {
    setTab(key)
    const url = new URL(window.location.href)
    url.searchParams.set('tab',key)
    window.history.replaceState(window.history.state,'',url)
  }

  if (!round) return <section className="panel admin-content"><p className="muted">กำลังโหลดข้อมูลคาเฟ่…</p></section>

  const orders = round.orders
  const active = orders.filter(order => order.status !== 'done').length

  const updateOrder = (id, change) => setRound(current => ({...current,orders:current.orders.map(order => order.id === id ? {...order,...change} : order)}))
  const addOrder = order => setRound(current => ({...current,nextNo:current.nextNo + 1,
    orders:[...current.orders,{...order,id:newId(),no:current.nextNo,at:new Date().toISOString(),status:'waiting'}]}))
  async function removeOrder(order) {
    if (!await confirm({ title:'ลบออเดอร์ #' + order.no + '?', message:'ออเดอร์นี้จะหายไปจากรายการและยอดขายของรอบนี้ กู้คืนไม่ได้',
      items:order.lines.map(line => `${line.qty} × ${line.name}`).concat('ยอดรวม ' + baht(orderTotal(order))),
      confirmLabel:'ลบออเดอร์', cancelLabel:'ไม่ลบ' })) return
    setRound(current => ({...current,orders:current.orders.filter(item => item.id !== order.id)}))
  }
  async function clearRound() {
    const total = orders.reduce((sum,order) => sum + orderTotal(order),0)
    if (!await confirm({ title:'ล้างข้อมูลและเริ่มรอบใหม่?',
      message:'ออเดอร์และยอดขายทั้งหมดของรอบนี้ในเครื่องนี้จะถูกลบ กู้คืนไม่ได้ ควรจดยอดไว้ก่อน รายการเมนูที่ตั้งไว้ยังอยู่',
      items:[`ออเดอร์ ${number.format(orders.length)} รายการ`,`ยอดขาย ${baht(total)}`],
      confirmLabel:'ล้างและเริ่มรอบใหม่', cancelLabel:'ยกเลิก' })) return
    setRound(newRound())
    openTab('sales')
  }

  return <div className="stack admin-content cafe-page">
    <section className="cafe-round">
      <div><strong><AdminIcon name="cafe"/> รอบขายปัจจุบัน</strong>
        <small className="muted">เริ่ม {stamp(round.startedAt)} · {number.format(orders.length)} ออเดอร์ · เก็บในเครื่องนี้เท่านั้น ไม่บันทึกลงระบบ</small></div>
      <button type="button" className="button admin-cancel" onClick={clearRound}><AdminIcon name="policy"/>ล้างข้อมูล / เริ่มรอบใหม่</button>
    </section>
    <div className="cafe-tabs" role="tablist" aria-label="หน้าคาเฟ่">
      {tabs.map(([key,label,icon]) => <button key={key} type="button" role="tab" id={'cafe-tab-' + key} aria-controls={'cafe-panel-' + key}
        aria-selected={tab === key} onClick={() => openTab(key)}>
        <AdminIcon name={icon}/><span>{label}</span>{key === 'monitor' && active > 0 && <b className="cafe-badge" aria-label={active + ' ออเดอร์ยังไม่เสร็จ'}>{active}</b>}
      </button>)}
    </div>
    <div role="tabpanel" id={'cafe-panel-' + tab} aria-labelledby={'cafe-tab-' + tab} className="stack">
      {tab === 'dashboard' ? <CafeDashboard orders={orders} openTab={openTab}/> :
        tab === 'monitor' ? <OrderMonitor orders={orders} updateOrder={updateOrder} openTab={openTab}/> :
        <CafeSales orders={orders} menu={menu} setMenu={setMenu} addOrder={addOrder} updateOrder={updateOrder} removeOrder={removeOrder}/>}
    </div>
  </div>
}

function Metric({ label, value, detail, icon }) {
  return <div className="panel dashboard-metric cafe-metric"><dt>{label}<AdminIcon name={icon}/></dt>
    <dd><strong>{value}</strong>{detail && <small className="muted">{detail}</small>}</dd></div>
}

function CafeDashboard({ orders, openTab }) {
  const sum = list => list.reduce((total,order) => total + orderTotal(order),0)
  const paid = orders.filter(order => order.paid)
  const count = status => orders.filter(order => order.status === status).length
  const cups = orders.reduce((total,order) => total + orderCups(order),0)
  const best = useMemo(() => {
    const items = new Map()
    for (const order of orders) for (const line of order.lines) {
      const item = items.get(line.name) || { name:line.name, qty:0, amount:0 }
      item.qty += line.qty
      item.amount += line.qty * line.price
      items.set(line.name,item)
    }
    return [...items.values()].sort((a,b) => b.qty - a.qty || b.amount - a.amount).slice(0,8)
  },[orders])
  const top = best[0]?.qty || 1

  return <>
    <dl className="dashboard-metrics cafe-metrics">
      <Metric label="รายได้รวม" value={baht(sum(orders))} detail={`รับแล้ว ${baht(sum(paid))} · ค้างรับ ${baht(sum(orders) - sum(paid))}`} icon="revenue"/>
      <Metric label="จำนวนออเดอร์" value={number.format(orders.length)} detail={`${number.format(cups)} แก้ว`} icon="bookings"/>
      <Metric label="กำลังดำเนินการ" value={number.format(count('waiting') + count('making'))} detail={`รอทำ ${count('waiting')} · กำลังทำ ${count('making')}`} icon="pending"/>
      <Metric label="เสร็จแล้ว" value={number.format(count('done'))} detail="ทำเสร็จและส่งแล้ว" icon="confirmed"/>
    </dl>
    <div className="cafe-dashboard-grid">
      <section className="panel stack">
        <h2><AdminIcon name="cafe"/> เมนูขายดี</h2>
        {best.length ? <ol className="cafe-best">{best.map((item,index) => <li key={item.name}>
          <span className="cafe-rank">{index + 1}</span>
          <div><strong>{item.name}</strong><small className="muted">{number.format(item.qty)} แก้ว · {baht(item.amount)}</small>
            <meter min="0" max={top} value={item.qty} aria-label={item.name + ' ' + item.qty + ' แก้ว'}/></div>
        </li>)}</ol> : <p className="muted">ยังไม่มีออเดอร์ในรอบนี้ <button type="button" className="text-button" onClick={() => openTab('sales')}>เพิ่มออเดอร์ →</button></p>}
      </section>
      <section className="panel stack">
        <h2><AdminIcon name="payment"/> แยกตามการชำระเงิน</h2>
        <dl className="dashboard-revenue">
          {Object.entries(methods).map(([key,label]) => <div key={key}><dt>{label} (รับแล้ว)</dt><dd>{baht(sum(paid.filter(order => order.method === key)))}</dd></div>)}
          <div><dt>ยังไม่ชำระ {number.format(orders.length - paid.length)} ออเดอร์</dt><dd>{baht(sum(orders) - sum(paid))}</dd></div>
          <div className="dashboard-revenue-total"><dt>รวมทั้งหมด</dt><dd>{baht(sum(orders))}</dd></div>
        </dl>
      </section>
    </div>
  </>
}

function useNow() {
  const [now,setNow] = useState(() => Date.now())
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()),30000); return () => clearInterval(timer) },[])
  return now
}

const monitorFilters = [['open','ยังไม่เสร็จ',order => order.status !== 'done'],['waiting','รอทำ',order => order.status === 'waiting'],
  ['making','กำลังทำ',order => order.status === 'making'],['done','เสร็จแล้ว',order => order.status === 'done'],['all','ทั้งหมด',() => true]]

function OrderMonitor({ orders, updateOrder, openTab }) {
  const [filter,setFilter] = useState('open')
  const now = useNow()
  const [,,test] = monitorFilters.find(([key]) => key === filter)
  // Oldest first while waiting to be made; finished orders show the latest first.
  const shown = orders.filter(test).sort((a,b) => filter === 'done' ? b.no - a.no : a.no - b.no)
  // Ticking a drink as made: the first tick starts the order ("กำลังทำ"), the last one finishes it ("เสร็จแล้ว"), and
  // taking a tick off a finished order puts it back to "กำลังทำ". The status buttons still set any status by hand.
  function tick(order, index) {
    const lines = order.lines.map((line,at) => at === index ? {...line,done:!line.done} : line)
    const status = lines.every(line => line.done) ? 'done' : lines.some(line => line.done) || order.status === 'done' ? 'making' : order.status
    updateOrder(order.id,{lines,status})
  }
  return <>
    <div className="cafe-chips" role="group" aria-label="กรองสถานะออเดอร์">
      {monitorFilters.map(([key,label,match]) => <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}>
        {label} <b>{orders.filter(match).length}</b></button>)}
    </div>
    {shown.length ? <ul className="cafe-orders" role="list">{shown.map(order => {
      const minutes = Math.max(0,Math.floor((now - new Date(order.at)) / 60000))
      return <li key={order.id} className="panel cafe-order" data-status={order.status}>
        <header>
          <strong className="cafe-order-no">#{order.no}</strong>
          <span className="cafe-order-meta">{clock(order.at)} · {minutes < 1 ? 'เพิ่งสั่ง' : minutes + ' นาทีที่แล้ว'}{order.customer && <> · <b>{order.customer}</b></>}</span>
          <span className={'admin-status cafe-status-' + order.status}>{statuses[order.status]}</span>
        </header>
        <ul className="cafe-order-lines" role="list">{order.lines.map((line,index) => <li key={index} data-done={line.done || undefined}>
          <label><input type="checkbox" checked={line.done} onChange={() => tick(order,index)} aria-label={'ทำแล้ว ' + line.qty + ' × ' + line.name}/>
            <b>{line.qty} ×</b> <span>{line.name}{lineDetail(line) && <small>{lineDetail(line)}</small>}</span></label>
        </li>)}</ul>
        <p className="cafe-order-pay small"><span className={'admin-status ' + (order.paid ? 'confirmed' : 'pending')}>{order.paid ? 'ชำระแล้ว' : 'ยังไม่ชำระ'}</span>
          {methods[order.method]} · {baht(orderTotal(order))}</p>
        <div className="cafe-status-buttons" role="group" aria-label={'สถานะออเดอร์ #' + order.no}>
          {Object.entries(statuses).map(([key,label]) => <button key={key} type="button" data-status={key} aria-pressed={order.status === key}
            onClick={() => updateOrder(order.id,{status:key})}>{label}</button>)}
        </div>
      </li>
    })}</ul> : <section className="panel cafe-empty"><p className="muted">{orders.length ? 'ไม่มีออเดอร์ในสถานะนี้' : 'ยังไม่มีออเดอร์ในรอบนี้'}</p>
      <button type="button" className="button" onClick={() => openTab('sales')}><AdminIcon name="add"/>เพิ่มออเดอร์</button></section>}
  </>
}


function CafeSales({ orders, menu, setMenu, addOrder, updateOrder, removeOrder }) {
  const [lines,setLines] = useState([])
  const [customer,setCustomer] = useState('')
  const [method,setMethod] = useState('cash')
  const [paid,setPaid] = useState(true)
  const [error,setError] = useState('')
  const [saved,setSaved] = useState(0)
  const [listFilter,setListFilter] = useState('all')
  // The drink open in the popup: picked from the menu, typed in, or a line of the order being changed.
  const [item,setItem] = useState(null)
  const editor = useRef(null)
  // The menu editor sits under the order form; this opens it and brings it into view.
  function openEditor() {
    const details = editor.current
    if (!details) return
    details.open = true
    // Stops below the bars that stay at the top of the screen (admin header and cafe tabs), so the heading shows.
    const covered = Math.max(0,...[...document.querySelectorAll('.admin-top,.cafe-tabs')].map(bar => bar.getBoundingClientRect().bottom))
    window.scrollTo({ top:window.scrollY + details.getBoundingClientRect().top - covered - 12, behavior:'smooth' })
  }

  const pick = menuItem => { setError(''); setItem({ name:menuItem.name, price:menuItem.price, qty:1, sweet:null, note:'', custom:false }) }
  const typeIn = () => { setError(''); setItem({ name:'', price:'', qty:1, sweet:null, note:'', custom:true }) }
  // A changed line replaces itself; a new one joins an identical line already in the order, or is added at the end.
  function keep(line) {
    setLines(current => {
      if (line.key) return current.map(row => row.key === line.key ? line : row)
      const same = current.find(row => row.name === line.name && row.price === line.price && row.sweet === line.sweet && row.note === line.note)
      return same ? current.map(row => row === same ? {...row,qty:Math.min(99,row.qty + line.qty)} : row) : [...current,{...line,key:newId()}]
    })
    setItem(null)
  }
  const total = lines.reduce((sum,line) => sum + line.qty * line.price,0)

  function submit(event) {
    event.preventDefault()
    if (!lines.length) return setError('เลือกเมนูหรือเพิ่มรายการอย่างน้อย 1 รายการ')
    addOrder({ customer:customer.trim().slice(0,60), method, paid, lines:lines.map(cleanLine) })
    // The next customer starts from the usual choice again, so a transfer or an unpaid order is never carried over by mistake.
    setLines([]); setCustomer(''); setMethod('cash'); setPaid(true); setError(''); setSaved(count => count + 1)
  }

  const listed = [...orders].filter(order => listFilter === 'all' || (listFilter === 'unpaid' ? !order.paid : order.paid)).sort((a,b) => b.no - a.no)
  const unpaid = orders.filter(order => !order.paid).length

  return <>
    <section className="panel stack cafe-new-order">
      <h2><AdminIcon name="add"/> เพิ่มออเดอร์ลูกค้า</h2>
      <form className="stack" onSubmit={submit} noValidate>
        <div>
          <div className="cafe-picks-head"><h3>แตะเมนูเพื่อเพิ่ม</h3>
            <button type="button" className="button secondary" onClick={openEditor}><AdminIcon name="edit"/>เพิ่ม / แก้เมนู</button></div>
          <div className="cafe-menu-picks">{menu.filter(item => item.name.trim()).map(item => <button key={item.id} type="button" onClick={() => pick(item)}>
            <span>{item.name}</span><small>{baht(item.price)}</small></button>)}
            <button type="button" className="cafe-custom-pick" onClick={typeIn}><AdminIcon name="add"/><span>พิมพ์เมนูเอง</span></button>
          </div>
        </div>
        {lines.length > 0 && <div className="stack cafe-cart-box">
          <ul className="cafe-cart" role="list">{lines.map(line => <li key={line.key}>
            <button type="button" className="cafe-cart-row" onClick={() => setItem(line)} aria-label={'แก้ ' + line.qty + ' × ' + line.name}>
              <b>{line.qty} ×</b><span>{line.name}{lineDetail(line) && <small>{lineDetail(line)}</small>}</span><strong>{baht(line.qty * line.price)}</strong>
            </button>
            <button type="button" className="button secondary" aria-label={'นำ ' + line.name + ' ออก'} onClick={() => setLines(current => current.filter(row => row.key !== line.key))}><AdminIcon name="trash"/></button>
          </li>)}</ul>
          <p className="small muted">แตะรายการเพื่อแก้จำนวน ความหวาน หรือรายละเอียด</p>
        </div>}
        <label>ชื่อลูกค้า / โต๊ะ (ไม่บังคับ)<input value={customer} onChange={event => setCustomer(event.target.value)} maxLength={60} placeholder="เช่น โต๊ะ 3 หรือ ล็อก A5"/></label>
        <div className="cafe-pay-fields">
          <fieldset><legend>วิธีชำระเงิน</legend><div className="cafe-segment">{Object.entries(methods).map(([key,label]) =>
            <label key={key}><input type="radio" name="cafe-method" checked={method === key} onChange={() => setMethod(key)}/><span>{label}</span></label>)}</div></fieldset>
          <fieldset><legend>สถานะการชำระ</legend><div className="cafe-segment">{[[true,'ชำระแล้ว'],[false,'ยังไม่ชำระ']].map(([value,label]) =>
            <label key={label}><input type="radio" name="cafe-paid" checked={paid === value} onChange={() => setPaid(value)}/><span>{label}</span></label>)}</div></fieldset>
        </div>
        {error && <p className="notice error" role="alert">{error}</p>}
        {saved > 0 && !lines.length && !error && <p className="notice" role="status" key={saved}>บันทึกออเดอร์แล้ว ส่งไปที่หน้าออเดอร์ สถานะ “รอทำ”</p>}
        <div className="cafe-submit"><span>ยอดรวม <strong>{baht(total)}</strong></span>
          <button className="button" disabled={!lines.length}><AdminIcon name="save"/>บันทึกออเดอร์</button></div>
      </form>
      <MenuEditor menu={menu} setMenu={setMenu} editorRef={editor}/>
    </section>
    {item && <CafeItemDialog item={item} onSave={keep} onClose={() => setItem(null)}/>}

    <section className="panel stack">
      <div className="dashboard-section-head"><h2><AdminIcon name="bookings"/> ออเดอร์ในรอบนี้</h2>
        <div className="cafe-chips" role="group" aria-label="กรองการชำระเงิน">
          {[['all','ทั้งหมด',orders.length],['unpaid','ยังไม่ชำระ',unpaid],['paid','ชำระแล้ว',orders.length - unpaid]].map(([key,label,count]) =>
            <button key={key} type="button" aria-pressed={listFilter === key} onClick={() => setListFilter(key)}>{label} <b>{count}</b></button>)}
        </div></div>
      {listed.length ? <ul className="cafe-sales-list" role="list">{listed.map(order => <li key={order.id}>
        <div className="cafe-sale-head"><strong>#{order.no}</strong><span className="muted small">{clock(order.at)}{order.customer && ' · ' + order.customer}</span>
          <span className={'admin-status cafe-status-' + order.status}>{statuses[order.status]}</span></div>
        <ul className="cafe-sale-lines" role="list">{order.lines.map((line,index) => <li key={index}>
          <span>{line.qty} × {line.name}{lineDetail(line) && <small className="muted"> ({lineDetail(line)})</small>}</span>
          <span className="muted">{line.qty} × {number.format(line.price)} = {baht(line.qty * line.price)}</span></li>)}</ul>
        <div className="cafe-sale-foot">
          <strong>{baht(orderTotal(order))}</strong>
          <select aria-label={'วิธีชำระเงิน ออเดอร์ #' + order.no} value={order.method} onChange={event => updateOrder(order.id,{method:event.target.value})}>
            {Object.entries(methods).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select>
          <button type="button" className={'button ' + (order.paid ? 'secondary' : 'booking-approve')} onClick={() => updateOrder(order.id,{paid:!order.paid})}
            aria-label={(order.paid ? 'เปลี่ยนเป็นยังไม่ชำระ' : 'บันทึกว่าชำระแล้ว') + ' ออเดอร์ #' + order.no}>
            {order.paid ? <><AdminIcon name="confirmed"/>ชำระแล้ว</> : 'รับเงินแล้ว'}</button>
          <button type="button" className="button admin-cancel" onClick={() => removeOrder(order)} aria-label={'ลบออเดอร์ #' + order.no}><AdminIcon name="trash"/>ลบ</button>
        </div>
      </li>)}</ul> : <p className="muted">ยังไม่มีออเดอร์{listFilter !== 'all' && 'ในกลุ่มนี้'}</p>}
    </section>
  </>
}

// Quick notes the barista often needs; tapping one adds it to the note or takes it out.
const noteChips = ['น้ำแข็งน้อย','ไม่ใส่น้ำแข็ง','แยกน้ำแข็ง','ใส่แก้วกลับบ้าน']

// One drink in a popup: how many cups, how sweet and any note, then added to the order (or the changed line kept).
function CafeItemDialog({ item, onSave, onClose }) {
  const dialog = useRef(null)
  const [draft,setDraft] = useState({ ...item, price:String(item.price) })
  const [error,setError] = useState('')
  useEffect(() => { if (!dialog.current.open) dialog.current.showModal() },[])
  const set = change => { setError(''); setDraft(current => ({...current,...change})) }
  const qty = whole(draft.qty,1,99), price = whole(draft.price,0,100000)
  const notes = draft.note.split(',').map(part => part.trim()).filter(Boolean)
  const toggleNote = chip => set({ note:(notes.includes(chip) ? notes.filter(part => part !== chip) : [...notes,chip]).join(', ').slice(0,120) })
  function save(event) {
    event.preventDefault()
    if (!draft.name.trim()) return setError('ใส่ชื่อเมนู')
    if (draft.price === '') return setError('ใส่ราคาต่อแก้ว')
    onSave({ ...cleanLine(draft), key:item.key, custom:draft.custom })
  }
  return <dialog ref={dialog} className="dialog admin-dialog cafe-item-dialog" aria-labelledby="cafe-item-title" onCancel={event => { event.preventDefault(); onClose() }}>
    <header className="admin-dialog-header">
      <h2 id="cafe-item-title">{draft.custom ? 'พิมพ์เมนูเอง' : draft.name}</h2>
      <button type="button" className="button secondary" aria-label="ปิดหน้าต่าง" onClick={onClose}><AdminIcon name="close"/></button>
    </header>
    <form className="stack cafe-item-form" onSubmit={save} noValidate>
      {draft.custom ? <div className="cafe-item-custom">
        <label>ชื่อเมนู<input value={draft.name} onChange={event => set({name:event.target.value})} maxLength={80} placeholder="ชื่อเครื่องดื่ม" autoFocus/></label>
        <label>ราคา/แก้ว<input type="number" inputMode="numeric" min="0" max="100000" value={draft.price} onChange={event => set({price:event.target.value})}/></label>
      </div> : <p className="muted">{baht(price)} / แก้ว</p>}
      <div className="cafe-qty cafe-item-qty">
        <span className="cafe-label">จำนวนแก้ว</span>
        <div><button type="button" aria-label="ลดจำนวน" onClick={() => set({qty:Math.max(1,qty - 1)})}>−</button>
          <input type="number" inputMode="numeric" min="1" max="99" value={draft.qty} aria-label="จำนวนแก้ว" onChange={event => set({qty:event.target.value})} onBlur={() => set({qty})}/>
          <button type="button" aria-label="เพิ่มจำนวน" onClick={() => set({qty:Math.min(99,qty + 1)})}>+</button></div>
      </div>
      <fieldset className="cafe-sweet"><legend>ความหวาน</legend>
        <div>{sweetLevels.map(level =>
          <button key={level} type="button" aria-pressed={draft.sweet === level} onClick={() => set({sweet:draft.sweet === level ? null : level})}>{level}%</button>)}</div>
      </fieldset>
      <fieldset className="cafe-notes"><legend>รายละเอียด</legend>
        <div className="cafe-note-chips">{noteChips.map(chip =>
          <button key={chip} type="button" aria-pressed={notes.includes(chip)} onClick={() => toggleNote(chip)}>{chip}</button>)}</div>
        <input value={draft.note} onChange={event => set({note:event.target.value})} maxLength={120} placeholder="พิมพ์เพิ่มเติม (ไม่บังคับ)" aria-label="รายละเอียดเพิ่มเติม"/>
      </fieldset>
      {error && <p className="notice error" role="alert">{error}</p>}
      <div className="cafe-item-foot"><span>รวม <strong>{baht(qty * price)}</strong></span>
        <button className="button"><AdminIcon name={item.key ? 'save' : 'add'}/>{item.key ? 'บันทึกการแก้ไข' : 'เพิ่มลงออเดอร์'}</button></div>
    </form>
  </dialog>
}

// The menu is edited as a draft and saved for every device at once with "บันทึกเมนู".
function MenuEditor({ menu, setMenu, editorRef }) {
  const [draft,setDraft] = useState(menu)
  const [error,setError] = useState('')
  const [done,setDone] = useState(false)
  const [saving,startSaving] = useTransition()
  const changed = JSON.stringify(draft) !== JSON.stringify(menu)
  const edit = change => { setError(''); setDone(false); setDraft(change) }
  const change = (id, value) => edit(current => current.map(item => item.id === id ? {...item,...value} : item))
  function save() {
    startSaving(async () => {
      try {
        const result = await saveCafeMenuAction(draft.map(({id,name,price}) => ({ id, name, price:whole(price,0,100000) })))
        if (result?.error) return setError(result.error)
        setMenu(result.menu); setDraft(result.menu); setDone(true)
      } catch { setError('บันทึกเมนูไม่สำเร็จ ลองอีกครั้ง') }
    })
  }
  return <details ref={editorRef} className="cafe-menu-editor" open={!menu.length || undefined}>
    <summary>จัดการรายการเมนูและราคา ({menu.length})</summary>
    <p className="small muted">เมนูใช้ร่วมกันทุกเครื่อง แก้แล้วกด “บันทึกเมนู” การแก้ราคาไม่เปลี่ยนออเดอร์ที่บันทึกไปแล้ว</p>
    {draft.length ? <ul className="cafe-menu-rows" role="list">{draft.map(item => <li key={item.id}>
      <label>ชื่อเมนู<input value={item.name} maxLength={80} onChange={event => change(item.id,{name:event.target.value})}/></label>
      <label>ราคา/แก้ว<input type="number" inputMode="numeric" min="0" max="100000" value={item.price}
        onChange={event => change(item.id,{price:event.target.value === '' ? '' : whole(event.target.value,0,100000)})}/></label>
      <button type="button" className="button secondary" aria-label={'ลบเมนู ' + (item.name || 'นี้')} onClick={() => edit(current => current.filter(row => row.id !== item.id))}><AdminIcon name="trash"/></button>
    </li>)}</ul> : <p className="muted">ยังไม่มีเมนู กด “เพิ่มเมนู” แล้วบันทึก</p>}
    <div className="cafe-menu-actions">
      <button type="button" className="button secondary" onClick={() => edit(current => [...current,{ id:'new-' + newId(), name:'', price:0 }])}><AdminIcon name="add"/>เพิ่มเมนู</button>
      {changed && <button type="button" className="button secondary" disabled={saving} onClick={() => edit(menu)}>ยกเลิกที่แก้</button>}
      <button type="button" className="button" disabled={!changed || saving} onClick={save}><AdminIcon name="save"/>{saving ? 'กำลังบันทึก…' : 'บันทึกเมนู'}</button>
    </div>
    {error && <p className="notice error" role="alert">{error}</p>}
    {done && !changed && <p className="notice" role="status">บันทึกเมนูแล้ว ทุกเครื่องจะเห็นเมนูนี้เมื่อเปิดหน้าคาเฟ่ใหม่</p>}
    {changed && <p className="small muted">ยังไม่ได้บันทึก แถวที่ไม่มีชื่อเมนูจะถูกตัดออกตอนบันทึก</p>}
  </details>
}
