'use client'
// The customer map styles are scoped under .customer-ui, so the admin's own styles are not touched.
import '../customer-ui.css'
import { useRef, useState } from 'react'
import { ActionForm } from '../pending-ui'
import { useConfirm } from '../confirm-dialog'
import { I18nProvider } from '../i18n'
import { TentList, TentMap } from '../tent-map'
import { formatDate } from '../../lib/date-format'
import { AdminIcon } from './admin-icon'

// Changing the booking's plot from the check-in day on: pick which of its plots moves, tap a free plot on the camp map
// (booked plots with pets show a paw), then confirm. The price stays as booked. See lib/plot-move.js.
export function PlotMove({ action, options, moves }) {
  const [open, setOpen] = useState(false)
  const [from, setFrom] = useState(options.plots[0]?.code ?? '')
  const [to, setTo] = useState('')
  const form = useRef(null)
  const confirm = useConfirm()
  const rows = options.rows
  const target = rows.find(row => row.code === to)
  const source = options.plots.find(plot => plot.code === from)
  const hasMap = rows.some(row => row.map_x != null || row.map_shape)
  const nights = options.from === options.to ? 'คืนวันที่ ' + formatDate(options.from) : 'คืนวันที่ ' + formatDate(options.from) + ' – ' + formatDate(options.to)
  const pick = (row, value) => { if (!row.own) setTo(value ? row.code : '') }

  async function submit() {
    if (!source || !target) return
    const accepted = await confirm({
      title:`ย้ายจาก ${source.name} ไป ${target.name}?`,
      message:`ย้ายตั้งแต่${nights} ราคาค่าจองคงเดิม อุปกรณ์ที่เช่าไว้กับ ${source.name} ย้ายไปด้วย และ ${source.name} ว่างให้จองทันที`,
      confirmLabel:'ยืนยันย้ายล็อก',
      cancelLabel:'กลับ',
      tone:'approve',
    })
    if (accepted) form.current?.requestSubmit()
  }

  return <section className="checkout-item stack plot-move">
    <h3><AdminIcon name="move"/> เปลี่ยนล็อก</h3>
    {moves.length > 0 && <ul className="plot-move-history">{moves.map((move, index) => <li key={index}>
      ย้ายจาก <strong>{move.from_name}</strong> ไป <strong>{move.to_name}</strong> ตั้งแต่คืนวันที่ {formatDate(move.from_night)}
      <small className="muted"> · โดย{move.who === 'manager' ? 'ผู้จัดการ' : 'แอดมิน'}</small></li>)}</ul>}
    {!open ? <div className="actions">
      <button type="button" className="button secondary" onClick={() => setOpen(true)}><AdminIcon name="move"/>เลือกล็อกใหม่บนผัง</button>
    </div> : <>
      <p className="small muted">ย้าย{nights} · ราคาค่าจองคงเดิม · แตะล็อกที่ว่างบนผังเพื่อเลือก</p>
      {options.plots.length > 1 && <div className="checkin-tabs" role="group" aria-label="ล็อกที่จะย้าย">
        {options.plots.map(plot => <button type="button" key={plot.code} aria-pressed={from === plot.code}
          onClick={() => { setFrom(plot.code); setTo('') }}>ย้าย {plot.name}</button>)}
      </div>}
      <div className="customer-ui plot-move-map">
        <I18nProvider lang="th">
          {hasMap ? <TentMap rows={rows} counts={to ? { [to]:1 } : {}} ready busy={false} onSelect={pick}
            mapVersion={options.mapVersion} current={from} label="เลือกล็อกใหม่บนผัง"/>
            : <TentList rows={rows} counts={to ? { [to]:1 } : {}} ready busy={false} onSelect={pick}/>}
        </I18nProvider>
      </div>
      <p className="notice" role="status">{target ? <>ย้าย <strong>{source?.name}</strong> → <strong>{target.name}</strong></> : `ยังไม่ได้เลือกล็อกใหม่ (${source?.name} คือล็อกเดิม)`}</p>
      <ActionForm action={action} ref={form} className="actions">
        <input type="hidden" name="from" value={from}/><input type="hidden" name="to" value={to}/>
        <button type="button" className="button" disabled={!target} onClick={submit}><AdminIcon name="move"/>ย้ายล็อก</button>
        <button type="button" className="button secondary" onClick={() => { setOpen(false); setTo('') }}>ปิด</button>
      </ActionForm>
    </>}
  </section>
}
