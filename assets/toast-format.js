// จัดข้อความแจ้งเตือนมุมจอ — ใช้ทั้งใน notification.html (window.ToastFormat) และในเทส (require)
// ข้อมูลที่ main process ส่งมาเหมือนเดิม: title มีอีโมจินำหน้า, body หลายบรรทัด "ป้าย: ค่า"
;(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory()
  else root.ToastFormat = factory()
})(typeof self !== 'undefined' ? self : this, function () {
  // อีโมจิ 1 ตัว (รวม variation selector / ZWJ sequence) ที่นำหน้า แล้วตามด้วยช่องว่าง
  var LEADING_EMOJI = /^(?:\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic})*)\s*/u

  function stripLeadingEmoji(title) {
    return String(title || '').trim().replace(LEADING_EMOJI, '').trim()
  }

  // แยก "ป้าย: ค่า" เฉพาะป้ายที่รู้จัก — ข้อความอื่น (เช่น error "จุดตรวจไม่ตรงกัน: …") แสดงเต็มแบบข้อความธรรมดา
  var KNOWN_LABELS = { 'ผู้ป่วย': true, 'CN': true, 'จุดตรวจ': true }

  function parseBodyLines(body) {
    return String(body || '')
      .split('\n')
      .map(function (line) { return line.trim() })
      .filter(Boolean)
      .map(function (line) {
        var i = line.indexOf(': ')
        var label = i > 0 ? line.slice(0, i).trim() : ''
        if (!KNOWN_LABELS[label]) return { label: null, value: line, primary: false }
        return { label: label, value: line.slice(i + 2).trim(), primary: label === 'ผู้ป่วย' }
      })
  }

  return { stripLeadingEmoji: stripLeadingEmoji, parseBodyLines: parseBodyLines }
})
