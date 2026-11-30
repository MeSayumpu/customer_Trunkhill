// New admin features. Creates ONE sample walk-in booking for today (วิชัย ทองดี / 0812345679) and saves a draft check-out bill on it only.
import { openPage, sleep, tryDo, outDir } from './cdp.mjs'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
const p = await openPage()
await p.viewport(1440, 900)
const only = process.argv.slice(2)
const want = n => !only.length || only.includes(n)
const log = async (tag, root, n = 1500) => console.log('--- ' + tag + '\n' + await p.describe(root || 'main', n))
const D = 'dialog[open]'

if (want('walkin')) await tryDo('walkin', async () => {
  await p.goto('/admin?section=checkin&walkin=1', 3500)
  await p.fill(D + ' input[type=number]', '1', 3)
  await p.click(D + ' input[name=petKind]', 0)
  const picked = await p.eval(`(()=>{const b=[...document.querySelectorAll('dialog[open] button.tent')].filter(b=>!b.disabled&&b.getAttribute('aria-disabled')!=='true'&&/^A/.test(b.innerText.trim())).slice(0,2);b.forEach(x=>x.click());return b.map(x=>x.innerText.trim()).join(',')})()`)
  console.log('picked', picked); await sleep(1500)
  await p.dlgScroll(0); await p.shot('a-walkin-1')
  await p.dlgScroll(560); await p.shot('a-walkin-2')
  await p.fill(D + ' input[name=guest]', 'วิชัย ทองดี'); await p.fill(D + ' input[name=phone]', '0812345679')
  await p.click(D + ' input[name=pay]', 2)
  await p.dlgScroll(99999); await p.shot('a-walkin-3'); await log('walkin filled', D, 900)
  await p.clickText('ยืนยันจองหน้างาน', { exact: false, selector: D + ' button' })
  await sleep(6000); await p.settle(2000)
  const url = await p.eval('location.search'); console.log('after walkin', url)
  writeFileSync(join(outDir, '..', 'walkin.txt'), (url.match(/view=([A-F0-9]{20})/) || ['', ''])[1])
  await p.shot('a-walkin-done'); await log('walkin checkin dlg', D, 2500)
})

if (want('move')) await tryDo('move', async () => {
  const id = (await import('node:fs')).readFileSync(join(outDir, '..', 'walkin.txt'), 'utf8').trim()
  await p.goto('/admin?section=checkin&status=all&view=' + id, 3000)
  await p.shot('a-checkin-dlg'); await p.dlgScroll(430); await p.shot('a-checkin-dlg2')
  await p.eval(`(()=>{const d=document.querySelector('dialog[open]');const h=[...d.querySelectorAll('h2,h3,h4,strong,legend,summary')].find(e=>e.innerText.includes('เปลี่ยนล็อก'));if(h)h.scrollIntoView({block:'start'})})()`); await sleep(600)
  await p.shot('a-move-1')
  await p.clickText('เลือกล็อกใหม่บนผัง', { exact: false, selector: D + ' button' }); await sleep(1500)
  await log('move open', 'body', 900)
  const to = await p.eval(`(()=>{const ds=[...document.querySelectorAll('dialog[open]')];const d=ds[ds.length-1];const b=[...d.querySelectorAll('button.tent')].find(b=>!b.disabled&&b.getAttribute('aria-disabled')!=='true'&&/^C0[3-6]/.test(b.innerText.trim()));if(b){b.click();return b.innerText.trim()}return null})()`)
  console.log('move to', to); await sleep(1200); await p.shot('a-move-2')
  await tryDo('move confirm', async () => { await p.clickText('ย้ายล็อก', { selector: 'button' }); await sleep(1000); await p.shot('a-move-confirm'); await log('move confirm', 'body', 600) })
  await p.closeDlg()
  await p.goto('/admin?section=checkin&status=all&view=' + id, 3000)
  await p.dlgScroll(99999); await p.shot('a-checkin-dlg3')
  await p.goto('/admin?section=checkin&status=all', 2500); await p.shot('a-checkin-all')
})

if (want('checkout')) await tryDo('checkout', async () => {
  const id = (await import('node:fs')).readFileSync(join(outDir, '..', 'walkin.txt'), 'utf8').trim()
  await p.goto('/admin?section=checkout', 2500); await p.shot('a-checkout-list')
  await p.goto('/admin?section=checkout&status=open&view=' + id, 3000)
  await p.shot('a-checkout-top'); await log('checkout dlg', D, 2000)
  const names = await p.eval(`[...document.querySelectorAll('dialog[open] input[name^="units:"]')].map(i=>i.name)`)
  await p.fill(`${D} input[name="${names[0]}"]`, '12'); if (names[1]) await p.fill(`${D} input[name="${names[1]}"]`, '4')
  const dmg = await p.eval(`document.querySelector('dialog[open] input[name^="damage:"]').name`)
  await p.fill(`${D} input[name="${dmg}"]`, '100')
  await p.fill(D + ' textarea[name=note]', 'ตัวอย่าง: หมุดเต็นท์ชำรุด 100 บาท')
  await p.dlgScroll(330); await p.shot('a-checkout-dlg'); await p.dlgScroll(99999); await p.shot('a-checkout-dlg2')
  await p.clickText('บันทึกยอด แล้วไปขั้นถัดไป', { exact: false, selector: D + ' button' })
  await sleep(4500); await p.settle(1500)
  await p.shot('a-checkout-step2'); await log('step2', D, 1500)
  await p.dlgScroll(99999); await p.shot('a-checkout-step2b')
})

if (want('addon')) await tryDo('addon', async () => {
  await p.goto('/admin?section=checkin', 2500)
  const v = await p.eval(`(()=>{const r=[...document.querySelectorAll('tbody tr')].find(r=>/28\\/11\\/2026/.test(r.innerText)&&r.querySelector('a[href*="view="]'));return r?r.querySelector('a[href*="view="]').getAttribute('href'):null})()`)
  console.log('future checkin', v)
  await p.goto(v, 3000); await p.shot('a-addon-admin-1'); await log('future checkin dlg', D, 2000)
  await p.dlgScroll(99999); await p.shot('a-addon-admin-2')
})

if (want('cafe')) await tryDo('cafe', async () => {
  await p.goto('/admin?section=cafe&tab=sales', 3000)
  const order = async (items, who, paid) => {
    for (const [name, sweet] of items) {
      await p.clickText(name, { exact: false, selector: 'main button' }); await sleep(800)
      if (sweet) await tryDo('sweet', () => p.clickText(sweet, { exact: false, selector: 'dialog[open] button,dialog[open] label' }))
      if (name === items[0][0] && who === 'โต๊ะ 3') { await tryDo('note', () => p.clickText('น้ำแข็งน้อย', { exact: false, selector: 'dialog[open] button,dialog[open] label' })); await p.shot('a-cafe-drink'); await log('drink', 'dialog[open]', 700) }
      await p.clickText('เพิ่มลงออเดอร์', { exact: false, selector: 'dialog[open] button' }); await sleep(600)
    }
    await p.fill('input[placeholder^="เช่น โต๊ะ"]', who, 0)
    await p.click('input[name=cafe-paid]', paid ? 0 : 1)
    if (who === 'โต๊ะ 3') { await p.scrollTo(0); await p.shot('a-cafe-sales') }
    await p.clickText('บันทึกออเดอร์', { selector: 'main button' }); await sleep(900)
  }
  await order([['อเมริกาโน่เย็น', '50%'], ['ชาไทยเย็น', '75%']], 'โต๊ะ 3', true)
  await order([['ลาเต้เย็น', '25%']], 'ล็อก A5', false)
  await order([['โกโก้เย็น', '100%'], ['น้ำผึ้งมะนาว', '50%']], 'โต๊ะ 1', true)
  await p.scrollTo(99999); await p.shot('a-cafe-sales2')
  await tryDo('menu', async () => { await p.scrollToText('จัดการรายการเมนูและราคา', 'summary,h2,h3,button,strong'); await p.clickText('จัดการรายการเมนูและราคา', { exact: false, selector: 'summary,button' }); await sleep(600); await p.shot('a-cafe-menu') })
  await p.goto('/admin?section=cafe&tab=monitor', 2500)
  await tryDo('tick', async () => { await p.click('.admin-ui input[type=checkbox], main input[type=checkbox]', 0); await sleep(500) })
  await p.shot('a-cafe-monitor'); await log('monitor', 'main', 900)
  await p.goto('/admin?section=cafe&tab=dashboard', 2500); await p.shot('a-cafe-dashboard')
})
p.close()
