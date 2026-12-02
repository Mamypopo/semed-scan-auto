// ฟอนต์ฝังในโปรแกรม — หน้าต่างหลักกับแจ้งเตือนใช้ชุดเดียวกัน ไม่โหลดจากอินเทอร์เน็ต
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')
const FONTS_CSS = 'assets/fonts/fonts.css'

test('fonts.css ประกาศ Inter และ Noto Sans Thai น้ำหนัก 400/500/600/700', () => {
  const css = read(FONTS_CSS)
  for (const family of ['Inter', 'Noto Sans Thai']) {
    for (const w of [400, 500, 600, 700]) {
      const re = new RegExp(`font-family:\\s*'${family}';[^}]*font-weight:\\s*${w};`)
      assert.match(css, re, `${family} ${w}`)
    }
  }
})

test('ทุกไฟล์ที่ fonts.css อ้างถึงมีอยู่จริง (ติดไปกับตัวติดตั้งได้)', () => {
  const css = read(FONTS_CSS)
  const urls = [...css.matchAll(/url\(['"]?([^'")]+)['"]?\)/g)].map((m) => m[1])
  assert.equal(urls.length, 8)
  for (const u of urls) {
    const file = path.join(root, 'assets/fonts', u)
    assert.ok(fs.existsSync(file) && fs.statSync(file).size > 1000, `missing ${u}`)
  }
})

test('มีไฟล์สัญญาอนุญาตของทั้งสองฟอนต์', () => {
  assert.ok(fs.existsSync(path.join(root, 'assets/fonts/LICENSE-Inter.txt')))
  assert.ok(fs.existsSync(path.join(root, 'assets/fonts/LICENSE-NotoSansThai.txt')))
})

test('หน้าต่างหลักไม่โหลดฟอนต์จาก Google แล้ว และนำเข้า fonts.css', () => {
  assert.doesNotMatch(read('src/renderer/index.html'), /fonts\.(googleapis|gstatic)\.com/)
  assert.match(read('src/renderer/src/style.css'), /@import\s+['"][^'"]*assets\/fonts\/fonts\.css['"]/)
})

test('Tailwind font-sans (ใช้ที่ <body>) มี Noto Sans Thai ต่อจาก Inter — ไม่งั้นตัวไทยตกไปฟอนต์ระบบ', () => {
  const cfg = read('src/renderer/tailwind.config.js')
  assert.match(cfg, /sans:\s*\[\s*'Inter',\s*'Noto Sans Thai'/)
})

test('แจ้งเตือนใช้ fonts.css และฟอนต์ชุดเดียวกับหน้าต่างหลัก', () => {
  const html = read('assets/notification.html')
  assert.match(html, /<link rel="stylesheet" href="fonts\/fonts\.css">/)
  assert.match(html, /font-family:\s*'Inter',\s*'Noto Sans Thai'/)
})
