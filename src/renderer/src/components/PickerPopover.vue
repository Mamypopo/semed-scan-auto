<template>
  <div ref="root" class="relative">
    <slot name="trigger" :open="open" :toggle="toggle" />

    <!-- กล่องลอยทับเนื้อหา (ไม่ดันลง) ปิดได้: กดข้างนอก / Esc / ปุ่มเดิม / ปุ่มในกล่อง -->
    <div v-if="open"
      class="absolute left-0 top-full mt-1.5 z-40 w-full min-w-[300px] max-w-[min(440px,calc(100vw-2rem))] card animate-in"
      :class="panelClass"
      role="dialog"
      :aria-label="label"
      style="box-shadow:0 16px 40px -12px rgba(9,9,11,0.25), 0 2px 6px rgba(9,9,11,0.06);">
      <slot />
      <div v-if="$slots.footer" class="mt-3 pt-3 flex items-center justify-end gap-2" style="border-top:1px solid rgba(9,9,11,0.06);">
        <slot name="footer" :close="close" />
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, watch, onBeforeUnmount, nextTick } from 'vue'

const props = defineProps({
  open: { type: Boolean, default: false },
  label: { type: String, default: '' },
  panelClass: { type: String, default: '' }
})
const emit = defineEmits(['update:open'])

const root = ref(null)

function toggle() { emit('update:open', !props.open) }
function close() { emit('update:open', false) }

function focusTrigger() {
  root.value?.querySelector('[data-picker-trigger]')?.focus()
}

function onPointerDown(e) {
  if (root.value && !root.value.contains(e.target)) close()
}
function onKeyDown(e) {
  if (e.key === 'Escape') {
    e.stopPropagation()
    close()
    nextTick(focusTrigger)
  }
}

function listen(on) {
  const fn = on ? 'addEventListener' : 'removeEventListener'
  document[fn]('pointerdown', onPointerDown, true)
  document[fn]('keydown', onKeyDown)
}

watch(() => props.open, (isOpen) => {
  listen(isOpen)
  // โฟกัสช่องค้นหาในกล่องให้อัตโนมัติ
  if (isOpen) nextTick(() => root.value?.querySelector('[role="dialog"] input')?.focus())
}, { immediate: true })

onBeforeUnmount(() => listen(false))
</script>
