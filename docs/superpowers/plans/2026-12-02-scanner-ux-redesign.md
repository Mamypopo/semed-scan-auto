# Scanner UX Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redesign the toast notification, turn the CNGroup/station pickers into dismissible popovers, and make the main window a responsive 2-column bento layout — without changing behavior or the data shown.

**Architecture:** Toast stays a custom always-on-top `BrowserWindow` (`notifier.js` + `assets/notification.html`); its text parsing moves to a small UMD helper so it can be unit-tested. A reusable `PickerPopover.vue` wraps trigger + floating panel with outside-click/Esc dismissal. `DashboardView.vue` gets a top bar and a CSS grid that becomes 2 columns at `min-[900px]`; a `useMediaQuery` composable drives "Log always open when wide".

**Tech Stack:** Electron 35, Vue 3 + Pinia, Tailwind 3.4 (arbitrary variants like `min-[900px]:`), vitest 2 (renderer, node env), `node --test` (main/assets).

**Spec:** `docs/superpowers/specs/2026-12-02-scanner-ux-redesign-design.md`

## Global Constraints

- Display only: no change to IPC, API calls, payloads, scan flow, sounds, or the text/numbers shown.
- No new runtime or dev dependencies (no happy-dom / @vue/test-utils) — DOM-dependent pieces are verified visually; logic is extracted into pure functions and unit-tested.
- Keep the app's palette and visual language: indigo `#696CFF`, existing indigo/amber/green/red tints, background `#f4f4f6`, Inter + Noto Sans Thai.
- Main window: open at **1100×740**; minimum stays **400×600**.
- Layout breakpoint: **≥ 900px wide → 2 columns** (left ≈ 5, right ≈ 7); narrower → single column in today's order.
- Log panel: **always open when wide** (no collapse); narrow keeps today's behavior (starts collapsed, auto-opens on error, header toggles).
- Selected-station chips in the top bar wrap to new lines; never collapse to "+N".
- Toast behavior unchanged: bottom-right of primary display, max 3 stacked, **1500 ms**, `focusable: false`, `skipTaskbar`, `setAlwaysOnTop(true, 'screen-saver')`, close button, countdown bar. `showNotification({ type, title, body })` signature and all callers unchanged.
- Toast HTML has CSP `default-src 'self' 'unsafe-inline'` → local fonts only (`'Segoe UI', 'Leelawadee UI', Tahoma, sans-serif`), inline SVG icons.
- Search inputs inside pickers keep today's scanner behavior: they do **not** call `setScanPaused` (they don't today).
- Login view and the mode-select gate stay centered at their current narrow width.

## Review Focus

1. Window resized across 900px while a popover is open → popover stays anchored and usable, no overflow off-screen (manual check in Task 4).
2. Many selected stations (e.g. 8) in Checkpoint mode → chips wrap, columns start lower, nothing overlaps (manual check in Task 4).
3. Long error toast body (e.g. the "ยังไม่มีการยิงจากหน้างาน … ที่หน้าเว็บ Lab Recheck" message) → shows up to 2 lines then ellipsis, never overflows the card (unit test + manual in Task 1).
4. Toast title without a leading emoji, or body with a line containing `:` inside the value (e.g. a time "10:20") → title shown intact; only the first `": "` splits label/value (unit tests in Task 1).
5. Error auto-opening the Log in narrow mode, then widening the window → Log is open; narrowing again → it keeps whatever `showLogs` state it had (manual in Task 4).

---

### Task 1: Toast — testable text helpers + new look

**Files:**
- Create: `assets/toast-format.js`
- Create: `test/toast-format.test.js`
- Modify: `assets/notification.html` (full restyle; load `toast-format.js`)
- Modify: `src/main/notifier.js:7-8` (`WIDTH`, `HEIGHT` only if the new card needs it)

**Interfaces:**
- Produces (UMD: `module.exports` in Node, `window.ToastFormat` in the toast page):
  - `stripLeadingEmoji(title: string) -> string` — removes one leading emoji (incl. variation selector) plus following spaces; otherwise returns the title trimmed.
  - `parseBodyLines(body: string) -> Array<{ label: string|null, value: string, primary: boolean }>` — splits on `\n`, drops empty lines; a line with `": "` splits at the **first** occurrence; `primary` is `true` only when `label === 'ผู้ป่วย'`.

- [ ] **Step 1: Write failing tests** in `test/toast-format.test.js` (node:test):
  - `stripLeadingEmoji('✅ Recheck สำเร็จ') === 'Recheck สำเร็จ'`; same for `'🔁 สแกนซ้ำ'`, `'⚠️ ไม่มี CNGroup'`, `'⛔ จุดตรวจไม่ตรงกัน'`, `'❌ Recheck ไม่สำเร็จ'`
  - `stripLeadingEmoji('Recheck แล้ว') === 'Recheck แล้ว'`; `stripLeadingEmoji('') === ''`
  - `parseBodyLines('ผู้ป่วย: นาย ก\nCN: 691220014\nจุดตรวจ: CBC')` deep-equals `[{label:'ผู้ป่วย',value:'นาย ก',primary:true},{label:'CN',value:'691220014',primary:false},{label:'จุดตรวจ',value:'CBC',primary:false}]`
  - `parseBodyLines('recheck แล้ว เมื่อ 10:20')` → `[{label:null,value:'recheck แล้ว เมื่อ 10:20',primary:false}]` (no `": "` → plain)
  - `parseBodyLines('หมายเหตุ: เวลา 10: 20')` → label `'หมายเหตุ'`, value `'เวลา 10: 20'` (first split only)
  - `parseBodyLines('')` → `[]`; `parseBodyLines('a\n\nb')` → 2 items
- [ ] **Step 2: Run** `node --test test/toast-format.test.js` — Expected: FAIL `Cannot find module '../assets/toast-format'`
- [ ] **Step 3: Implement** `assets/toast-format.js` (UMD wrapper; emoji regex via `\p{Extended_Pictographic}` with `u` flag, optional `️`).
- [ ] **Step 4: Run** `node --test test/toast-format.test.js` — Expected: PASS
- [ ] **Step 5: Restyle `assets/notification.html`** per spec §3: white card with thin border + deeper soft shadow; full-height colored status strip on the left (success `#22c55e`, warning `#f59e0b`, error `#ef4444`) holding a white inline-SVG icon (check / repeat / x); title from `stripLeadingEmoji`; body rendered from `parseBodyLines` (label muted, value dark, `primary` line larger/bolder, plain lines may wrap to 2 lines with `-webkit-line-clamp: 2`, others single-line ellipsis); keep close button and countdown bar driven by the `duration` param; single slide-in from the right without bounce; `@media (prefers-reduced-motion: reduce)` disables animations. Load helper with `<script src="toast-format.js"></script>` before the inline script. Adjust `WIDTH`/`HEIGHT` in `notifier.js` if the card needs more room for 3 lines (stacking uses the same constants — no other change).
- [ ] **Step 6: Manual check** `npm run dev`: in the Dashboard log/scan flow trigger each type (manual scan of a valid barcode → success; same barcode again → warning; barcode `abc` → error "รูปแบบไม่ถูกต้อง" in Checkpoint, or any 400 in Recheck), three quick scans → 3 stacked, oldest drops, toast does not take focus from another focused window (click Notepad first), toast readable over a white window.
- [ ] **Step 7: Run** `npm test` — Expected: all pass
- [ ] **Step 8: Commit** `git add assets/toast-format.js assets/notification.html src/main/notifier.js test/toast-format.test.js && git commit -m "Redesign toast notification (same data, same behavior)"`

### Task 2: `useMediaQuery` composable

**Files:**
- Create: `src/renderer/src/composables/useMediaQuery.js`
- Create: `src/renderer/src/composables/__tests__/useMediaQuery.test.js`

**Interfaces:**
- Produces: `useMediaQuery(query: string) -> Ref<boolean>` — initial value from `window.matchMedia(query).matches`; updates on the MediaQueryList `change` event; removes the listener in `onScopeDispose`; returns `ref(false)` when `window.matchMedia` is unavailable.

- [ ] **Step 1: Write failing tests** (vitest, node env, stub `globalThis.window = { matchMedia }` with a fake MQL that records `addEventListener`/`removeEventListener` and lets the test fire `change`); run inside `effectScope().run(...)`:
  - initial `true` when fake `matches: true`; initial `false` otherwise
  - firing `change` with `{ matches: true }` flips the ref to `true`
  - `scope.stop()` calls `removeEventListener('change', sameHandler)`
  - no `window.matchMedia` → `false`, no throw
- [ ] **Step 2: Run** `cd src/renderer && npx vitest run src/composables` — Expected: FAIL (module missing)
- [ ] **Step 3: Implement** `useMediaQuery` in the file above.
- [ ] **Step 4: Run** same command — Expected: PASS
- [ ] **Step 5: Commit** `git add src/renderer/src/composables && git commit -m "Add useMediaQuery composable"`

### Task 3: `PickerPopover.vue` + top bar pickers

**Files:**
- Create: `src/renderer/src/components/PickerPopover.vue`
- Modify: `src/renderer/src/views/DashboardView.vue` — CNGroup bar/panel (lines ~40-115), station bar/panel (~128-218), warnings (~117-126, ~220-242), `toggleCNGroupPanel`/`selectCNGroup`/`toggleStationPanel` (~931-1030)

**Interfaces:**
- Produces `PickerPopover` component:
  - props: `open: Boolean` (use with `v-model:open`), `label: String` (accessible name for the panel), `panelClass: String` (optional)
  - emits: `update:open(boolean)`
  - slots: `trigger` (receives `{ open, toggle }`), default (panel content), `footer` (optional, e.g. "เสร็จ")
  - behavior: panel absolutely positioned under the trigger, `z-40`, overlays content; closes on pointerdown outside the component root, on `Escape` (then focuses the trigger button), and when `toggle` is called while open; trigger button gets `aria-expanded` and `aria-haspopup="listbox"`; panel `max-h` with internal scroll; in narrow layout the panel spans the bar width and never exceeds the viewport.
- Consumes: existing Dashboard state `showCNGroupSelect`, `showStationSelect`, `loadCNGroups()`, `loadStations()`, `selectCNGroup()`, `authStore.toggleStation()`, `authStore.clearStations()`.

- [ ] **Step 1: Build `PickerPopover.vue`** (document `pointerdown` + `keydown` listeners added only while open, removed on close/unmount).
- [ ] **Step 2: Replace the two bars + inline panels in `DashboardView.vue`** with one top bar row: mode label + "เปลี่ยนโหมด", CNGroup picker (chip of selected CNGroup inside/next to its trigger), station picker (selected chips wrap). Panel contents (search input, spinner, empty state, list rows, "ล้างทั้งหมด") are moved as-is. Only one picker open at a time (opening one sets the other's `show…` to `false`). Station panel gets a `footer` with a primary button **"เสร็จ"** that closes it. CNGroup still closes on select. The first open still triggers `loadCNGroups()` / `loadStations()` when the list is empty. The "เลือก" links in the warnings open the matching picker.
- [ ] **Step 3: Run** `npm test` and `cd src/renderer && npx vite build` — Expected: tests pass, build succeeds.
- [ ] **Step 4: Manual check** `npm run dev`, both modes: open/close each picker by outside click, Esc (focus returns to trigger), trigger, "เสร็จ", selecting a CNGroup; search still filters (Checkpoint via API debounce, Recheck in-app); opening one closes the other; at window width 400 the panel fits on screen; content below does not jump when a picker opens.
- [ ] **Step 5: Commit** `git add src/renderer/src/components/PickerPopover.vue src/renderer/src/views/DashboardView.vue && git commit -m "Turn CNGroup/station pickers into dismissible popovers"`

### Task 4: Bento layout + window size

**Files:**
- Modify: `src/main/index.js:45-48` (main window `width: 1100`, `height: 740`; min unchanged)
- Modify: `src/renderer/src/App.vue:8,77` (header inner + `<main>` width)
- Modify: `src/renderer/src/views/DashboardView.vue` (layout wrappers for Checkpoint sections ~244-500 and Recheck sections ~619-790; Log panel blocks ~408-445 and ~746-790; `showLogs` usage)
- Optional create: `src/renderer/src/components/LogPanel.vue` (if de-duplicating the two identical Log blocks; props: `entries`, `open`, `collapsible`; emits `toggle`, `clear`)

**Interfaces:**
- Consumes: `useMediaQuery('(min-width: 900px)')` from Task 2; `PickerPopover` top bar from Task 3.

- [ ] **Step 1: Window size** — set main window to 1100×740 in `createWindow()`.
- [ ] **Step 2: App container** — when authenticated with a workflow mode chosen, header inner and `<main>` use full width with side padding and `max-w-[1440px] mx-auto`; Login and the mode gate keep `max-w-lg` centered (gate is inside Dashboard: keep its own `max-w-xs`/card centered).
- [ ] **Step 3: Dashboard grid** — below the top bar, a grid: single column by default; at `min-[900px]:` two columns `grid-cols-12` (left `col-span-5`, right `col-span-7`). Left = Checkpoint: scanner status, last result, scan panel, remark card / Recheck: scan input, summary. Right = history (top) + log (bottom). When wide, the grid fills the remaining viewport height (`h-[calc(100vh-<header+padding>)]`), right column is a flex column where history and log each `flex-1 min-h-0 overflow-y-auto`; left column `overflow-y-auto`. Narrow: page scrolls, original order (left blocks, then history, then log — matching today's order in each mode).
- [ ] **Step 4: Log open rule** — `const isWide = useMediaQuery('(min-width: 900px)')`; Log body shown when `isWide || showLogs`; when wide hide the collapse chevron and don't toggle on header click; keep "ล้าง" button visible when there are entries; the existing auto-open on error (`showLogs.value = true`) stays.
- [ ] **Step 5: Run** `npm test` and `cd src/renderer && npx vite build` — Expected: pass + build OK.
- [ ] **Step 6: Manual check** `npm run dev` at 1100×740 and 400×600, both modes: no page scroll when wide (history/log scroll inside their boxes), every card/text/number present as before, 8 selected stations wrap cleanly, popover open while resizing across 900px, error log auto-open in narrow then widen/narrow (Review Focus 1, 2, 5).
- [ ] **Step 7: Commit** `git add src/main/index.js src/renderer/src/App.vue src/renderer/src/views/DashboardView.vue src/renderer/src/components && git commit -m "Responsive bento layout for the main window"`

### Task 5: Final verification

- [ ] **Step 1: Run** `npm test` — Expected: all main and renderer tests pass.
- [ ] **Step 2: Run** `cd src/renderer && npx vite build` — Expected: build succeeds with no warnings about missing components.
- [ ] **Step 3: Walk the spec** section by section (layout, pickers, toast, non-goals/anti-goals) against the running app and note any gap; fix in the owning task's files and re-run Step 1–2.
- [ ] **Step 4: Report** to the user with screenshots requested from them (wide + narrow, both modes, the 3 toast types); do not bump the version or push — the user releases.
