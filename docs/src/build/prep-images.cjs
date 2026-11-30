const sharp = require('sharp'), fs = require('fs'), path = require('path')
const src = path.join(__dirname, '..', 'shots', 'out'), dst = path.join(__dirname, 'img')
fs.mkdirSync(dst, { recursive: true })
;(async () => {
  let total = 0
  for (const f of fs.readdirSync(src)) {
    if (!/^(a-|c-|m-|admin-login)/.test(f)) continue
    const out = path.join(dst, f.replace('.png', '.jpg'))
    await sharp(path.join(src, f)).flatten({ background: '#ffffff' }).jpeg({ quality: 86, mozjpeg: true }).toFile(out)
    total += fs.statSync(out).size
  }
  await sharp('D:/customer_Trunkhill/public/camp-logo-transparent.webp').resize({ width: 600 }).png().toFile(path.join(dst, 'logo.png'))
  console.log('images', fs.readdirSync(dst).length, 'MB', (total / 1e6).toFixed(1))
})()
