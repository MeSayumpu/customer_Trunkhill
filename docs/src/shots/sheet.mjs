// Contact sheets of the screenshots, for a quick visual check.
import { openPage, sleep, outDir } from './cdp.mjs'
import { readdirSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
const prefix = process.argv[2] || ''
const per = Number(process.argv[3] || 12)
const files = readdirSync(outDir).filter(f => f.endsWith('.png') && f.startsWith(prefix)).sort()
const dir = join(outDir, '..', 'sheets'); mkdirSync(dir, { recursive: true })
const p = await openPage()
await p.viewport(1500, 1000)
for (let i = 0; i < files.length; i += per) {
  const part = files.slice(i, i + per)
  const html = `<body style="margin:0;background:#333;font:13px sans-serif;color:#fff"><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;padding:6px">${part.map(f => `<div><div>${f}</div><img src="${pathToFileURL(join(outDir, f))}" style="width:100%;height:300px;object-fit:contain;object-position:top;background:#000"></div>`).join('')}</div></body>`
  const file = join(dir, `sheet-${prefix}${String(i / per).padStart(2, '0')}.html`)
  writeFileSync(file, html)
  await p.goto(pathToFileURL(file).href, 700)
  const r = await p.send('Page.captureScreenshot', { format: 'jpeg', quality: 80 })
  writeFileSync(file.replace('.html', '.jpg'), Buffer.from(r.data, 'base64'))
  console.log(file.replace('.html', '.jpg'))
}
p.close()
