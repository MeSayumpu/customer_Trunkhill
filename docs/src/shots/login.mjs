import { openPage, sleep } from './cdp.mjs'
const p = await openPage()
await p.viewport(1440, 900)
await p.goto('/admin', 3000)
if (await p.eval(`!!document.querySelector('input[name=password]')`)) {
  await p.shot('admin-login')
  await p.fill('input[name=account]', 'admin')
  await p.fill('input[name=password]', process.env.ADMIN_PASSWORD)
  await p.clickText('เข้าสู่ระบบ', { selector: 'button' })
  await sleep(5000); await p.settle(2000)
}
console.log(await p.eval('location.href'))
const links = `[...new Set([...document.querySelectorAll('a[href*="/admin?"]')].map(e=>(e.innerText||'').trim().replace(/\\s+/g,' ').slice(0,40)+' => '+e.getAttribute('href').slice(0,80)))].join(' || ')`
console.log('NAV ' + (await p.eval(links)).slice(0, 2500))
for (const q of process.argv.slice(2)) {
  await p.goto('/admin?' + q, 2500)
  console.log('=== ' + q + '\n' + (await p.describe('main', 1600)))
}
p.close()
