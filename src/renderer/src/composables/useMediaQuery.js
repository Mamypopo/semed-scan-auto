import { ref, onScopeDispose } from 'vue'

// ค่า true/false ตาม media query (เช่น หน้าต่างกว้างพอแสดง 2 คอลัมน์หรือยัง) อัปเดตเมื่อขนาดเปลี่ยน
export function useMediaQuery(query) {
  const matches = ref(false)
  const mm = typeof window !== 'undefined' ? window.matchMedia : undefined
  if (typeof mm !== 'function') return matches

  const mql = mm.call(window, query)
  matches.value = mql.matches
  const onChange = (e) => { matches.value = e.matches }
  mql.addEventListener('change', onChange)
  onScopeDispose(() => mql.removeEventListener('change', onChange))
  return matches
}
