// Read-only admin captures: opens pages and dialogs, never submits a form.
import { openPage, sleep, tryDo } from './cdp.mjs'
const p = await openPage()
await p.viewport(1440, 900)
const only = process.argv.slice(2)
const want = n => !only.length || only.some(o => n.startsWith(o))
const step = async (name, fn) => { if (want(name)) await tryDo(name, fn) }
const A = q => '/admin?' + q
const firstHref = async (pattern, nth = 0) => p.eval(`(()=>{const a=[...document.querySelectorAll('a[href*=${JSON.stringify(pattern)}]')][${nth}];return a?a.getAttribute('href'):null})()`)
const head = async (text, name, offset) => { await p.scrollToText(text, undefined, offset); await p.shot(name) }

await step('a-dash', async () => {
  await p.goto(A('section=dashboard&mode=week'), 2500)
  await p.shot('a-dash-1')
  await head('ปฏิทินการจอง', 'a-dash-2')
  await head('สัดส่วนการใช้บริการ', 'a-dash-4')
  await head('รายได้แยกประเภท', 'a-dash-5')
})
await step('a-book', async () => {
  await p.goto(A('section=bookings'), 2200)
  await p.shot('a-book-list')
  await tryDo('filter', async () => { await p.clickText('ตัวกรองเพิ่ม', { exact: false, selector: 'button' }); await p.scrollTo(0); await p.shot('a-book-filter') })
  await tryDo('expand', async () => { await p.goto(A('section=bookings'), 1800); await p.click('.admin-expand-booking', 1); await sleep(1200); await p.shot('a-book-expand') })
})
await step('a-checkin', async () => {
  await p.goto(A('section=checkin'), 2000); await p.shot('a-checkin-list')
  await p.goto(A('section=checkin&status=done'), 2000); await p.shot('a-checkin-done')
  const v = await firstHref('view=')
  console.log('checkin done view', v)
  if (v) {
    await p.goto(v, 2000); await p.shot('a-checkin-dlg')
    console.log(await p.describe('dialog[open]', 1500))
    await p.dlgScroll(420); await p.shot('a-checkin-dlg2')
    await p.dlgScroll(99999); await p.shot('a-checkin-dlg3')
  }
})
await step('a-checkout', async () => {
  await p.goto(A('section=checkout'), 2000); await p.shot('a-checkout-list')
  const v = await firstHref('section=checkout&status=open&view=')
  if (v) { await p.goto(v, 2000); await p.dlgScroll(330); await p.shot('a-checkout-dlg'); await p.dlgScroll(99999); await p.shot('a-checkout-dlg2') }
  await p.goto(A('section=checkout&status=done'), 2000); await p.shot('a-checkout-done')
  const d = await firstHref('section=checkout&status=done&view=')
  if (d) { await p.goto(d, 2000); await p.shot('a-checkout-done-dlg') }
})
await step('a-blocked', async () => { await p.goto(A('section=blockedPhones'), 2000); await p.shot('a-blocked') })
await step('a-plots', async () => {
  await p.goto(A('section=plots'), 2000); await p.shot('a-plots-list')
  await p.clickText('จัดการโซน', { exact: false, selector: 'summary,button' }); await p.scrollTo(0); await p.shot('a-plots-zones')
  await p.goto(A('section=plots&edit=A01'), 2000); await p.shot('a-plots-edit')
})
await step('a-rooms', async () => {
  await p.goto(A('section=rooms'), 2000); await p.shot('a-rooms-list')
  await p.clickText('ข้อความในหน้าจอง Trunkbox', { exact: false, selector: 'summary,button' }); await p.scrollTo(0); await p.shot('a-rooms-text')
  const e = await firstHref('section=rooms&edit=')
  await p.goto(e, 2000); await p.shot('a-rooms-edit'); await p.dlgScroll(99999); await p.shot('a-rooms-edit2')
})
await step('a-gear', async () => {
  await p.goto(A('section=gear&tab=tents'), 2000); await p.shot('a-gear-tents')
  await tryDo('order', () => head('จัดลำดับการแสดง', 'a-gear-order'))
  await tryDo('preview', async () => { await p.clickText('ดูตัวอย่าง', { selector: 'button' }); await p.shot('a-gear-preview'); await p.closeDlg() })
  await p.goto(A('section=gear&tab=tents&edit=SNOW-PEAK'), 2000); await p.shot('a-gear-edit')
  console.log(await p.describe('dialog[open]', 1500))
  await p.dlgScroll(450); await p.shot('a-gear-edit2')
  await p.dlgScroll(99999); await p.shot('a-gear-edit3')
  await p.goto(A('section=gear&tab=equipment'), 2000); await p.shot('a-gear-equipment')
})
await step('a-map', async () => {
  await p.goto(A('section=plotMap'), 3000); await p.shot('a-map')
  await tryDo('preview', async () => { await p.clickText('พรีวิว', { selector: 'button' }); await sleep(1500); await p.shot('a-map-preview') })
})
await step('a-zone', async () => {
  await p.goto(A('section=zoneMedia&zone=A'), 2500); await p.shot('a-zone-1')
  await head('จุดเด่นและสิ่งอำนวยความสะดวก', 'a-zone-2')
  await head('วิดีโอ', 'a-zone-3')
})
await step('a-set-fac', async () => { await p.goto(A('section=settings&group=facilities'), 2500); await p.scrollTo(500); await p.shot('a-set-facilities2') })
await step('a-set-con', async () => { await p.goto(A('section=settings&group=contacts'), 2500); await p.shot('a-set-contacts'); await head('ที่ตั้งแคมป์', 'a-set-location') })
await step('a-set-wel', async () => { await p.goto(A('section=settings&group=welcome'), 2500); await p.shot('a-set-welcome'); console.log(await p.describe('main', 1500)); await p.scrollTo(450); await p.shot('a-set-welcome-b'); await p.scrollTo(99999); await p.shot('a-set-welcome2') })
await step('a-set-rates', async () => {
  await p.goto(A('section=settings&group=rates'), 2500); await p.shot('a-set-rates-1')
  await tryDo('priority', async () => { await p.clickText('ราคาทับกัน ใช้ราคาไหน?', { exact: false, selector: 'summary' }); await p.scrollTo(0); await p.shot('a-set-rates-priority'); await p.clickText('ราคาทับกัน ใช้ราคาไหน?', { exact: false, selector: 'summary' }) })
  await head('ตั้งราคาลาน', 'a-set-rates-plot')
  await head('ตั้งราคาเหมาลาน', 'a-set-rates-whole')
  await head('คำอธิบายประเภทผู้เข้าพัก', 'a-set-rates-guest')
  await head('ปฏิทินเปิด–ปิดและฤดูกาล', 'a-set-rates-calendar')
  await p.goto(A('section=settings&group=rates&day=2026-12-31&kind=season'), 2500)
  await head('ปฏิทินเปิด–ปิดและฤดูกาล', 'a-set-rates-season')
})
await step('a-set-pay', async () => { await p.goto(A('section=settings&group=payment'), 2500); await p.shot('a-set-payment'); console.log(await p.describe('main', 1500)); await p.scrollTo(520); await p.shot('a-set-payment-b'); await p.scrollTo(99999); await p.shot('a-set-payment2') })
await step('a-set-pol', async () => { await p.goto(A('section=settings&group=policy'), 2500); await p.shot('a-set-policy'); await p.scrollTo(99999); await p.shot('a-set-policy2') })
await step('a-set-staff', async () => { await p.goto(A('section=settings&group=staff'), 2500); await p.shot('a-set-staff') })
await step('a-storage', async () => { await p.goto(A('section=storage'), 3000); await p.shot('a-storage-1'); await head('สำรองข้อมูลการจอง', 'a-storage-2') })
p.close()
