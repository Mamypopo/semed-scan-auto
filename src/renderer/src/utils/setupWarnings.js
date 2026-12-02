// คำเตือน "ยังไม่ได้เลือก…" ใต้แถบบน — แต่ละข้อขึ้นเฉพาะเมื่อขาดสิ่งนั้นจริง
// (เดิมคำเตือนจุดตรวจผูกกับ isReady ทำให้ขึ้นทั้งที่เลือกจุดตรวจแล้วแต่ยังไม่เลือก CNGroup)
export function getSetupWarnings({ isRecheckMode, hasCNGroup, hasStations, scanInputMode }) {
  const cnGroup = !hasCNGroup
  // Checkpoint: บังคับเลือกจุดตรวจ ยกเว้นโหมด Auto (ใช้จุดตรวจจากบาร์โค้ด)
  const stationRequired = !isRecheckMode && scanInputMode !== 'auto' && !hasStations
  // Lab Recheck: ไม่บังคับ แค่แนะนำ
  const stationHint = !!isRecheckMode && !hasStations
  return { cnGroup, stationRequired, stationHint, any: cnGroup || stationRequired || stationHint }
}
