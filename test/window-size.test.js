// ขนาดหน้าต่างหลักตอนเปิด — ไม่เกินพื้นที่จอ (จอ 1366×768 มีพื้นที่ใช้งานสูงราว 728px)
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { fitWindowSize } = require('../src/main/window-size')

const want = { width: 1100, height: 740 }
const min = { width: 400, height: 600 }

test('จอใหญ่พอ — ใช้ 1100×740', () => {
  assert.deepEqual(fitWindowSize(want, min, { width: 1920, height: 1040 }), { width: 1100, height: 740 })
})

test('จอ 1366×768 (พื้นที่สูง 728) — ลดความสูงลงให้พอดีจอ', () => {
  assert.deepEqual(fitWindowSize(want, min, { width: 1366, height: 728 }), { width: 1100, height: 728 })
})

test('จอแคบกว่า — ลดความกว้างตามพื้นที่จอ', () => {
  assert.deepEqual(fitWindowSize(want, min, { width: 1024, height: 728 }), { width: 1024, height: 728 })
})

test('ไม่ต่ำกว่าขนาดต่ำสุด แม้จอเล็กมาก', () => {
  assert.deepEqual(fitWindowSize(want, min, { width: 300, height: 500 }), { width: 400, height: 600 })
})
