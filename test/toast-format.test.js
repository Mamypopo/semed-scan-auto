// จัดข้อความแจ้งเตือนมุมจอ (assets/notification.html ใช้ตัวเดียวกันผ่าน window.ToastFormat)
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { stripLeadingEmoji, parseBodyLines } = require('../assets/toast-format')

test('stripLeadingEmoji — ตัดอีโมจินำหน้า (มีไอคอนแทนแล้ว) ข้อความคำคงเดิม', () => {
  assert.equal(stripLeadingEmoji('✅ Recheck สำเร็จ'), 'Recheck สำเร็จ')
  assert.equal(stripLeadingEmoji('🔁 สแกนซ้ำ'), 'สแกนซ้ำ')
  assert.equal(stripLeadingEmoji('⚠️ ไม่มี CNGroup'), 'ไม่มี CNGroup')
  assert.equal(stripLeadingEmoji('⛔ จุดตรวจไม่ตรงกัน'), 'จุดตรวจไม่ตรงกัน')
  assert.equal(stripLeadingEmoji('❌ Recheck ไม่สำเร็จ'), 'Recheck ไม่สำเร็จ')
})

test('stripLeadingEmoji — ไม่มีอีโมจิ หรือว่าง คงเดิม', () => {
  assert.equal(stripLeadingEmoji('Recheck แล้ว'), 'Recheck แล้ว')
  assert.equal(stripLeadingEmoji(''), '')
})

test('parseBodyLines — แยก ป้าย: ค่า และบรรทัดผู้ป่วยเด่น', () => {
  assert.deepEqual(parseBodyLines('ผู้ป่วย: นาย ก\nCN: 691220014\nจุดตรวจ: CBC'), [
    { label: 'ผู้ป่วย', value: 'นาย ก', primary: true },
    { label: 'CN', value: '691220014', primary: false },
    { label: 'จุดตรวจ', value: 'CBC', primary: false }
  ])
})

test('parseBodyLines — ไม่มี ": " เป็นข้อความธรรมดา (เวลา 10:20 ไม่ถูกแยก)', () => {
  assert.deepEqual(parseBodyLines('recheck แล้ว เมื่อ 10:20'), [
    { label: null, value: 'recheck แล้ว เมื่อ 10:20', primary: false }
  ])
})

test('parseBodyLines — แยกที่ ": " ตัวแรกเท่านั้น', () => {
  assert.deepEqual(parseBodyLines('จุดตรวจ: X-Ray: ห้อง 2'), [
    { label: 'จุดตรวจ', value: 'X-Ray: ห้อง 2', primary: false }
  ])
})

test('parseBodyLines — แยกป้ายเฉพาะ ผู้ป่วย/CN/จุดตรวจ ข้อความ error ที่มี ": " ยังเป็นข้อความเต็ม (ไม่ถูกตัด)', () => {
  const msg = 'จุดตรวจไม่ตรงกัน: บาร์โค้ดนี้เป็นของจุดตรวจ #16 แต่ไม่อยู่ในรายการที่เลือก'
  assert.deepEqual(parseBodyLines(msg), [{ label: null, value: msg, primary: false }])
  assert.deepEqual(parseBodyLines('หมายเหตุ: เวลา 10: 20'), [
    { label: null, value: 'หมายเหตุ: เวลา 10: 20', primary: false }
  ])
})

test('parseBodyLines — ว่าง และบรรทัดว่าง', () => {
  assert.deepEqual(parseBodyLines(''), [])
  assert.equal(parseBodyLines('a\n\nb').length, 2)
})
