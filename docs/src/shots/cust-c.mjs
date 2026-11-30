// Part C: reschedule screen (not saved), whole camp tab, mobile views, admin slip review of the sample (no approve), exploration of walk-in and cafe
import { openPage, sleep, tryDo, outDir } from './cdp.mjs'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
const p = await openPage()
const ref = readFileSync(join(outDir, '..', 'ref.txt'), 'utf8').trim()
const log = async (tag, root, n = 1300) => console.log('--- ' + tag + '\n' + await p.describe(root || 'main', n))
const lookup = async () => { await p.goto('/booking', 2500); await p.fill('main input', ref, 0); await p.fill('main input', '0812345678', 1); await p.clickText('ค้นหาการจอง', { selector: 'button' }); await sleep(3500) }

await p.viewport(1440, 900)
await lookup()
await tryDo('reschedule', async () => { await p.clickText('เลื่อนวัน / แก้ไขล็อก', { selector: 'button' }); await sleep(3000); await p.scrollTo(0); await p.shot('c-reschedule') })
await p.goto('/', 3000)
await tryDo('whole', async () => { await p.clickText('เหมาลาน', { exact: false, selector: 'button' }); await sleep(2200); await p.scrollTo(200); await p.shot('c-wholecamp') })
await p.eval('sessionStorage.clear()')

// mobile
await p.viewport(390, 844, { mobile: true, dpr: 2 })
await p.goto('/', 3500); await p.shot('m-home')
await tryDo('m-pick', async () => { await p.clickText('C05', { selector: 'button.tent' }); await sleep(900); await p.shot('m-picked') })
await tryDo('m-guest', async () => { await p.scrollTo(0); await p.click('button.search-field', 1); await sleep(900); await p.shot('m-guests'); await p.closeDlg() })
await p.eval('sessionStorage.clear()')
await tryDo('m-lookup', async () => { await lookup(); await p.scrollTo(0); await p.shot('m-lookup') })

// admin: slip review of the sample booking
await p.viewport(1440, 900)
await p.goto('/admin?section=bookings', 2500); await p.shot('a-book-review')
await p.goto('/admin?section=bookings&q=' + ref, 2500)
const view = await p.eval(`(()=>{const a=document.querySelector('a[href*="view="]');return a?a.getAttribute('href'):null})()`)
console.log('view', view)
await tryDo('approve', async () => { await p.clickText('อนุมัติ', { selector: 'button' }); await sleep(800); await p.shot('a-book-approve'); await p.closeDlg() })
await tryDo('cancel', async () => { await p.clickText('ยกเลิก', { selector: 'button' }); await sleep(800); await p.shot('a-book-cancel'); await p.closeDlg() })
if (view) {
  await p.goto(view, 2200); await p.shot('a-book-view'); await log('book view', 'dialog[open]', 1500)
  await p.dlgScroll(99999); await p.shot('a-book-view2')
  await tryDo('slip', async () => { await p.clickText('ขยาย', { exact: false, selector: 'dialog[open] button,dialog[open] a' }); await sleep(1800); await p.shot('a-book-slip') })
}
await p.goto('/admin?section=bookings&status=all', 2500); await p.shot('a-book-list')

// exploration
await p.goto('/admin?section=checkin&walkin=1', 3000); await p.shot('a-walkin-1'); await log('walkin', 'dialog[open]', 2200)
await p.goto('/admin?section=cafe&tab=sales', 3000); await p.shot('a-cafe-sales'); await log('cafe sales', 'main', 2200)
await p.goto('/admin?section=checkin&status=all', 2500)
console.log(await p.eval(`[...document.querySelectorAll('tbody tr')].slice(0,12).map(r=>r.innerText.replace(/[\\n\\t ]+/g,' ').slice(0,110)).join(' || ')`))
p.close()
