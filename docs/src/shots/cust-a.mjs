// Customer flow part A: home → dates → guests → plots → info dialogs → review → rental → guest form (no booking yet)
import { openPage, sleep, tryDo } from './cdp.mjs'
const p = await openPage()
await p.viewport(1440, 900)
const log = async (tag, root, n = 1200) => console.log('--- ' + tag + '\n' + await p.describe(root || 'main', n))
const IN = process.argv[2] || '15/12/2026', OUT = process.argv[3] || '17/12/2026'

await p.goto('/', 3500)
await p.eval('sessionStorage.clear()'); await p.goto('/', 3500)
await p.shot('c-home')
await tryDo('en', async () => { await p.clickText('EN', { selector: 'button' }); await sleep(2500); await p.shot('c-home-en'); await p.clickText('ไทย', { selector: 'button' }); await sleep(2000) })

// date picker: closed example first (21–28 Dec is closed locally), then real dates
await p.click('button.search-field', 0); await sleep(700)
await tryDo('next month', async () => { await p.click('button[aria-label="เดือนถัดไป"]') })
await p.shot('c-date-closed-days')
await tryDo('in', async () => { await p.click(`button[aria-label="${IN}"]`); await p.click(`button[aria-label="${OUT}"]`) })
await p.shot('c-date-picked')
await tryDo('confirm date', async () => { await p.clickText('ยืนยันวันที่', { selector: 'button' }) })
await sleep(1800)

// guests (with pets)
await p.click('button.search-field', 1); await sleep(700)
await tryDo('guests', async () => { await p.click('button[aria-label="เพิ่มจำนวนผู้ใหญ่"]'); await p.click('button[aria-label="เพิ่มจำนวนผู้ใหญ่"]'); await p.click('button[aria-label="เพิ่มจำนวนเด็ก"]') })
await tryDo('pet', async () => { await p.click('dialog[open] button[aria-label^="เพิ่มจำนวนสัตว์"]'); await sleep(400); await p.click('dialog[open] input[type=checkbox]', 0); await sleep(400) })
await log('guest dlg after pet', 'dialog[open]', 1300)
await p.shot('c-guests')
await tryDo('done', async () => { await p.clickText('เสร็จสิ้น', { selector: 'button' }) })
await sleep(1500)

// plots
await tryDo('pick', async () => { await p.clickText('B03', { selector: 'button.tent' }); await p.clickText('B04', { selector: 'button.tent' }) })
await p.scrollTo(0); await p.shot('c-plots-picked')
await tryDo('3d', async () => { await p.clickText('3D', { selector: 'button' }); await sleep(900); await p.shot('c-map-3d'); await p.clickText('มุมบน', { selector: 'button' }) })
await tryDo('fullmap', async () => { await p.click('button[aria-label="เปิดผังเต็มจอ"]'); await sleep(1500); await p.shot('c-map-full'); await p.closeDlg() })

// info dialogs
await tryDo('zones', async () => { await p.clickText('รายละเอียดล็อก', { selector: 'button.nav-link' }); await sleep(1800); await p.shot('c-zone-dialog'); await p.closeDlg() })
await tryDo('fac', async () => {
  await p.clickText('สิ่งอำนวยความสะดวก', { selector: 'button.nav-link' }); await sleep(1000)
  await tryDo('rule', () => p.clickText('กติกา', { selector: 'dialog[open] button' }))
  await sleep(800); await p.shot('c-facilities'); await p.closeDlg()
})
await tryDo('contact', async () => { await p.clickText('ข้อมูลการติดต่อ', { selector: 'button' }); await sleep(1800); await p.shot('c-contact'); await p.closeDlg() })

// Trunkbox + whole camp tabs (view only)
await tryDo('trunkbox', async () => {
  await p.clickText('Trunkbox', { exact: false, selector: 'button' }); await sleep(1800); await p.scrollTo(250); await p.shot('c-trunkbox')
  const ok = await p.eval(`(()=>{const c=[...document.querySelectorAll('main input[type=checkbox]')].find(c=>!c.disabled);if(!c)return false;c.scrollIntoView({block:'center'});c.click();return true})()`)
  await sleep(1500); if (ok) { await p.shot('c-trunkbox-guests'); await log('room guests', 'dialog[open]', 700); await p.closeDlg() }
})
await tryDo('back', async () => { await p.clickText('เลือกล็อก', { exact: false, selector: 'button' }); await sleep(1200) })

// review
await p.scrollTo(0)
await p.clickText('สรุปการจอง', { exact: false, selector: 'button.button-lg,a.button-lg' })
await sleep(3000); await p.settle(1500)
await p.shot('c-review'); await log('review')
await tryDo('rental', async () => {
  await p.clickText('เช่าอุปกรณ์เพิ่ม', { exact: false, selector: 'button' }); await sleep(1300)
  await p.click('button[aria-label^="เพิ่ม Snow Peak Amenity Dome"]'); await p.shot('c-rental-tents')
  await p.clickText('อุปกรณ์', { selector: 'dialog[open] button' }); await sleep(700)
  await p.click('dialog[open] button[aria-label^="เพิ่ม"]'); await p.shot('c-rental-gear')
  await log('rental', 'dialog[open]', 900)
  await p.clickText('ยืนยันการเลือก', { selector: 'button' })
})
await sleep(1300)
await p.scrollTo(0); await p.shot('c-review')
await p.scrollTo(99999); await p.shot('c-review-total')
await p.clickText('กรอกข้อมูลผู้จอง', { exact: false, selector: 'button' }); await sleep(1300)
await p.fill('main input', 'สมชาย ใจดี', 0)
await p.fill('main input', '0812345678', 1)
await p.scrollTo(0); await p.shot('c-guest-form'); await log('guest form')
console.log(await p.eval('location.href'))
p.close()
