import { describe, it, expect } from 'vitest'
import { getSetupWarnings } from '../setupWarnings'

const base = { isRecheckMode: false, hasCNGroup: true, hasStations: true, scanInputMode: 'manual' }

describe('getSetupWarnings — คำเตือน "ยังไม่ได้เลือก…" ใต้แถบบน', () => {
  it('เลือกครบ — ไม่มีคำเตือน', () => {
    expect(getSetupWarnings(base)).toEqual({ cnGroup: false, stationRequired: false, stationHint: false, any: false })
  })

  it('ยังไม่เลือก CNGroup — เตือน CNGroup อย่างเดียว (ไม่เตือนจุดตรวจที่เลือกแล้ว)', () => {
    const w = getSetupWarnings({ ...base, hasCNGroup: false })
    expect(w.cnGroup).toBe(true)
    expect(w.stationRequired).toBe(false)
    expect(w.any).toBe(true)
  })

  it('Checkpoint (Manual) ยังไม่เลือกจุดตรวจ — เตือนแบบบังคับ', () => {
    const w = getSetupWarnings({ ...base, hasStations: false })
    expect(w.stationRequired).toBe(true)
    expect(w.stationHint).toBe(false)
  })

  it('Checkpoint (Auto) ไม่ต้องเลือกจุดตรวจ — ไม่เตือน', () => {
    const w = getSetupWarnings({ ...base, hasStations: false, scanInputMode: 'auto' })
    expect(w.stationRequired).toBe(false)
    expect(w.any).toBe(false)
  })

  it('Lab Recheck ยังไม่เลือกจุดตรวจ — แค่คำแนะนำ (ไม่บังคับ)', () => {
    const w = getSetupWarnings({ ...base, isRecheckMode: true, hasStations: false })
    expect(w.stationHint).toBe(true)
    expect(w.stationRequired).toBe(false)
  })

  it('ไม่เลือกทั้งคู่ (Checkpoint Manual) — เตือนทั้ง CNGroup และจุดตรวจ', () => {
    const w = getSetupWarnings({ ...base, hasCNGroup: false, hasStations: false })
    expect(w.cnGroup).toBe(true)
    expect(w.stationRequired).toBe(true)
  })
})
