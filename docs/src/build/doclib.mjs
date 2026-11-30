// Shared builder for the Trunkhill documents (docx).
import {
  Document, Packer, Paragraph, TextRun, ImageRun, Table, TableRow, TableCell, WidthType, AlignmentType,
  BorderStyle, ShadingType, HeadingLevel, Header, Footer, PageNumber, TableOfContents, PageBreak, VerticalAlign,
  TableLayoutType, TabStopType,
} from 'docx'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import sizeOf from 'image-size'

const here = dirname(fileURLToPath(import.meta.url))
export const IMG = join(here, 'img')
export const C = { green: '1F4D3A', green2: '2F6B4F', gold: 'C8921F', cream: 'F6F2E7', soft: 'EAF2EC', line: 'D8D2C0', text: '26302B', muted: '6B756F', red: 'B3261E', redSoft: 'FBECEA', goldSoft: 'FBF3DC', blueSoft: 'E8F0F8', blue: '2B5C8A', purple: '6A3FA0', purpleSoft: 'F1EAF9' }
const FONT = 'Leelawadee UI'
const W = 9638 // content width in twips (A4, 2 cm margins)
const none = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }
const noBorders = { top: none, bottom: none, left: none, right: none }
const thin = c => ({ style: BorderStyle.SINGLE, size: 4, color: c })

// inline markup: **bold**, [[ใหม่]] / [[ปรับ]] coloured tags
function runs(text, opt = {}) {
  return String(text).split(/(\*\*[^*]+\*\*|\[\[[^\]]+\]\])/).filter(Boolean).map(part => {
    if (part.startsWith('[[')) {
      const t = part.slice(2, -2)
      return new TextRun({ text: ' ' + t + ' ', bold: true, color: 'FFFFFF', size: (opt.size ?? 21) - 3, font: FONT, shading: { type: ShadingType.CLEAR, color: 'auto', fill: t.startsWith('ใหม่') ? C.purple : C.gold } })
    }
    const bold = part.startsWith('**')
    return new TextRun({ text: bold ? part.slice(2, -2) : part, bold: bold || opt.bold, color: opt.color, size: opt.size, italics: opt.italics, font: FONT })
  })
}

export const p = (text, o = {}) => new Paragraph({ children: runs(text, o), spacing: { after: o.after ?? 120, before: o.before ?? 0, line: 320 }, alignment: o.align, indent: o.indent, keepNext: o.keepNext })
export const h1 = text => new Paragraph({ heading: HeadingLevel.HEADING_1, children: runs(text), pageBreakBefore: true })
export const h2 = text => new Paragraph({ heading: HeadingLevel.HEADING_2, children: runs(text) })
export const h3 = text => new Paragraph({ heading: HeadingLevel.HEADING_3, children: runs(text) })
export const bullets = (items, o = {}) => items.map(t => new Paragraph({ children: [new TextRun({ text: '•\t', color: C.green2, bold: true, font: FONT }), ...runs(t, o)], indent: { left: 440, hanging: 300 }, tabStops: [{ type: TabStopType.LEFT, position: 440 }], spacing: { after: 70, line: 310 } }))
export const steps = items => items.map((t, i) => new Paragraph({ children: [new TextRun({ text: `${i + 1}.\t`, bold: true, color: C.green, font: FONT }), ...runs(t)], indent: { left: 500, hanging: 400 }, tabStops: [{ type: TabStopType.LEFT, position: 500 }], spacing: { after: 80, line: 310 } }))
export const pageBreak = () => new Paragraph({ children: [new PageBreak()] })
export const spacer = (n = 120) => new Paragraph({ children: [], spacing: { after: n } })

const kinds = { note: ['หมายเหตุ', C.blue, C.blueSoft], tip: ['เคล็ดลับ', C.green2, C.soft], warn: ['ข้อควรระวัง', C.red, C.redSoft], rule: ['กฎของระบบ', C.gold, C.goldSoft], fresh: ['ใหม่ในรุ่น r21–r40', C.purple, C.purpleSoft] }
export function callout(kind, lines) {
  const [label, color, fill] = kinds[kind]
  const arr = Array.isArray(lines) ? lines : [lines]
  const children = arr.map((t, i) => new Paragraph({ children: [...(i === 0 ? [new TextRun({ text: label + '  ', bold: true, color, font: FONT })] : []), ...runs(t)], spacing: { after: i === arr.length - 1 ? 0 : 60, line: 300 } }))
  return [new Table({
    width: { size: W, type: WidthType.DXA }, columnWidths: [W], layout: TableLayoutType.FIXED,
    rows: [new TableRow({ cantSplit: true, children: [new TableCell({ children, width: { size: W, type: WidthType.DXA }, shading: { type: ShadingType.CLEAR, fill, color: 'auto' }, margins: { top: 120, bottom: 120, left: 200, right: 160 }, borders: { top: none, bottom: none, right: none, left: { style: BorderStyle.SINGLE, size: 24, color } } })] })],
  }), spacer(140)]
}

export function table(headers, rows, widths, o = {}) {
  const sum = widths.reduce((a, b) => a + b, 0)
  const cw = widths.map(w => Math.round(W * w / sum))
  const size = o.size ?? 19
  const cell = (text, i, head, zebra) => new TableCell({
    width: { size: cw[i], type: WidthType.DXA },
    shading: { type: ShadingType.CLEAR, color: 'auto', fill: head ? C.green : zebra ? 'FAF8F1' : 'FFFFFF' },
    margins: { top: 70, bottom: 70, left: 110, right: 110 }, verticalAlign: head ? VerticalAlign.CENTER : VerticalAlign.TOP,
    borders: { top: thin(C.line), bottom: thin(C.line), left: thin(C.line), right: thin(C.line) },
    children: String(text).split('\n').map(line => new Paragraph({ children: runs(line, { size, bold: head || (o.boldFirst && i === 0), color: head ? 'FFFFFF' : (o.boldFirst && i === 0 ? C.green : undefined) }), spacing: { after: 30, line: 280 } })),
  })
  return [new Table({
    width: { size: W, type: WidthType.DXA }, columnWidths: cw, layout: TableLayoutType.FIXED,
    rows: [new TableRow({ tableHeader: true, cantSplit: true, children: headers.map((h, i) => cell(h, i, true)) }),
      ...rows.map((r, ri) => new TableRow({ cantSplit: true, children: r.map((t, i) => cell(t, i, false, ri % 2 === 1)) }))],
  }), spacer(160)]
}

let figNo = 0
const image = (file, widthPx) => {
  const path = join(IMG, file)
  const d = sizeOf(path)
  return new ImageRun({ data: readFileSync(path), type: file.endsWith('.png') ? 'png' : 'jpg', transformation: { width: widthPx, height: Math.round(widthPx * d.height / d.width) } })
}
const caption = text => new Paragraph({ children: [new TextRun({ text: `รูปที่ ${++figNo}  `, bold: true, color: C.green, size: 18, font: FONT }), new TextRun({ text, color: C.muted, size: 18, font: FONT })], alignment: AlignmentType.CENTER, spacing: { before: 60, after: 200 } })
const framed = (file, widthPx) => new Table({
  alignment: AlignmentType.CENTER, layout: TableLayoutType.FIXED,
  width: { size: widthPx * 15 + 120, type: WidthType.DXA }, columnWidths: [widthPx * 15 + 120],
  rows: [new TableRow({ cantSplit: true, children: [new TableCell({ width: { size: widthPx * 15 + 120, type: WidthType.DXA }, margins: { top: 40, bottom: 40, left: 40, right: 40 }, borders: { top: thin(C.line), bottom: thin(C.line), left: thin(C.line), right: thin(C.line) }, children: [new Paragraph({ children: [image(file, widthPx)], alignment: AlignmentType.CENTER, keepNext: true })] })] })],
})
export const fig = (file, text, widthPx = 620) => [framed(file, widthPx), caption(text)]
export function figRow(files, text, widthPx = 190) {
  const cw = Math.floor(W / files.length)
  return [new Table({
    width: { size: W, type: WidthType.DXA }, columnWidths: files.map(() => cw), layout: TableLayoutType.FIXED,
    rows: [new TableRow({ cantSplit: true, children: files.map(f => new TableCell({ width: { size: cw, type: WidthType.DXA }, borders: noBorders, children: [new Paragraph({ children: [image(f, widthPx)], alignment: AlignmentType.CENTER, keepNext: true })] })) }),
      new TableRow({ cantSplit: true, children: [new TableCell({ columnSpan: files.length, width: { size: W, type: WidthType.DXA }, borders: noBorders, children: [caption(text)] })] })],
  })]
}

function cover({ title, subtitle, docType, version, date, release }) {
  const band = (children, fill, pad = 300) => new Table({
    width: { size: W, type: WidthType.DXA }, columnWidths: [W], layout: TableLayoutType.FIXED,
    rows: [new TableRow({ children: [new TableCell({ width: { size: W, type: WidthType.DXA }, shading: { type: ShadingType.CLEAR, color: 'auto', fill }, borders: noBorders, margins: { top: pad, bottom: pad, left: 500, right: 500 }, children })] })],
  })
  const t = (text, size, color, o = {}) => new Paragraph({ children: [new TextRun({ text, size, color, bold: o.bold, font: FONT, characterSpacing: o.spacing })], alignment: o.align ?? AlignmentType.LEFT, spacing: { after: o.after ?? 120, line: o.line } })
  return [
    spacer(600),
    new Paragraph({ children: [image('logo.png', 250)], alignment: AlignmentType.CENTER, spacing: { after: 500 } }),
    band([
      t(docType, 22, 'E8D9A8', { bold: true, spacing: 60, after: 200 }),
      t(title, 60, 'FFFFFF', { bold: true, after: 200 }),
      t(subtitle, 28, 'E3EFE7', { after: 0, line: 400 }),
    ], C.green, 700),
    band([t('RELAX · CONNECT · ENJOY', 18, C.green, { bold: true, spacing: 80, after: 0, align: AlignmentType.CENTER })], 'E9D9A6', 120),
    spacer(900),
    ...table(['รายการ', 'รายละเอียด'], [['ระบบ', 'Trunkhill Campfield — ระบบจองลานกางเต็นท์ ห้องพัก และเช่าอุปกรณ์'], ['เวอร์ชันเอกสาร', version], ['วันที่จัดทำ', date], ['อ้างอิงระบบ', release]], [2, 6], { boldFirst: true }),
  ]
}

export async function build({ file, meta, body }) {
  const head = (size, color, before, after) => ({ run: { size, bold: true, color, font: FONT }, paragraph: { spacing: { before, after, line: 340 }, keepNext: true } })
  const doc = new Document({
    creator: 'Trunkhill Campfield', title: meta.title, description: meta.subtitle,
    features: { updateFields: true },
    styles: {
      default: {
        document: { run: { font: FONT, size: 21, color: C.text }, paragraph: { spacing: { line: 320 } } },
        heading1: head(36, C.green, 0, 240), heading2: head(27, C.green2, 320, 140), heading3: head(23, C.text, 240, 100),
      },
    },
    sections: [
      { properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } }, children: cover(meta) },
      {
        properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1300, bottom: 1200, left: 1134, right: 1134 }, pageNumbers: { start: 1 } } },
        headers: { default: new Header({ children: [new Paragraph({ children: [new TextRun({ text: 'Trunkhill Campfield', bold: true, color: C.green, size: 17, font: FONT }), new TextRun({ text: '   |   ' + meta.title + '  ·  ฉบับ ' + meta.version, color: C.muted, size: 17, font: FONT })], border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: C.line, space: 4 } } })] }) },
        footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: 'หน้า ', color: C.muted, size: 17, font: FONT }), new TextRun({ children: [PageNumber.CURRENT], color: C.muted, size: 17, font: FONT })] })] }) },
        children: [
          new Paragraph({ children: [new TextRun({ text: 'สารบัญ', bold: true, size: 36, color: C.green, font: FONT })], spacing: { after: 240 } }), new TableOfContents('สารบัญ', { hyperlink: true, headingStyleRange: '1-2' }),
          ...body.flat(Infinity),
        ],
      },
    ],
  })
  writeFileSync(file, await Packer.toBuffer(doc))
  console.log('wrote', file, 'figures', figNo)
}
