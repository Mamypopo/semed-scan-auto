import { describe, it, expect } from 'vitest'
import { filterStations } from '../stationFilter'

// ตัวอย่างจาก GET /scan/recheck/lab-stations
const lab = [
  { id: 5, name: 'CBC เจาะเลือด', isSpecial: false, specialType: null },
  { id: 12, name: 'UA Special เก็บปัสสาวะ', isSpecial: true, specialType: 'URINE' },
  { id: 14, name: 'Stool Exam ตรวจอุจจาระ', isSpecial: false, specialType: null },
  { id: 120, name: 'Chem', isSpecial: false, specialType: null }
]
const names = (list) => list.map((s) => s.name)

describe('filterStations (ค้นหาในแอป เพราะ lab-stations ไม่มี search)', () => {
  it('ไม่พิมพ์อะไร — คืนทั้งหมดตามลำดับเดิม', () => {
    expect(filterStations(lab, '')).toEqual(lab)
    expect(filterStations(lab, '   ')).toEqual(lab)
    expect(filterStations(lab, undefined)).toEqual(lab)
  })

  it('ค้นจากชื่อภาษาไทย', () => {
    expect(names(filterStations(lab, 'ปัสสาวะ'))).toEqual(['UA Special เก็บปัสสาวะ'])
  })

  it('ค้นจากชื่ออังกฤษ ไม่สนตัวพิมพ์เล็กใหญ่', () => {
    expect(names(filterStations(lab, 'stool'))).toEqual(['Stool Exam ตรวจอุจจาระ'])
    expect(names(filterStations(lab, 'CBC'))).toEqual(['CBC เจาะเลือด'])
  })

  it('ค้นจากเลขจุดตรวจแบบตรงตัว (พิมพ์ 12 หรือ #12) ไม่เอา 120', () => {
    expect(names(filterStations(lab, '12'))).toEqual(['UA Special เก็บปัสสาวะ'])
    expect(names(filterStations(lab, '#12'))).toEqual(['UA Special เก็บปัสสาวะ'])
  })

  it('ตัดช่องว่างหน้าหลัง', () => {
    expect(names(filterStations(lab, '  chem '))).toEqual(['Chem'])
  })

  it('ไม่เจอ — คืนว่าง', () => {
    expect(filterStations(lab, 'xray')).toEqual([])
  })

  it('รายการว่าง/undefined ไม่พัง', () => {
    expect(filterStations(undefined, 'a')).toEqual([])
  })
})
