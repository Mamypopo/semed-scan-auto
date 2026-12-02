// ค้นหาจุดตรวจในแอป — ใช้กับรายการจาก GET /scan/recheck/lab-stations ซึ่งไม่มี search ฝั่ง server
// ค้นจากชื่อ (ไม่สนตัวพิมพ์) หรือเลขจุดตรวจแบบตรงตัว (พิมพ์ "12" หรือ "#12")
export function filterStations(list, search) {
  const all = list || []
  const q = String(search ?? '').trim().toLowerCase()
  if (!q) return all

  const idQuery = q.replace(/^#/, '')
  const isId = /^\d+$/.test(idQuery)

  return all.filter((s) =>
    (isId && String(s.id) === idQuery) ||
    String(s.name || '').toLowerCase().includes(q)
  )
}
