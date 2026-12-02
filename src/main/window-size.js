// ขนาดหน้าต่างหลักตอนเปิด: ตามที่ต้องการ แต่ไม่เกินพื้นที่ใช้งานของจอ และไม่ต่ำกว่าขนาดต่ำสุด
function fitWindowSize(want, min, workArea) {
  const fit = (key) => Math.max(min[key], Math.min(want[key], workArea[key]))
  return { width: fit('width'), height: fit('height') }
}

module.exports = { fitWindowSize }
