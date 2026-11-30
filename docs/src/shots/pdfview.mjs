// node pdfview.mjs <file.pdf> <from> <n> [cols] [scale] -> jpg of pages
import { openPage, sleep, outDir } from './cdp.mjs'
import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
const [file, from = 1, n = 6, cols = 3, scale = 0.8] = process.argv.slice(2)
const p = await openPage()
await p.viewport(Math.round(cols * (595 * scale + 8) + 8), Math.round(Math.ceil(n / cols) * (842 * scale + 8) + 8))
await p.goto(`http://127.0.0.1:9444/viewer.html?file=${encodeURIComponent(file)}&from=${from}&n=${n}&cols=${cols}&scale=${scale}`, 300)
for (let i = 0; i < 240; i++) { await sleep(500); if (await p.eval('window.done===true').catch(() => false)) break }
console.log('pages', await p.eval('window.pages'))
const r = await p.send('Page.captureScreenshot', { format: 'jpeg', quality: 85 })
mkdirSync(join(outDir, '..', 'sheets'), { recursive: true })
const out = join(outDir, '..', 'sheets', `pdf-${file.replace(/\W+/g, '_')}-${from}.jpg`)
writeFileSync(out, Buffer.from(r.data, 'base64'))
console.log(out)
p.close()
