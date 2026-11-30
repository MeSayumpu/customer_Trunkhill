// Minimal Chrome DevTools Protocol driver (Node 22 built-in WebSocket/fetch).
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
export const outDir = join(here, 'out')
mkdirSync(outDir, { recursive: true })
const PORT = 9333
export const BASE = 'http://localhost:3001'
export const sleep = ms => new Promise(r => setTimeout(r, ms))

// Mask real guest names / phones before every screenshot.
const pool = ['สมชาย ใจดี', 'สุดา แก้วใส', 'วิชัย ทองดี', 'มานี มีสุข', 'ปิติ รักไทย', 'ชูใจ งามตา', 'อนันต์ ศรีสุข', 'กมลา วงศ์ดี', 'ธนา พูนผล', 'นภา ฟ้าใส', 'ประเสริฐ บุญมา', 'อรทัย ใจงาม']
const nm = existsSync(join(here, 'names.json')) ? JSON.parse(readFileSync(join(here, 'names.json'), 'utf8')) : { names: [], phones: [] }
const pairs = [
  ...nm.names.map((n, i) => [n, pool[i % pool.length]]),
  ...nm.phones.map((n, i) => [n, '08123456' + String(10 + i)]),
  ['◇ Test chair 13A27A', 'เก้าอี้พับ'], ['Test chair 13A27A', 'เก้าอี้พับ'], ['Test tent 13A27A', 'Snow Peak Tarp'], ['ะำหะ', 'น้ำแข็งเปล่า'],
]
const SANITIZE = `(()=>{const pairs=${JSON.stringify(pairs)};
const ascii=s=>/^[\\x20-\\x7e]+$/.test(s);const esc=s=>s.replace(/[.*+?^\${}()|[\\]\\\\]/g,'\\\\$&');
const fix=t=>{for(const [a,b] of pairs){if(!t.includes(a))continue;if(ascii(a)){if(a.length<3)continue;t=t.replace(new RegExp('(^|[^A-Za-z0-9])'+esc(a)+'(?![A-Za-z0-9])','g'),(m,pre)=>pre+b)}else t=t.split(a).join(b)}return t};
const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let n;
while(n=w.nextNode()){const t=fix(n.nodeValue);if(t!==n.nodeValue)n.nodeValue=t}
for(const i of document.querySelectorAll('input,textarea')){if(i.type!=='password'&&i.type!=='file'&&i.value){const t=fix(i.value);if(t!==i.value)i.value=t}}})()`

export async function openPage() {
  const tabs = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  let tab = tabs.find(t => t.type === 'page')
  if (!tab) tab = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json()
  const ws = new WebSocket(tab.webSocketDebuggerUrl)
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
  let id = 0
  const pending = new Map()
  ws.onmessage = e => {
    const m = JSON.parse(e.data)
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id); pending.delete(m.id)
      m.error ? rej(new Error(m.error.message)) : res(m.result)
    }
  }
  const send = (method, params = {}) => new Promise((res, rej) => { pending.set(++id, { res, rej }); ws.send(JSON.stringify({ id, method, params })) })
  await send('Page.enable'); await send('Runtime.enable')
  const J = JSON.stringify
  const dlgSel = 'dialog[open],[role=dialog],[aria-modal=true]'

  const page = {
    send,
    async viewport(width, height, { mobile = false, dpr = 1 } = {}) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile })
      await send('Emulation.setTouchEmulationEnabled', { enabled: mobile })
    },
    async eval(expression) {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true })
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text)
      return r.result.value
    },
    async settle(ms = 900) {
      for (let i = 0; i < 60; i++) {
        const ok = await page.eval(`document.readyState==='complete' && [...document.images].every(i=>i.complete)`).catch(() => false)
        if (ok) break
        await sleep(250)
      }
      await sleep(ms)
    },
    async goto(path, ms) {
      await send('Page.navigate', { url: /^(https?|file):/.test(path) ? path : BASE + path })
      await sleep(400)
      await page.settle(ms)
    },
    async clickText(text, { selector = 'button,a,[role=button],[role=tab],label,summary', exact = true, nth = 0, within = null } = {}) {
      const ok = await page.eval(`(()=>{const t=${J(text)};const root=${within ? `document.querySelector(${J(within)})` : 'document'};if(!root)return false;const els=[...root.querySelectorAll(${J(selector)})].filter(e=>{const s=(e.innerText||e.textContent||'').trim();const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&(${exact}?s===t:s.includes(t))});const el=els[${nth}];if(!el)return false;el.scrollIntoView({block:'center'});el.click();return true})()`)
      if (!ok) throw new Error('clickText: not found: ' + text)
      await sleep(800)
    },
    async click(selector, nth = 0) {
      const ok = await page.eval(`(()=>{const el=[...document.querySelectorAll(${J(selector)})].filter(e=>e.getBoundingClientRect().width>0)[${nth}];if(!el)return false;el.scrollIntoView({block:'center'});el.click();return true})()`)
      if (!ok) throw new Error('click: not found: ' + selector)
      await sleep(800)
    },
    async fill(selector, value, nth = 0) {
      const ok = await page.eval(`(()=>{const el=[...document.querySelectorAll(${J(selector)})].filter(e=>e.getBoundingClientRect().width>0)[${nth}];if(!el)return false;el.scrollIntoView({block:'center'});el.focus();const proto=el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:el.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(el,${J(String(value))});el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));return true})()`)
      if (!ok) throw new Error('fill: not found: ' + selector)
      await sleep(250)
    },
    async scrollTo(y) { await page.eval(`window.scrollTo(0,${y})`); await sleep(500) },
    async scrollToText(text, selector = 'h1,h2,h3,h4,legend,summary,strong', offset = 90) {
      const ok = await page.eval(`(()=>{const el=[...document.querySelectorAll(${J(selector)})].find(e=>(e.innerText||'').includes(${J(text)})&&e.getBoundingClientRect().width>0);if(!el)return false;window.scrollTo(0,el.getBoundingClientRect().top+scrollY-${offset});return true})()`)
      if (!ok) throw new Error('scrollToText: not found: ' + text)
      await sleep(600)
    },
    // scroll the scrollable part of the open dialog
    async dlgScroll(y) {
      await page.eval(`(()=>{const d=[...document.querySelectorAll(${J(dlgSel)})].filter(e=>e.getBoundingClientRect().width>0).pop();if(d){const s=[d,...d.querySelectorAll('*')].find(e=>e.scrollHeight>e.clientHeight+40&&getComputedStyle(e).overflowY!='visible');if(s)s.scrollTop=${y}}})()`)
      await sleep(500)
    },
    async closeDlg() { await page.eval(`document.querySelectorAll('dialog[open]').forEach(d=>d.close())`); await sleep(400) },
    async describe(rootSel = 'body', max = 1800) {
      return page.eval(`(()=>{const clean=s=>(s||'').trim().replace(/\\s+/g,' ');const root=[...document.querySelectorAll(${J(rootSel)})].filter(e=>e.getBoundingClientRect().width>0).pop()||document.body;const vis=b=>{const r=b.getBoundingClientRect();return r.width>0&&r.height>0};
        const dlg=[...document.querySelectorAll(${J(dlgSel)})].filter(vis).map(d=>d.tagName+'.'+d.className+': '+clean(d.innerText).slice(0,700));
        const btn=[...root.querySelectorAll('button,a,summary,[role=tab]')].filter(vis).map(b=>clean(b.innerText||b.getAttribute('aria-label')).slice(0,28)+(b.className?'{'+String(b.className).slice(0,22)+'}':'')).filter(s=>s[0]!=='{');
        const inp=[...root.querySelectorAll('input,select,textarea')].filter(vis).map(i=>i.tagName[0]+':'+(i.name||i.id||i.placeholder||i.getAttribute('aria-label')||'')+':'+i.type);
        return ('URL '+location.pathname+location.search+'\\nDIALOG '+dlg.join(' ## ')+'\\nBTN '+[...new Set(btn)].join(' | ')+'\\nINP '+inp.join(' | ')).slice(0,${max})})()`)
    },
    async shot(name, { full = false, maxHeight = 9000 } = {}) {
      await page.eval(SANITIZE)
      let params = { format: 'png' }
      if (full) {
        const s = (await send('Page.getLayoutMetrics')).cssContentSize
        params = { ...params, captureBeyondViewport: true, clip: { x: 0, y: 0, width: s.width, height: Math.min(s.height, maxHeight), scale: 1 } }
      }
      const r = await send('Page.captureScreenshot', params)
      writeFileSync(join(outDir, name + '.png'), Buffer.from(r.data, 'base64'))
      console.log('shot', name)
    },
    text: () => page.eval(`document.body.innerText`),
    close: () => ws.close(),
  }
  return page
}
export const tryDo = async (name, fn) => { try { await fn() } catch (e) { console.log('FAIL', name, e.message.slice(0, 200)) } }
