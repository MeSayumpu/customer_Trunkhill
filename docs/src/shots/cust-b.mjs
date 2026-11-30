// Customer flow part B: one sample booking (สมชาย ใจดี / 0812345678) → payment → slip → result → lookup → add equipment (cancelled) → reschedule (not saved)
import { openPage, sleep, tryDo, outDir } from './cdp.mjs'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
const p = await openPage()
await p.viewport(1440, 900)
const log = async (tag, root, n = 1300) => console.log('--- ' + tag + '\n' + await p.describe(root || 'main', n))
const makeSlip = async name => {
  const b64 = await p.eval(`(()=>{const c=document.createElement('canvas');c.width=600;c.height=900;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,600,900);x.fillStyle='#1f4d3a';x.fillRect(0,0,600,120);x.fillStyle='#fff';x.font='bold 34px sans-serif';x.fillText('ตัวอย่างสลิปโอนเงิน',40,75);x.fillStyle='#222';x.font='28px sans-serif';x.fillText('โอนเงินสำเร็จ (ตัวอย่างสำหรับคู่มือ)',40,200);x.fillText('อ้างอิง '+Date.now()+Math.random(),40,260);return c.toDataURL('image/png').split(',')[1]})()`)
  const f = join(outDir, '..', name); writeFileSync(f, Buffer.from(b64, 'base64')); return f
}
const attach = async file => { const r = await p.send('Runtime.evaluate', { expression: `document.querySelector('input[type=file]')` }); await p.send('DOM.setFileInputFiles', { files: [file], objectId: r.result.objectId }); await sleep(1500) }

// re-take review shots with the masked item name
await p.scrollTo(0); await p.shot('c-guest-form')
await tryDo('back to items', async () => {
  await p.clickText('กลับไปดูรายการที่จอง', { exact: false, selector: 'button' }); await sleep(1200)
  await p.scrollTo(0); await p.shot('c-review'); await p.scrollTo(99999); await p.shot('c-review-total')
  await p.clickText('เช่าอุปกรณ์เพิ่ม', { exact: false, selector: 'button' }); await sleep(1300); await p.shot('c-rental-tents')
  await p.clickText('อุปกรณ์', { selector: 'dialog[open] button' }); await sleep(700); await p.shot('c-rental-gear')
  await tryDo('photo', async () => { await p.click('dialog[open] .rental-photo-button', 0); await sleep(900); await p.shot('c-rental-photo'); await log('photo', 'body', 500) })
})
await p.goto('/review', 2500)
await p.clickText('กรอกข้อมูลผู้จอง', { exact: false, selector: 'button' }); await sleep(1300)
await p.fill('main input', 'สมชาย ใจดี', 0); await p.fill('main input', '0812345678', 1)
await p.clickText('ยืนยันการจอง', { exact: false, selector: 'button' })
await sleep(5000); await p.settle(2000)
console.log(await p.eval('location.pathname'))
await p.scrollTo(0); await p.shot('c-payment-qr')
await log('payment')
const ref = ((await p.text()).match(/\b\d{6}[A-Z][A-Z0-9-]{1,8}\b/) || [''])[0]
console.log('REF', ref); writeFileSync(join(outDir, '..', 'ref.txt'), ref)
await tryDo('bank', async () => { await p.clickText('โอนเลขบัญชี', { exact: false, selector: 'button' }); await sleep(700); await p.shot('c-payment-bank'); await p.clickText('สแกน QR', { exact: false, selector: 'button' }) })
await tryDo('cancel dlg', async () => { await p.clickText('ยกเลิกการจอง', { selector: 'button' }); await sleep(700); await p.shot('c-payment-cancel'); await p.clickText('ชำระเงินต่อ', { selector: 'button' }) })
await tryDo('slip', async () => {
  await attach(await makeSlip('slip1.png'))
  await p.scrollTo(99999); await p.shot('c-payment-slip')
  await p.clickText('ส่งสลิปเพื่อตรวจสอบ', { exact: false, selector: 'button' })
  await sleep(7000); await p.settle(2000)
  await p.scrollTo(0); await p.shot('c-result'); await log('result', 'main', 600)
})

// lookup
await p.goto('/booking', 2500); await p.shot('c-lookup')
await p.fill('main input', ref, 0); await p.fill('main input', '0812345678', 1)
await p.clickText('ค้นหาการจอง', { selector: 'button' }); await sleep(3500)
await p.scrollTo(0); await p.shot('c-lookup-detail'); await p.scrollTo(99999); await p.shot('c-lookup-detail2')
await log('detail')

// add equipment (hold is cancelled again before leaving)
await tryDo('addon', async () => {
  await p.clickText('เพิ่มอุปกรณ์', { selector: 'button' }); await sleep(2500)
  await p.scrollTo(0); await p.shot('c-addon-1'); await log('addon')
  await p.clickText('เลือกอุปกรณ์', { exact: false, selector: 'button' }); await sleep(1300)
  await p.clickText('อุปกรณ์', { selector: 'dialog[open] button' }); await sleep(700)
  await p.click('dialog[open] button[aria-label^="เพิ่ม ถุงนอน"]'); await p.click('dialog[open] button[aria-label^="เพิ่ม ถุงนอน"]')
  await p.shot('c-addon-pick')
  await p.clickText('ยืนยันการเลือก', { selector: 'button' }); await sleep(1500)
  await p.scrollTo(99999); await p.shot('c-addon-summary'); await log('addon summary')
  await p.clickText('ยืนยันและไปชำระเงิน', { exact: false, selector: 'button' }); await sleep(5000)
  await p.scrollTo(0); await p.shot('c-addon-pay'); await log('addon pay')
  await p.clickText('ยกเลิกการเพิ่มอุปกรณ์', { selector: 'button' }); await sleep(900); await p.shot('c-addon-cancel'); await log('addon cancel dlg', 'dialog[open]', 500)
  await p.clickText('ยกเลิกการเพิ่มอุปกรณ์', { selector: 'dialog[open] button' }); await sleep(4000)
  await log('after cancel', 'main', 600)
})
p.close()
