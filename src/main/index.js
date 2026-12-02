const { app, BrowserWindow, ipcMain, Menu, screen } = require('electron')
const { fitWindowSize } = require('./window-size')
const { autoUpdater } = require('electron-updater')
const path = require('path')
const { fork } = require('child_process')
const readline = require('readline')
const { showNotification } = require('./notifier')

const { saveConfig, clearConfig, getStationIds, getCnGroupId, getScanInputMode, getWorkflowMode } = require('./store')
const { playSound } = require('./sound')
const { recheckWithRetry } = require('./recheck-retry')
const { createScanDeduper } = require('./scan-dedupe')
const { recheckErrorMessage } = require('./recheck-message')
const { attachTiming } = require('./request-timing')
const { getMergedConfig, isSoundEnabled, getApiBaseUrl, getWebBaseUrl } = require('./config')
const { api, login, getStations, getLabStations, getCNGroups, sendScanData, cancelScan, verifyToken, lookupPatient, getRemarkReasons, createStationRemark, deleteStationRemark, recheckCheckpoint, cancelRecheck, getRecheckSummary } = require('./api')

let mainWindow
let scannerWorker

// log request ที่ช้าเกิน 3 วิ หรือ timeout — ไว้เทียบเวลากับ log ฝั่ง server (request ปกติไม่ log)
const SLOW_REQUEST_MS = 3000
attachTiming(api, {
  thresholdMs: SLOW_REQUEST_MS,
  onSlow: ({ method, url, ms, status, timedOut }) => {
    const tag = timedOut ? ' (timeout)' : status ? ` [${status}]` : ''
    sendLog('warn', `⏱ ${method} ${url} ${ms.toLocaleString()}ms${tag}`)
  }
})

function sendLog(level, message, detail = null) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('app:log', {
      level,
      message,
      detail,
      time: new Date().toISOString()
    })
  }
}

function createWindow() {
  Menu.setApplicationMenu(null)
  const isDev = process.env.NODE_ENV === 'development' || process.argv.includes('--dev')

  // 1100×740 แต่ไม่เกินพื้นที่จอ (เช่น จอ 1366×768 สูงได้ราว 728)
  const MIN = { width: 400, height: 600 }
  const size = fitWindowSize({ width: 1100, height: 740 }, MIN, screen.getPrimaryDisplay().workAreaSize)

  mainWindow = new BrowserWindow({
    width: size.width,
    height: size.height,
    minWidth: MIN.width,
    minHeight: MIN.height,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false
    },
    titleBarStyle: 'hiddenInset',
    backgroundColor: '#fafaf9'
  })

  // Request notification permission on Windows
  if (process.platform === 'win32') {
    app.setAppUserModelId('com.hospital.semed-scanner')
  }

  if (isDev) {
    mainWindow.loadURL('http://localhost:5173')
    mainWindow.webContents.openDevTools()
  } else {
    mainWindow.loadFile(path.join(__dirname, '../../out/renderer/index.html'))
  }
}

// ==========================================
// Windows Notifications
// ==========================================

/**
 * แจ้งเตือนสำเร็จ
 */
function notifySuccess(data) {
  const p = data?.patient
  const patientName = p
    ? `${p.prefix || ''} ${p.first_name || ''} ${p.last_name || ''}`.trim()
    : data?.patientName || 'ไม่ทราบชื่อ'
  
  const isDuplicate = data?.isNewScan === false
  const title = isDuplicate ? '🔁 สแกนซ้ำ' : '✅ สแกนสำเร็จ'
  const cn = data?.membership?.cn || ''
  const stationName = data?.station?.name || ''
  const body = [
    `ผู้ป่วย: ${patientName}`,
    cn ? `CN: ${cn}` : null,
    stationName ? `จุดตรวจ: ${stationName}` : null
  ].filter(Boolean).join('\n')

  showNotification({ type: isDuplicate ? 'warning' : 'success', title, body })

  sendLog('success', `สแกนสำเร็จ: ${patientName}`, data?.station?.name ? `Station: ${data.station.name}` : null)

  // เล่นเสียง
  if (isSoundEnabled()) {
    playSound(data?.isNewScan === false ? 'duplicate' : 'success')
  }

  // ส่งไปยัง Renderer (Vue)
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('scan:success', {
      success: true,
      patientName,
      data,
      timestamp: new Date().toISOString()
    })
  }
}

/**
 * แจ้งเตือน Error
 */
function notifyError(error) {
  let message = error.response?.data?.message || error.response?.data?.error || error.message
  let title = '❌ เกิดข้อผิดพลาด'

  if (error.response) {
    const status = error.response.status
    if (status === 401) {
      console.warn('🔒 Token หมดอายุ — kick renderer ออก')
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('auth:expired')
      }
      return
    }
    if (status === 403) {
      title = '⛔ ไม่มีสิทธิ์'
      message = 'คุณไม่มีสิทธิ์ SCAN_CREATE'
    } else if (status === 404) {
      title = '❌ ไม่พบข้อมูล'
      message = message || 'ไม่พบผู้ป่วยจากบาร์โค้ดนี้'
    }
  }
  
  const errStatus = error.response?.status
  const errDetail = error.response?.data?.message || error.response?.data?.error || error.message
  const errBody = error.response?.data ? JSON.stringify(error.response.data) : null
  sendLog('error', `${title}: ${message}${errStatus ? ` [${errStatus}]` : ''}`, errBody || errDetail)

  // เล่นเสียง error
  if (isSoundEnabled()) playSound('error')

  showNotification({ type: 'error', title, body: message })

  // ส่งไปยัง Renderer
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('scan:error', {
      success: false,
      error: message,
      status: error.response?.status,
      timestamp: new Date().toISOString()
    })
  }
}

/**
 * แจ้งเตือนผล Lab Recheck สำเร็จ (ทั้ง recheck ปกติ และ lab-create)
 */
function notifyRecheckResult(result, barcode = null) {
  const p = result.patient
  const patientName = p
    ? `${p.prefix || ''} ${p.first_name || ''} ${p.last_name || ''}`.trim()
    : 'ไม่ทราบชื่อ'

  const isNew = result.isNewRecheck === true
  const title = isNew ? '✅ Recheck สำเร็จ' : '🔁 Recheck แล้ว'
  const stationName = result.station?.name || ''
  const body = [
    `ผู้ป่วย: ${patientName}`,
    stationName ? `จุดตรวจ: ${stationName}` : null
  ].filter(Boolean).join('\n')

  showNotification({ type: isNew ? 'success' : 'warning', title, body })
  sendLog(isNew ? 'success' : 'warn', `${title}: ${patientName}`, stationName ? `Station: ${stationName}` : null)

  if (isSoundEnabled()) playSound(isNew ? 'success' : 'duplicate')

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('recheck:result', {
      success: true,
      isNewRecheck: isNew,
      patientName,
      barcode,
      data: result,
      timestamp: new Date().toISOString()
    })
  }
}

/**
 * แจ้งเตือน Lab Recheck ผิดพลาด — ทุกเคส reject (CN ไม่เจอ/ไม่ใช่จุดตรวจ LAB/ไม่พบ ScanItem
 * จากหน้างาน/จุดตรวจไม่ตรงกัน) backend บันทึกเป็น RecheckException ให้เองแล้ว ฝั่งนี้แค่แจ้งผู้ใช้
 */
function notifyRecheckError(message) {
  sendLog('error', `Recheck ไม่สำเร็จ: ${message}`)
  if (isSoundEnabled()) playSound('error')
  showNotification({ type: 'error', title: '❌ Recheck ไม่สำเร็จ', body: message })

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('recheck:error', {
      success: false,
      error: message,
      timestamp: new Date().toISOString()
    })
  }
}

// ==========================================
// Scanner Handler
// ==========================================

const scanDeduper = createScanDeduper(1000)
let isScanPaused = false

ipcMain.handle('scan:setPaused', (_, paused) => {
  isScanPaused = paused
})

/**
 * Lab Recheck flow — บาร์โค้ดของ Lab ก็เป็น CN.STATION_ID เหมือนกัน backend parse เอง
 * และเช็คความถูกต้องของจุดตรวจให้อยู่แล้ว (isLabStation, patientExaminationItem) จึงไม่บังคับ
 * เลือกจุดตรวจในแอป แต่ถ้าเลือกไว้ (ไม่บังคับ) จะเช็ค mismatch ก่อนยิง API เป็น safety net เพิ่ม
 * เหมือน checkpoint manual mode — กันสแกนผิดจุดตรวจแบบ CBC/xray ที่เคยเจอ
 */
async function handleRecheckScan(barcode) {
  const cnGroupId = getCnGroupId()
  if (!cnGroupId) {
    showNotification({ type: 'error', title: '⚠️ ไม่มี CNGroup', body: 'กรุณาเลือก CNGroup ก่อนสแกน' })
    if (isSoundEnabled()) playSound('error')
    if (mainWindow && !mainWindow.isDestroyed()) {
      // โหมด Lab: ส่งเข้า 'ประวัติ Recheck' (เดิมไปค้างที่ประวัติของโหมด Checkpoint)
      mainWindow.webContents.send('recheck:error', {
        success: false,
        error: 'กรุณาเลือก CNGroup ก่อนสแกน',
        timestamp: new Date().toISOString()
      })
    }
    return
  }

  // ถ้าเลือกจุดตรวจไว้ (ไม่บังคับ) เช็คว่าตรงกับที่ยิงมาไหมก่อนยิง API เลย
  const stationIds = getStationIds()
  if (stationIds.length > 0 && barcode.includes('.')) {
    const parts = barcode.split('.')
    const embeddedStationId = parseInt(parts[parts.length - 1])
    if (!isNaN(embeddedStationId) && !stationIds.includes(embeddedStationId)) {
      const errMsg = `จุดตรวจไม่ตรงกัน: บาร์โค้ดนี้เป็นของจุดตรวจ #${embeddedStationId} แต่ไม่อยู่ในรายการที่เลือก`
      sendLog('error', `⛔ ${errMsg}`)
      showNotification({ type: 'error', title: '⛔ จุดตรวจไม่ตรงกัน', body: errMsg })
      if (isSoundEnabled()) playSound('error')
      if (mainWindow && !mainWindow.isDestroyed()) {
        // โหมด Lab: ส่งเข้า 'ประวัติ Recheck' (เดิมไปค้างที่ประวัติของโหมด Checkpoint)
      mainWindow.webContents.send('recheck:error', {
          success: false,
          error: errMsg,
          timestamp: new Date().toISOString()
        })
      }
      return
    }
  }

  // ทุกเคส reject ตอบ 400 เสมอแล้ว (backend บันทึกเป็น RecheckException ให้เองอัตโนมัติ
  // ไม่ต้องถามผู้ใช้ต่อ ไม่มี lab-create อีกแล้ว) เลยแค่ try/catch ธรรมดา
  //
  // timeout: server อาจบันทึกไปแล้ว — ยิงซ้ำปลอดภัย (server ตอบ isNewRecheck: false
  // "recheck แล้ว …" ไม่นับยอดซ้ำ) จึงยิงซ้ำอัตโนมัติ 1 ครั้งแล้วแสดงผลตามคำตอบนั้น
  try {
    const result = await recheckWithRetry(
      () => recheckCheckpoint(barcode, cnGroupId),
      { onRetry: () => sendLog('warn', 'Recheck timeout — ยิงซ้ำอัตโนมัติ 1 ครั้ง', barcode) }
    )
    notifyRecheckResult(result, barcode)
  } catch (error) {
    notifyRecheckError(recheckErrorMessage(error))
  }
}

async function handleScan(barcode, { manual = false } = {}) {
  // ออกจาก koffi hook callback context ก่อน เพื่อให้ Electron API ทำงานได้ปลอดภัย
  await new Promise(resolve => setImmediate(resolve))

  if (isScanPaused) return

  // ป้องกัน double scan (global + renderer ทำงานพร้อมกัน)
  if (!scanDeduper.accept(barcode)) return
  // log เฉพาะครั้งที่ผ่านตัวกันซ้ำ (เดิม log ก่อน เลยขึ้นซ้ำเมื่อยิงใส่หน้าต่างแอป)
  if (manual) sendLog('info', `Manual scan: "${barcode}"`)

  if (getWorkflowMode() === 'recheck') {
    return handleRecheckScan(barcode)
  }

  let cn = barcode
  let stationIds = getStationIds()
  const inputMode = getScanInputMode() // 'auto' | 'manual'

  // แยก CN กับ stationId ที่อาจฝังในบาร์โค้ด เช่น "691220014.16"
  if (barcode.includes('.')) {
    const parts = barcode.split('.')
    const embeddedStationId = parseInt(parts[parts.length - 1])
    if (!isNaN(embeddedStationId)) {
      cn = parts.slice(0, -1).join('.')
      if (inputMode === 'auto') {
        // Auto: ใช้ stationId จาก barcode ตรงๆ ไม่ validate
        stationIds = [embeddedStationId]
        // console.log(`🔍 [Auto] cn="${cn}" stationId=${embeddedStationId}`) // ปิดไว้: มี cn ผู้ป่วย
      } else {
        // Manual: barcode ต้องมี stationId และต้องตรงกับที่เลือกไว้
        if (!stationIds.includes(embeddedStationId)) {
          const errMsg = `จุดตรวจไม่ตรงกัน: บาร์โค้ดนี้เป็นของจุดตรวจ #${embeddedStationId} แต่ไม่อยู่ในรายการที่เลือก`
          console.warn(`⛔ ${errMsg}`)
          showNotification({ type: 'error', title: '⛔ จุดตรวจไม่ตรงกัน', body: errMsg })
          if (isSoundEnabled()) playSound('error')
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('scan:error', {
              success: false,
              error: errMsg,
              timestamp: new Date().toISOString()
            })
          }
          return
        }
        stationIds = [embeddedStationId]
        // console.log(`🔍 [Manual] cn="${cn}" stationId=${embeddedStationId}`) // ปิดไว้: มี cn ผู้ป่วย
      }
    }
  } else {
    // ไม่มี stationId ใน barcode → error ทั้ง auto และ manual
    const errMsg = 'กรุณาระบุ Station ID ในบาร์โค้ด (CN.STATION_ID)'
    showNotification({ type: 'error', title: '⛔ รูปแบบไม่ถูกต้อง', body: errMsg })
    if (isSoundEnabled()) playSound('error')
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('scan:error', {
        success: false,
        error: errMsg,
        timestamp: new Date().toISOString()
      })
    }
    return
  }

  // console.log(`🔎 mode="${inputMode}" stationIds=${JSON.stringify(stationIds)} cn="${cn}"`) // ปิดไว้: มี cn ผู้ป่วย

  if (!stationIds.length) {
    showNotification({ type: 'error', title: '⚠️ ไม่มีจุดตรวจ', body: 'กรุณาเลือกจุดตรวจก่อนสแกน' })
    if (isSoundEnabled()) playSound('error')
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('scan:error', {
        success: false,
        error: 'กรุณาเลือกจุดตรวจก่อนสแกน',
        timestamp: new Date().toISOString()
      })
    }
    return
  }

  const cnGroupId = getCnGroupId()
  if (!cnGroupId) {
    showNotification({ type: 'error', title: '⚠️ ไม่มี CNGroup', body: 'กรุณาเลือก CNGroup ก่อนสแกน' })
    if (isSoundEnabled()) playSound('error')
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('scan:error', {
        success: false,
        error: 'กรุณาเลือก CNGroup ก่อนสแกน',
        timestamp: new Date().toISOString()
      })
    }
    return
  }

  // console.log(`🔄 สแกน: cn="${cn}" → ${stationIds.length} จุดตรวจ`) // ปิดไว้: มี cn ผู้ป่วย
  const results = await Promise.allSettled(
    stationIds.map(id => sendScanData(cn, id, cnGroupId))
  )

  const fulfilled = results.filter(r => r.status === 'fulfilled')
  if (fulfilled.length > 0) {
    // ปิดไว้: response เต็มจากระบบหลักมีข้อมูลผู้ป่วย (ชื่อ, HN, citizenId ฯลฯ) — เปิดใช้เฉพาะตอน debug เท่านั้น
    // console.log('✅ สำเร็จ:', fulfilled[0].value.data)
    notifySuccess(fulfilled[0].value.data)
  } else {
    const err = results[0].reason
    console.error('❌ ผิดพลาดทุก station')
    console.error('   status :', err?.response?.status)
    console.error('   message:', err?.response?.data?.message || err?.message)
    console.error('   data   :', JSON.stringify(err?.response?.data))
    notifyError(err)
  }
}

// ==========================================
// Scanner Worker (Raw Input, separate process)
// ==========================================
// Runs as its own Node child process using the Raw Input API (RIDEV_INPUTSINK)
// instead of a WH_KEYBOARD_LL global hook. Raw Input receives a passive copy of
// keyboard events from Windows — it does not sit in the global hook chain, so it
// can't be blocked by (or block) other apps' own hooks, and it can't freeze the
// Electron main thread the way an in-process low-level hook can.
function startScannerWorker() {
  const workerPath = path.join(__dirname, 'scanner-worker.js')

  scannerWorker = fork(workerPath, [], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc']
  })

  readline.createInterface({ input: scannerWorker.stdout }).on('line', (line) => {
    const barcode = line.trim()
    if (barcode) handleScan(barcode)
  })

  readline.createInterface({ input: scannerWorker.stderr }).on('line', (line) => {
    console.log('[scanner-worker]', line)
  })

  scannerWorker.on('spawn', () => {
    console.log(`📡 scanner-worker spawned (pid ${scannerWorker.pid})`)
    sendLog('info', `Scanner worker เริ่มทำงาน (pid ${scannerWorker.pid})`)
  })

  scannerWorker.on('error', (err) => {
    console.error('❌ scanner-worker failed to start:', err.message)
    sendLog('error', 'Scanner worker เริ่มไม่สำเร็จ', err.message)
  })

  scannerWorker.on('exit', (code, signal) => {
    console.error(`❌ scanner-worker exited (code=${code}, signal=${signal})`)
    sendLog('error', `Scanner worker หยุดทำงาน (code ${code}${signal ? `, signal ${signal}` : ''})`)
  })
}

function stopScannerWorker() {
  if (scannerWorker && !scannerWorker.killed) {
    scannerWorker.kill()
    scannerWorker = null
  }
}

// ==========================================
// IPC Handlers
// ==========================================

ipcMain.handle('config:save', async (event, config) => {
  try {
    saveConfig(config)
    return { success: true }
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('config:get', async () => {
  const config = getMergedConfig()
  return JSON.parse(JSON.stringify(config))
})

ipcMain.handle('config:clear', async () => {
  clearConfig()
  return { success: true }
})

// ==========================================
// CAPTCHA (Cloudflare Turnstile) — modal window ไปหน้าเว็บ /captcha-window
// ==========================================

let captchaInFlight = null

/**
 * เปิด modal หน้า CAPTCHA แล้วรอผลจาก query string ของ URL
 * @returns {Promise<{ status: 'token', token: string } | { status: 'off' } | { status: 'cancelled' } | { status: 'error', message: string }>}
 */
function requestCaptchaToken() {
  // กันเปิดซ้อนหลายหน้าต่าง
  if (captchaInFlight) return captchaInFlight

  const webBaseUrl = getWebBaseUrl()
  let webOrigin
  try {
    webOrigin = new URL(webBaseUrl).origin
  } catch {
    sendLog('error', 'ไม่ได้ตั้งค่า WEB_BASE_URL หรือค่าไม่ถูกต้อง', webBaseUrl || '(ว่าง)')
    return Promise.resolve({ status: 'error', message: 'ไม่ได้ตั้งค่า WEB_BASE_URL สำหรับหน้า CAPTCHA กรุณาติดต่อผู้ดูแลระบบ' })
  }

  captchaInFlight = new Promise((resolve) => {
    const captchaWindow = new BrowserWindow({
      width: 420,
      height: 560,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        partition: 'captcha' // ไม่มี persist: → อยู่ในหน่วยความจำ แยกจาก session หลักและ SSO
      },
      parent: mainWindow,
      modal: true,
      title: 'ยืนยันตัวตน',
      autoHideMenuBar: true
    })
    captchaWindow.setMenu(null)
    // ไม่ให้หน้า CAPTCHA เปิดหน้าต่างใหม่
    captchaWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

    let resolved = false
    const finish = (result) => {
      if (resolved) return
      resolved = true
      captchaInFlight = null
      if (!captchaWindow.isDestroyed()) captchaWindow.close()
      resolve(result)
    }

    // คืน true ถ้า URL นี้คือผลลัพธ์ของ CAPTCHA (จาก origin ที่เชื่อถือได้เท่านั้น)
    const checkUrl = (url) => {
      let u
      try { u = new URL(url) } catch { return false }
      if (u.origin !== webOrigin) return false

      const turnstileToken = u.searchParams.get('turnstileToken')
      if (turnstileToken) {
        sendLog('info', 'ยืนยัน CAPTCHA สำเร็จ') // ห้าม log ค่า token
        finish({ status: 'token', token: turnstileToken })
        return true
      }
      if (u.searchParams.get('captcha') === 'off') {
        sendLog('info', 'CAPTCHA ปิดอยู่ — login โดยไม่ใช้ token')
        finish({ status: 'off' })
        return true
      }
      return false
    }

    const onNav = (event, url) => {
      if (checkUrl(url)) event.preventDefault()
    }
    captchaWindow.webContents.on('will-redirect', onNav)
    captchaWindow.webContents.on('will-navigate', onNav)
    captchaWindow.webContents.on('did-navigate', (_, url) => checkUrl(url))
    captchaWindow.webContents.on('did-fail-load', (_, code, desc, _url, isMainFrame) => {
      // -3 = ERR_ABORTED (เกิดจาก preventDefault ของเราเอง), ไม่สนใจ subframe
      if (!isMainFrame || code === -3 || resolved) return
      sendLog('error', `หน้า CAPTCHA โหลดไม่ได้ (${code})`, desc)
      finish({ status: 'error', message: `โหลดหน้ายืนยันตัวตนไม่ได้ (${desc})` })
    })
    captchaWindow.on('closed', () => finish({ status: 'cancelled' }))

    const captchaUrl = `${webBaseUrl}/captcha-window`
    sendLog('info', 'เปิดหน้ายืนยันตัวตน (CAPTCHA)', captchaUrl)
    captchaWindow.loadURL(captchaUrl)
  })

  return captchaInFlight
}

function isCaptchaFailed(error) {
  const data = error?.response?.data
  return error?.response?.status === 400 &&
    (data?.code === 'CAPTCHA_FAILED' || data?.error === 'CAPTCHA_FAILED' || data?.message === 'CAPTCHA_FAILED')
}

ipcMain.handle('auth:login', async (event, { email, password, rememberMe }) => {
  const baseUrl = getApiBaseUrl()

  // 1) ขอ CAPTCHA token ใหม่ทุกครั้ง (token ใช้ได้ครั้งเดียว)
  const captcha = await requestCaptchaToken()
  if (captcha.status === 'cancelled') {
    sendLog('warn', 'ยกเลิกการเข้าสู่ระบบ (ปิดหน้ายืนยันตัวตน)')
    return { success: false, cancelled: true, message: 'ยกเลิกการเข้าสู่ระบบ' }
  }
  if (captcha.status === 'error') {
    return { success: false, message: captcha.message }
  }
  const turnstileToken = captcha.status === 'token' ? captcha.token : null

  // 2) ส่ง login พร้อม token
  sendLog('info', `Login: ${email}`, `API: ${baseUrl}`)
  try {
    const result = await login(email, password, rememberMe, turnstileToken)
    const returnValue = JSON.parse(JSON.stringify(result))
    if (returnValue.success !== false) {
      sendLog('success', `Login สำเร็จ: ${result.data?.user?.name || email}`)
    } else {
      sendLog('error', 'Login ล้มเหลว', returnValue.message || JSON.stringify(returnValue))
    }
    return returnValue
  } catch (error) {
    const status = error.response?.status
    const apiMsg = error.response?.data?.message || error.response?.data?.error
    const errMsg = apiMsg || error.message
    sendLog('error', `Login Error${status ? ` (${status})` : ''}`, `${errMsg}\n${baseUrl}/auth/login\n${JSON.stringify(error.response?.data || {})}`)
    if (isCaptchaFailed(error)) {
      // token ถูกใช้ไปแล้ว — กด login ครั้งถัดไปจะเปิด modal ขอ token ใหม่เสมอ
      return {
        success: false,
        captchaFailed: true,
        message: 'ยืนยันตัวตนไม่สำเร็จ กรุณากดเข้าสู่ระบบเพื่อยืนยันใหม่อีกครั้ง'
      }
    }
    return {
      success: false,
      message: errMsg
    }
  }
})

ipcMain.handle('auth:verify', async () => {
  try {
    const result = await verifyToken()
    sendLog('info', `Token OK: ${result.data?.user?.name || result.data?.name || ''}`)
    return JSON.parse(JSON.stringify({ success: true, data: result.data }))
  } catch (error) {
    const status = error.response?.status
    sendLog('warn', `Token verify ล้มเหลว${status ? ` (${status})` : ''}`, error.response?.data?.message || error.message)
    return {
      success: false,
      message: error.message,
      status
    }
  }
})

ipcMain.handle('notify:show', (event, { type, title, body }) => {
  showNotification({ type, title, body })
})

ipcMain.handle('sound:play', (event, name) => {
  if (isSoundEnabled()) playSound(name)
})

ipcMain.handle('scan:test', async (event, barcode) => {
  // console.log(`🧪 Test scan triggered from UI: "${barcode}"`)
  await handleScan(barcode, { manual: true })
  return { success: true }
})

ipcMain.handle('scan:cancel', async (event, scanId) => {
  try {
    const result = await cancelScan(scanId)
    // console.log(`✅ ยกเลิก scan #${scanId} สำเร็จ`)
    return { success: true, data: result.data }
  } catch (error) {
    console.error('❌ ยกเลิก scan ล้มเหลว:', error.response?.data || error.message)
    return {
      success: false,
      message: error.response?.data?.message || error.message,
      status: error.response?.status
    }
  }
})

ipcMain.handle('auth:microsoft', async () => {
  return new Promise((resolve) => {
    const authWindow = new BrowserWindow({
      width: 480,
      height: 660,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        partition: 'persist:ms-auth'
      },
      parent: mainWindow,
      modal: true,
      title: 'Microsoft Login',
      autoHideMenuBar: true
    })
    authWindow.setMenu(null)

    let resolved = false
    const finish = (result) => {
      if (resolved) return
      resolved = true
      if (!authWindow.isDestroyed()) authWindow.close()
      resolve(result)
    }

    const checkUrl = (url) => {
      try {
        const u = new URL(url)
        const token = u.searchParams.get('token')
        const error = u.searchParams.get('error')
        const message = u.searchParams.get('message')
        if (token) {
          sendLog('success', 'Microsoft Login สำเร็จ')
          finish({ success: true, token })
        } else if (error) {
          const msg = message ? decodeURIComponent(message) : error
          sendLog('error', `Microsoft Login ล้มเหลว: ${msg}`)
          finish({ success: false, message: msg })
        }
      } catch {}
    }

    authWindow.webContents.on('will-redirect', (_, url) => checkUrl(url))
    authWindow.webContents.on('will-navigate', (_, url) => checkUrl(url))
    authWindow.webContents.on('did-navigate', (_, url) => checkUrl(url))
    authWindow.webContents.on('did-fail-load', (_, code, desc) => {
      sendLog('error', `Microsoft Login โหลดไม่ได้ (${code})`, desc)
      finish({ success: false, message: `เชื่อมต่อ server ไม่ได้ กรุณาตรวจสอบ backend (${desc})` })
    })
    authWindow.on('closed', () => finish({ success: false, message: 'ปิดหน้าต่างก่อนเข้าสู่ระบบ' }))

    const msUrl = `${getApiBaseUrl()}/auth/microsoft`
    sendLog('info', 'เปิดหน้า Microsoft Login', msUrl)
    authWindow.loadURL(msUrl)
  })
})

ipcMain.handle('stations:get', async (event, search) => {
  try {
    const result = await getStations(search)
    sendLog('info', `โหลดจุดตรวจ: ${result.data?.length || 0} รายการ`)
    return JSON.parse(JSON.stringify(result))
  } catch (error) {
    const status = error.response?.status
    sendLog('error', `โหลดจุดตรวจล้มเหลว${status ? ` (${status})` : ''}`, error.response?.data?.message || error.message)
    return { success: false, message: error.message }
  }
})

ipcMain.handle('stations:getLab', async () => {
  try {
    const result = await getLabStations()
    sendLog('info', `โหลดจุดตรวจ LAB: ${result.data?.length || 0} รายการ`)
    return JSON.parse(JSON.stringify(result))
  } catch (error) {
    const status = error.response?.status
    sendLog('error', `โหลดจุดตรวจ LAB ล้มเหลว${status ? ` (${status})` : ''}`, error.response?.data?.message || error.message)
    return { success: false, message: error.message }
  }
})

ipcMain.handle('cngroups:get', async (event, search) => {
  try {
    const result = await getCNGroups(search)
    sendLog('info', `โหลด CNGroup: ${result.data?.length || 0} รายการ`)
    return JSON.parse(JSON.stringify(result))
  } catch (error) {
    const status = error.response?.status
    sendLog('error', `โหลด CNGroup ล้มเหลว${status ? ` (${status})` : ''}`, error.response?.data?.message || error.message)
    return { success: false, message: error.message }
  }
})

// ==========================================
// Lab Recheck IPC Handlers
// ==========================================

ipcMain.handle('recheck:cancel', async (event, scanItemId) => {
  try {
    const result = await cancelRecheck(scanItemId)
    return JSON.parse(JSON.stringify(result))
  } catch (error) {
    return { success: false, message: error.response?.data?.message || error.message }
  }
})

ipcMain.handle('recheck:summary', async (event, cnGroupId) => {
  try {
    const result = await getRecheckSummary(cnGroupId)
    return JSON.parse(JSON.stringify(result))
  } catch (error) {
    const status = error.response?.status
    const message = error.response?.data?.message || error.message
    sendLog('warn', `โหลดสรุป recheck ไม่สำเร็จ${status ? ` (${status})` : ''}`, message)
    return { success: false, message }
  }
})

ipcMain.handle('patient:lookup', async (event, { cn, stationId }) => {
  try {
    const result = await lookupPatient(cn, stationId)
    return JSON.parse(JSON.stringify(result))
  } catch (error) {
    const status = error.response?.status
    return {
      success: false,
      message: status === 404
        ? 'ไม่พบผู้ป่วยจาก CN นี้ในจุดตรวจที่เลือก'
        : error.response?.data?.message || error.message
    }
  }
})

ipcMain.handle('remark-reasons:get', async () => {
  try {
    const result = await getRemarkReasons()
    return JSON.parse(JSON.stringify(result))
  } catch (error) {
    return { success: false, message: error.message }
  }
})

ipcMain.handle('station-remark:create', async (event, data) => {
  try {
    const result = await createStationRemark(data)
    return JSON.parse(JSON.stringify(result))
  } catch (error) {
    return {
      success: false,
      message: error.response?.data?.message || error.message
    }
  }
})

ipcMain.handle('station-remark:delete', async (event, { patientCNGroupId, stationId, cnGroupId }) => {
  try {
    const result = await deleteStationRemark(patientCNGroupId, stationId, cnGroupId)
    return JSON.parse(JSON.stringify(result))
  } catch (error) {
    return {
      success: false,
      message: error.response?.data?.message || error.message
    }
  }
})

// ==========================================
// App Lifecycle
// ==========================================

// ==========================================
// Auto Updater
// ==========================================

function setupAutoUpdater() {
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true

  autoUpdater.on('checking-for-update', () => {
    sendLog('info', 'กำลังตรวจสอบอัพเดท...')
  })

  autoUpdater.on('update-available', (info) => {
    sendLog('info', `พบเวอร์ชันใหม่: ${info.version}`)
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('updater:status', { type: 'available', version: info.version })
    }
  })

  autoUpdater.on('update-not-available', () => {
    sendLog('info', 'แอปเป็นเวอร์ชันล่าสุดแล้ว')
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('updater:status', { type: 'not-available' })
    }
  })

  autoUpdater.on('download-progress', (progress) => {
    const pct = Math.round(progress.percent)
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('updater:status', { type: 'downloading', percent: pct })
    }
  })

  autoUpdater.on('update-downloaded', (info) => {
    sendLog('success', `ดาวน์โหลดอัพเดทเสร็จ: ${info.version} — พร้อมติดตั้ง`)
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('updater:status', { type: 'downloaded', version: info.version })
    }
  })

  autoUpdater.on('error', (err) => {
    sendLog('error', 'ตรวจสอบอัพเดทล้มเหลว', err.message)
  })
}

ipcMain.handle('updater:download', () => {
  autoUpdater.downloadUpdate()
})

ipcMain.handle('updater:install', () => {
  autoUpdater.quitAndInstall()
})

app.whenReady().then(() => {
  createWindow()
  startScannerWorker()

  mainWindow.webContents.once('did-finish-load', () => {
    sendLog('info', 'แอปเริ่มต้นแล้ว', `API: ${getApiBaseUrl()}`)
    const isDev = process.env.NODE_ENV === 'development' || process.argv.includes('--dev')
    if (!isDev) {
      setupAutoUpdater()
      setTimeout(() => {
        autoUpdater.checkForUpdates().catch((err) => {
          sendLog('error', 'ตรวจสอบอัพเดทล้มเหลว', err.message)
        })
      }, 3000)
    }
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', () => {
  stopScannerWorker()
})
