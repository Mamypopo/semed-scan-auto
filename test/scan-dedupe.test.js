// ตัวกันยิงซ้ำ: บาร์โค้ดเดิมที่มาซ้ำภายใน 1 วิ (จากหลายทางรับพร้อมกัน) ส่งแค่ครั้งแรก
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createScanDeduper } = require('../src/main/scan-dedupe')

test('บาร์โค้ดแรก — รับ', () => {
  const d = createScanDeduper(1000)
  assert.equal(d.accept('100000116.12', 0), true)
})

test('บาร์โค้ดเดิมซ้ำภายใน 1 วิ (ช่องพิมพ์ + ตัวดักคีย์บอร์ด) — ข้าม', () => {
  const d = createScanDeduper(1000)
  d.accept('100000116.12', 0)
  assert.equal(d.accept('100000116.12', 30), false)
  assert.equal(d.accept('100000116.12', 999), false)
})

test('บาร์โค้ดเดิมห่างเกิน 1 วิ — รับ (ยิงซ้ำตั้งใจ server จะตอบ "ซ้ำ")', () => {
  const d = createScanDeduper(1000)
  d.accept('100000116.12', 0)
  assert.equal(d.accept('100000116.12', 1000), true)
})

test('บาร์โค้ดคนละตัว แม้ติดกัน — รับทั้งคู่', () => {
  const d = createScanDeduper(1000)
  assert.equal(d.accept('100000116.12', 0), true)
  assert.equal(d.accept('100000116.14', 10), true)
})

test('นับเวลาจากครั้งล่าสุดที่รับ ไม่ใช่ครั้งที่ถูกข้าม', () => {
  const d = createScanDeduper(1000)
  d.accept('A', 0)
  d.accept('A', 900)   // ข้าม
  assert.equal(d.accept('A', 1001), true)
})
