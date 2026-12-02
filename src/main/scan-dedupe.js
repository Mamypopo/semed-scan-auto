// ตัวกันยิงซ้ำ — แอปรับบาร์โค้ดได้หลายทางพร้อมกัน (ตัวดักปืนเบื้องหลัง, ตัวดักคีย์บอร์ดในหน้าต่าง,
// ช่องพิมพ์) ยิงครั้งเดียวจึงมาถึงหลายรอบ: บาร์โค้ดเดิมภายใน windowMs ส่งแค่ครั้งแรก
function createScanDeduper(windowMs = 1000) {
  let lastBarcode = ''
  let lastTime = 0
  return {
    accept(barcode, now = Date.now()) {
      if (barcode === lastBarcode && now - lastTime < windowMs) return false
      lastBarcode = barcode
      lastTime = now
      return true
    }
  }
}

module.exports = { createScanDeduper }
