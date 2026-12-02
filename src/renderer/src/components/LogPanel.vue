<template>
  <!-- แบบกว้าง: เปิดค้างตลอด เติมความสูงที่เหลือ / แบบแคบ: พับ-กางได้ (กางเองเมื่อมี error) -->
  <div class="card flex flex-col min-h-0">
    <div class="flex items-center justify-between select-none shrink-0"
      :class="collapsible ? 'cursor-pointer' : ''"
      @click="collapsible && emit('toggle')">
      <p class="text-[10px] font-semibold text-zinc-400 uppercase tracking-widest flex items-center gap-1.5">
        logs
        <span v-if="logStore.entries.length" class="normal-case font-normal text-zinc-300">· {{ logStore.entries.length }}</span>
        <span v-if="logStore.errorCount"
          class="px-1.5 py-0.5 rounded text-[9px] font-bold"
          style="background:#fff5f5; color:#FF5151; border:1px solid #fecaca;">
          {{ logStore.errorCount }} err
        </span>
      </p>
      <div class="flex items-center gap-2">
        <button v-if="logStore.entries.length && isOpen" @click.stop="logStore.clear()"
          class="text-[11px] text-zinc-400 hover:text-zinc-600 transition-colors">ล้าง</button>
        <svg v-if="collapsible" class="w-3.5 h-3.5 text-zinc-300 transition-transform duration-200"
          :class="isOpen ? 'rotate-180' : ''"
          fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"/>
        </svg>
      </div>
    </div>

    <div v-if="isOpen" class="mt-2 overflow-y-auto space-y-0" :class="collapsible ? 'max-h-52' : 'flex-1 min-h-0'">
      <div v-if="!logStore.entries.length" class="text-xs text-zinc-400 py-0.5">ไม่มี logs</div>
      <div v-for="entry in logStore.entries" :key="entry.id"
        class="py-1.5 border-b border-zinc-50 last:border-0">
        <div class="flex items-start gap-1.5">
          <span class="w-1.5 h-1.5 rounded-full shrink-0 mt-1" :style="logDotColor(entry.level)"></span>
          <span class="text-[10px] text-zinc-400 shrink-0 tabular-nums font-mono">{{ formatLogTime(entry.time) }}</span>
          <span class="text-[11px] flex-1 min-w-0 break-all leading-snug" :style="logTextColor(entry.level)">{{ entry.message }}</span>
        </div>
        <div v-if="entry.detail"
          class="ml-3.5 mt-0.5 text-[10px] text-zinc-400 break-all leading-tight font-mono whitespace-pre-wrap">{{ entry.detail }}</div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useLogStore } from '../stores/log'

const props = defineProps({
  open: { type: Boolean, default: false },       // สถานะพับ/กาง (ใช้เมื่อ collapsible)
  collapsible: { type: Boolean, default: true }  // false = เปิดค้าง (แบบกว้าง)
})
const emit = defineEmits(['toggle'])
const logStore = useLogStore()

const isOpen = computed(() => !props.collapsible || props.open)

function formatLogTime(t) {
  const d = t instanceof Date ? t : new Date(t)
  return d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

function logDotColor(level) {
  const map = { success: 'background:#71DD37;', error: 'background:#FF5151;', warn: 'background:#FFAB00;', info: 'background:#03C3EC;' }
  return map[level] || 'background:#d4d4d8;'
}

function logTextColor(level) {
  const map = { error: 'color:#FF5151;', warn: 'color:#92400e;' }
  return map[level] || 'color:#3f3f46;'
}
</script>
