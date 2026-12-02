import { describe, it, expect, afterEach } from 'vitest'
import { effectScope } from 'vue'
import { useMediaQuery } from '../useMediaQuery'

function fakeMatchMedia(initial) {
  const mql = {
    matches: initial,
    listeners: [],
    removed: [],
    addEventListener: (type, fn) => { if (type === 'change') mql.listeners.push(fn) },
    removeEventListener: (type, fn) => { if (type === 'change') mql.removed.push(fn) },
    fire: (matches) => { mql.matches = matches; mql.listeners.forEach((fn) => fn({ matches })) }
  }
  return { mql, matchMedia: () => mql }
}

function run(fn) {
  const scope = effectScope()
  const result = scope.run(fn)
  return { scope, result }
}

afterEach(() => { delete globalThis.window })

describe('useMediaQuery', () => {
  it('ค่าเริ่มต้นตาม matchMedia (true)', () => {
    globalThis.window = { matchMedia: fakeMatchMedia(true).matchMedia }
    const { result } = run(() => useMediaQuery('(min-width: 900px)'))
    expect(result.value).toBe(true)
  })

  it('ค่าเริ่มต้นตาม matchMedia (false)', () => {
    globalThis.window = { matchMedia: fakeMatchMedia(false).matchMedia }
    const { result } = run(() => useMediaQuery('(min-width: 900px)'))
    expect(result.value).toBe(false)
  })

  it('ขยายหน้าต่างข้าม breakpoint (change) แล้วค่าเปลี่ยนตาม', () => {
    const f = fakeMatchMedia(false)
    globalThis.window = { matchMedia: f.matchMedia }
    const { result } = run(() => useMediaQuery('(min-width: 900px)'))
    f.mql.fire(true)
    expect(result.value).toBe(true)
  })

  it('scope หยุด (component unmount) แล้วถอด listener ตัวเดิมออก', () => {
    const f = fakeMatchMedia(false)
    globalThis.window = { matchMedia: f.matchMedia }
    const { scope } = run(() => useMediaQuery('(min-width: 900px)'))
    scope.stop()
    expect(f.mql.removed).toHaveLength(1)
    expect(f.mql.removed[0]).toBe(f.mql.listeners[0])
  })

  it('ไม่มี matchMedia — คืน false ไม่พัง', () => {
    globalThis.window = {}
    const { result } = run(() => useMediaQuery('(min-width: 900px)'))
    expect(result.value).toBe(false)
  })
})
