import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import router from './router'
import { setupNaiveUI } from './plugins/naive-ui'
import { setupI18n } from './i18n'
import './assets/main.css'
import { warmupDictionary } from '@/features/dictionary/DictionaryService'

import { library } from '@fortawesome/fontawesome-svg-core'
import { FontAwesomeIcon } from '@fortawesome/vue-fontawesome'

// 按需导入图标 - 深路径导入避免把整个 solid 图标库打进 vite deps 预构建（约 1MB）
import { faHand as faHandSolid } from '@fortawesome/free-solid-svg-icons/faHand'
import { faArrowPointer } from '@fortawesome/free-solid-svg-icons/faArrowPointer'
import { faPenNib } from '@fortawesome/free-solid-svg-icons/faPenNib'
import { faDrawPolygon } from '@fortawesome/free-solid-svg-icons/faDrawPolygon'
import { faImage } from '@fortawesome/free-solid-svg-icons/faImage'
import { faFont } from '@fortawesome/free-solid-svg-icons/faFont'
import { faTerminal } from '@fortawesome/free-solid-svg-icons/faTerminal'
import { faSliders } from '@fortawesome/free-solid-svg-icons/faSliders'
import { faTableCells } from '@fortawesome/free-solid-svg-icons/faTableCells'
import { faLayerGroup } from '@fortawesome/free-solid-svg-icons/faLayerGroup'
import { faTextWidth } from '@fortawesome/free-solid-svg-icons/faTextWidth'
import { faHand as HandSolid } from '@fortawesome/free-solid-svg-icons/faHand'
import { faPercent } from '@fortawesome/free-solid-svg-icons/faPercent'
import { faArrowDownWideShort } from '@fortawesome/free-solid-svg-icons/faArrowDownWideShort'
import { faGamepad } from '@fortawesome/free-solid-svg-icons/faGamepad'
import { faMinus } from '@fortawesome/free-solid-svg-icons/faMinus'
import { faPlus } from '@fortawesome/free-solid-svg-icons/faPlus'
import { faXmark } from '@fortawesome/free-solid-svg-icons/faXmark'
import { faMagnifyingGlass } from '@fortawesome/free-solid-svg-icons/faMagnifyingGlass'
import { faCircleInfo } from '@fortawesome/free-solid-svg-icons/faCircleInfo'
import { faWrench } from '@fortawesome/free-solid-svg-icons/faWrench'
import { faBolt } from '@fortawesome/free-solid-svg-icons/faBolt'
import { faCopy } from '@fortawesome/free-solid-svg-icons/faCopy'
import { faTrash } from '@fortawesome/free-solid-svg-icons/faTrash'
import { faFolderOpen } from '@fortawesome/free-solid-svg-icons/faFolderOpen'
import { faArchive } from '@fortawesome/free-solid-svg-icons/faArchive'
import { faArrowsLeftRight } from '@fortawesome/free-solid-svg-icons/faArrowsLeftRight'
import { faFile } from '@fortawesome/free-solid-svg-icons/faFile'
import { faFileImport } from '@fortawesome/free-solid-svg-icons/faFileImport'
import { faPencil } from '@fortawesome/free-solid-svg-icons/faPencil'
import { faUpload } from '@fortawesome/free-solid-svg-icons/faUpload'
import { faDownload } from '@fortawesome/free-solid-svg-icons/faDownload'
import { faTicket } from '@fortawesome/free-solid-svg-icons/faTicket'
import { faGear } from '@fortawesome/free-solid-svg-icons/faGear'
import { faGears } from '@fortawesome/free-solid-svg-icons/faGears'
import { faCubes } from '@fortawesome/free-solid-svg-icons/faCubes'
import { faFlask } from '@fortawesome/free-solid-svg-icons/faFlask'
import { faList } from '@fortawesome/free-solid-svg-icons/faList'
import { faCircleCheck } from '@fortawesome/free-solid-svg-icons/faCircleCheck'
import { faCircleXmark } from '@fortawesome/free-solid-svg-icons/faCircleXmark'
import { faLock } from '@fortawesome/free-solid-svg-icons/faLock'
import { faLockOpen } from '@fortawesome/free-solid-svg-icons/faLockOpen'
import { faEye } from '@fortawesome/free-solid-svg-icons/faEye'
import { faEyeSlash } from '@fortawesome/free-solid-svg-icons/faEyeSlash'
import { faPenToSquare } from '@fortawesome/free-solid-svg-icons/faPenToSquare'
import { faMagnifyingGlassMinus } from '@fortawesome/free-solid-svg-icons/faMagnifyingGlassMinus'
import { faMagnifyingGlassPlus } from '@fortawesome/free-solid-svg-icons/faMagnifyingGlassPlus'
import { faArrowUp } from '@fortawesome/free-solid-svg-icons/faArrowUp'
import { faArrowDown } from '@fortawesome/free-solid-svg-icons/faArrowDown'
import { faChevronLeft } from '@fortawesome/free-solid-svg-icons/faChevronLeft'
import { faChevronRight } from '@fortawesome/free-solid-svg-icons/faChevronRight'
import { faChevronUp } from '@fortawesome/free-solid-svg-icons/faChevronUp'
import { faChevronDown } from '@fortawesome/free-solid-svg-icons/faChevronDown'
import { faEllipsisVertical } from '@fortawesome/free-solid-svg-icons/faEllipsisVertical'
import { faPlay } from '@fortawesome/free-solid-svg-icons/faPlay'
import { faStop } from '@fortawesome/free-solid-svg-icons/faStop'
import { faGripVertical } from '@fortawesome/free-solid-svg-icons/faGripVertical'
import { faFilm } from '@fortawesome/free-solid-svg-icons/faFilm'
import { faRotate } from '@fortawesome/free-solid-svg-icons/faRotate'
import { faSquarePlus } from '@fortawesome/free-solid-svg-icons/faSquarePlus'
import { faDiagramProject } from '@fortawesome/free-solid-svg-icons/faDiagramProject'
import { faFileCode } from '@fortawesome/free-solid-svg-icons/faFileCode'
import { faCircleQuestion } from '@fortawesome/free-solid-svg-icons/faCircleQuestion'
import { faQuestion } from '@fortawesome/free-solid-svg-icons/faQuestion'
import { faShapes } from '@fortawesome/free-solid-svg-icons/faShapes'
import { faBezierCurve } from '@fortawesome/free-solid-svg-icons/faBezierCurve'


// 按需导入图标 - 从 @fortawesome/free-regular-svg-icons
import {
	faHand,
	faSquare as faSquare_regular,
	faCircle as faCircle_regular,
} from '@fortawesome/free-regular-svg-icons'

import localForage from 'localforage'
import { isTauri, isMobileBrowser } from '@/utils/env'

// 配置 localForage
localForage.config({
  driver: localForage.INDEXEDDB,
  name: 'fontplayer_refractor',
  version: 1.0,
  size: 4980736,
  storeName: 'keyvaluepairs',
  description: 'fontplayer refactor database'
})

declare global {
  interface Window {
    FP: any
    constantsMap: any
    glyph: any
    comp_glyph: any
    character: any
    __constants: any
    __parameters: any
    __script: any
    __is_web: boolean
    __uuid: string
  }
}


/**
 * 控制台输出治理:
 * - 生产: log/info/debug/warn 一律空操作(消除刷屏与参数求值开销); console.error 保留;
 * - DEV: 默认静音热路径日志, 只放行探针/普查白名单前缀([dragCost]/[dragProbe]/[memCensus]/[probe]);
 *        需要看全部日志时在控制台执行 localStorage.debugConsole = '1' 并刷新。
 */
if (!import.meta.env.DEV) {
  const noop = () => {}
  console.log = noop
  console.info = noop
  console.debug = noop
  console.warn = noop
} else {
  const PROBE_PREFIXES = ['[dragCost', '[dragProbe', '[memCensus', '[probe]', '[faceBox', '[InfoPanel', '[CustomGlyph.render', '[CG.render']
  const fullLogs = (() => {
    try {
      return localStorage.getItem('debugConsole') === '1'
    } catch {
      return true
    }
  })()
  const origLog = console.log.bind(console)
  const origInfo = console.info.bind(console)
  const origDebug = console.debug.bind(console)
  const origWarn = console.warn.bind(console)
  const makeFilter = (orig: (...a: any[]) => void) => (...args: any[]) => {
    const head = typeof args[0] === 'string' ? args[0] : ''
    if (fullLogs || PROBE_PREFIXES.some((p) => head.startsWith(p))) {
      orig(...args)
    }
  }
  console.log = makeFilter(origLog)
  console.info = makeFilter(origInfo)
  console.debug = makeFilter(origDebug)
  console.warn = makeFilter(origWarn)
}

const app = createApp(App)
const pinia = createPinia()

app.config.errorHandler = (err, vm, info) => {
  console.error('全局错误:', err, info)
  // 阻止错误传播，避免页面刷新
  // 在开发环境中，仍然显示错误信息
  if (import.meta.env.DEV) {
    console.error('错误详情:', {
      error: err,
      component: vm,
      info,
      stack: err instanceof Error ? err.stack : undefined
    })
  }
  // 返回 false 表示错误已处理，不会导致页面刷新
  return false
}

// 捕获未处理的 Promise 拒绝
window.addEventListener('unhandledrejection', (event) => {
  console.error('未处理的 Promise 拒绝:', event.reason)
  // 阻止默认行为（页面刷新）
  event.preventDefault()
  // 在开发环境中显示详细信息
  if (import.meta.env.DEV) {
    console.error('Promise 拒绝详情:', {
      reason: event.reason,
      promise: event.promise
    })
  }
})

// 捕获未处理的错误
window.addEventListener('error', (event) => {
  const errorMessage =
    event.error instanceof Error ? event.error.message : String(event.message || event.error || '')
  // ResizeObserver 单帧回调超限是浏览器内部良性通知（元素尺寸会在下一帧自动修正，
  // 不影响渲染与功能），忽略以免污染错误日志。
  // 探针：若代码存在真实回环（尺寸互反馈不收敛），该错误会每帧连续爆发；良性级联
  // 只在布局事件时偶发一次并收敛。DEV 下按频次打印（前5次全量，之后仅在新一轮爆发时）。
  if (errorMessage.includes('ResizeObserver loop')) {
    event.preventDefault()
    if (import.meta.env.DEV) {
      const w = window as Window & { __roProbe?: { count: number; lastTs: number } }
      const p = w.__roProbe ?? { count: 0, lastTs: -1 }
      const now = performance.now()
      p.count += 1
      const delta = p.lastTs < 0 ? -1 : Math.round(now - p.lastTs)
      if (p.count <= 5 || delta > 500) {
        console.warn('[probe] ResizeObserver loop #' + p.count + ', ' + delta + 'ms since last')
      }
      p.lastTs = now
      w.__roProbe = p
    }
    return true
  }
  console.error('未处理的错误:', event.error || event.message)
  // 阻止默认行为（页面刷新）
  event.preventDefault()
  // 在开发环境中显示详细信息
  if (import.meta.env.DEV) {
    console.error('错误详情:', {
      message: event.message,
      filename: event.filename,
      lineno: event.lineno,
      colno: event.colno,
      error: event.error
    })
  }
  // 返回 true 表示错误已处理
  return true
})

// 将图标添加到 library
library.add(
  faCircleCheck,
  faLock,
  faEye,
  faEyeSlash,
	faArrowPointer,
	faPenNib,
	faDrawPolygon,
	faImage,
	faFont,
	faTerminal,
	faSliders,
	faTableCells,
	faLayerGroup,
	faTextWidth,
	faHandSolid,
	faPercent,
	faArrowDownWideShort,
	faGamepad,
	faMinus,
	faPlus,
	faXmark,
	faMagnifyingGlass,
	faCircleInfo,
	faBolt,
	faWrench,
	faCopy,
	faTrash,
	faFolderOpen,
	faArchive,
	faArrowsLeftRight,
	faFile,
	faFileImport,
	faPencil,
	faUpload,
	faDownload,
	faTicket,
	faGear,
	faGears,
	faCubes,
	faFlask,
	faList,
	faCircleCheck,
	faCircleXmark,
	faLock,
	faLockOpen,
	faEye,
	faEyeSlash,
	faHand,
	faPlay,
	faStop,
	faGripVertical,
	faFilm,
	faRotate,
	faSquarePlus,
	faDiagramProject,
	faFileCode,
	faCircleQuestion,
	faQuestion,
	faSquare_regular,
	faCircle_regular,
  faPenToSquare,
  faMagnifyingGlassMinus,
  faMagnifyingGlassPlus,
	faArrowUp,
	faArrowDown,
	faChevronLeft,
	faChevronRight,
	faChevronUp,
	faChevronDown,
	faEllipsisVertical,
	faTrash,
  faShapes,
  faBezierCurve,
)

app.use(pinia)
app.use(router)
setupNaiveUI(app)
setupI18n(app)

// 注册 FontAwesome 全局组件
app.component('font-awesome-icon', FontAwesomeIcon)

// MARK-DEVTOOLS: 生产环境临时调试快捷键 Cmd+Shift+I，打包版也可打开 DevTools，日后删除
document.addEventListener('keydown', async (e) => {
  if (e.metaKey && e.shiftKey && e.key === 'I') {
    try {
      const { invoke } = await import('@tauri-apps/api/core')
      await invoke('open_devtools_cmd')
    } catch {}
  }
})
// END-MARK-DEVTOOLS

// 白屏重载恢复：webview 进程死亡后页面会带着 hash 重载（正常打开 app 无 hash），
// 此时若 hash 在 #/editor 且 store 为空，先从 IndexedDB 快照恢复会话再挂载，
// 避免空 store 白屏闪烁。恢复失败静默进入正常流程。
void (async () => {
  // 网页版仅支持桌面端：手机/平板直接访问演示地址时显示提示，不挂载应用
  if (!isTauri() && isMobileBrowser()) {
    const appEl = document.getElementById('app')
    if (appEl) {
      appEl.innerHTML =
        '<div style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background-color:#14161e;padding:24px;">' +
        '<div style="max-width:340px;width:100%;text-align:center;background-color:#1b1e28;border:1px solid #3b4154;border-radius:16px;padding:28px 24px;">' +
        '<div style="font-size:17px;font-weight:700;color:#eef1f7;margin-bottom:12px;">请在电脑上体验</div>' +
        '<div style="font-size:14px;color:#aab1c2;line-height:1.7;margin-bottom:8px;">字玩在线体验为桌面端设计，暂不支持手机访问。请使用电脑浏览器打开本页面。</div>' +
        '</div></div>'
    }
    return
  }

  if (location.hash.startsWith('#/editor')) {
    try {
      const { restoreLastSession } = await import('@/features/sessionSnapshot/restoreSession')
      await restoreLastSession({ auto: true })
    } catch {
      /* 恢复失败静默进入正常流程 */
    }
  }
  app.mount('#app')

  // DEV-only 内存普查: 每 5 分钟记录缓存池/工程数据体积, 定位长时间运行后的内存残留。
  // 动态加载：memCensus 会拉入 CanvasManager/工程 store 等编辑核心依赖，
  // 静态导入会把它们带进 web 欢迎页首屏 chunk（渐进加载）
  if (import.meta.env.DEV) {
    void import('@/features/memCensus').then(({ startMemCensus }) => startMemCensus())
  }

  // 空闲时预热读音释义数据（gzip 154KB，不阻塞启动）
  if (typeof (window as any).requestIdleCallback === 'function') {
    ;(window as any).requestIdleCallback(() => {
      warmupDictionary()
    }, { timeout: 3000 })
  } else {
    setTimeout(() => {
      warmupDictionary()
    }, 2000)
  }
})()

// ---- 全局修复 WKWebView 双击问题（macOS Tauri） ----
// 根因：WKWebView 在 mousedown 后触发 input blur，导致后续 click 事件丢失，
// 表现为「input 未失焦时按钮/标签页要点两次才生效」。
// 修复：capture 阶段检测 input 聚焦时按下任意可交互元素（按钮/标签页/复选/开关/
// 单选/选项/链接），在 pointerup/mouseup 之后延迟一个宏任务检查 click 是否真的到达：
// - click 被 blur 吞掉（WKWebView）→ 补发一次 click；
// - click 正常到达（web 端等正常环境）→ 不补发，避免双击。
// 关键：pointerup/mouseup 在部分 WKWebView 里也会间歇性被 blur 吞掉，因此
// 额外加一个从 mousedown 起的兜底定时器，保证即使 pointerup/mouseup 被吞也能补发。
// 统一覆盖所有按钮与 naive-ui 控件，无需逐处加 @pointerup。
// 注意：naive-ui 的 tab 元素 class 是 n-tabs-tab（.n-tab 匹配不到任何元素）
const WK_CLICK_RESCUE_INTERACTIVE_SELECTOR =
  'button, a, .n-button, .n-tabs-tab, .n-base-close, .n-base-select-option, .n-checkbox, .n-radio, .n-switch, .n-input-number'
document.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return
  const el = e.target as HTMLElement | null
  if (!el?.closest) return
  const tag = el.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
  const interactive = el.closest(WK_CLICK_RESCUE_INTERACTIVE_SELECTOR) as HTMLElement | null
  if (!interactive) return
  const activeEl = document.activeElement as HTMLElement | null
  if (!activeEl || (activeEl.tagName !== 'INPUT' && activeEl.tagName !== 'TEXTAREA')) return

  // 关键修复：在 mousedown 阶段同步 blur 掉聚焦的 input。
  // WKWebView 的 click 丢失根因是「mousedown 后 input 失焦」把后续 click 吞掉；
  // 这里抢在浏览器默认失焦之前主动 blur，让后续 mouseup/click 正常派发，
  // 这样「关闭按钮等无 @pointerup、只靠全局修复」的控件也能在第一次点击就生效，
  // 而不是依赖 pointerup 再去补发。
  activeEl.blur()

  let clicked = false
  let done = false
  let fallbackTimer: number | null = null
  const markClicked = () => { clicked = true }
  const finish = () => {
    if (done) return
    done = true
    document.removeEventListener('pointerup', finish, { capture: true })
    document.removeEventListener('mouseup', finish, { capture: true })
    if (fallbackTimer !== null) clearTimeout(fallbackTimer)
    // click 若未被吞会在 mouseup 之后立刻派发；延迟一个宏任务再判断，
    // 避免正常环境下补发造成双重触发
    setTimeout(() => {
      interactive.removeEventListener('click', markClicked, { capture: true })
      if (!clicked) {
        if (import.meta.env.DEV) {
          console.log('[WKClickRescue] click lost, redispatch on:', interactive.tagName, interactive.className)
        }
        interactive.click()
      }
    }, 0)
  }
  // pointerup/mouseup 正常触发 → finish 立即检查；
  // 若它们也被 blur 吞掉（部分 WKWebView 间歇出现）→ 用 mousedown 起的兜底定时器补发
  fallbackTimer = window.setTimeout(finish, 50)
  interactive.addEventListener('click', markClicked, { capture: true, once: true })
  document.addEventListener('pointerup', finish, { capture: true, once: true })
  document.addEventListener('mouseup', finish, { capture: true, once: true })
}, true)

// ---- 心跳保活：防止长期最小化后被 macOS 标记为空闲挂起 Web 进程 ----
setInterval(() => { void Date.now() }, 600_000) // 每10分钟一次心跳，防止 Web 进程被 macOS 标记为空闲

// ---- 窗口恢复 / 页面可见性变化处理（修复长期最小化后 WKWebView 白屏） ----

/** 检测 WebKit 合成器是否正常：创建 1x1 canvas 填充红色并读回像素 */
function isCompositorHealthy(): boolean {
  let c: HTMLCanvasElement | null = null
  try {
    c = document.createElement('canvas')
    c.width = 1; c.height = 1
    const ctx = c.getContext('2d')
    if (!ctx) return false
    ctx.fillStyle = '#ff0000'
    ctx.fillRect(0, 0, 1, 1)
    const pixel = ctx.getImageData(0, 0, 1, 1).data
    return pixel[0] > 200 && pixel[1] < 50
  } catch { return false }
  finally { c?.remove() }
}

async function handleAppRestored() {
  const compositorOk = isCompositorHealthy()

  // 诊断：写日志到文件（通过 Tauri command）
  try {
    const { invoke } = await import('@tauri-apps/api/core')
    const canvases = document.querySelectorAll('canvas.preview-canvas')
    let canvasPixels = 0
    canvases.forEach((c) => {
      try {
        const ctx = (c as HTMLCanvasElement).getContext('2d')
        if (ctx) {
          const d = ctx.getImageData(50, 50, 1, 1).data
          if (d[3] > 0) canvasPixels++
        }
      } catch {}
    })
    await invoke('log_diagnostic', {
      msg: `handleAppRestored: compositorOk=${compositorOk} canvasCount=${canvases.length} canvasWithContent=${canvasPixels}`,
    })
  } catch {}

  // 仅当合成器异常时才刷新，避免正常情况下的不必要重绘
  if (compositorOk) return
  if (import.meta.env.DEV) console.log('[app] compositor broken, forcing re-render')
  try {
    const { CanvasManager } = await import('@/core/canvas/CanvasManager')
    CanvasManager.forceCleanupAllCache()
  } catch {}
  window.dispatchEvent(new CustomEvent('force-character-list-refresh'))
  window.dispatchEvent(new CustomEvent('force-glyph-list-refresh'))
}

// Tauri 端：窗口聚焦恢复事件（仅 Tauri 环境有效）
try {
  const { listen } = await import('@tauri-apps/api/event')
  listen('window-focus-restored', () => { handleAppRestored() }).catch(() => {})
} catch {}

// Web 端兜底：页面可见性变化 + bfcache 恢复
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'hidden') {
    try {
      const { invoke } = await import('@tauri-apps/api/core')
      await invoke('log_diagnostic', { msg: 'visibility hidden (app minimized / background)' })
    } catch {}
    // 隐藏前立即快照会话（防最小化期间进程被杀丢数据）
    try {
      const { flushSnapshotNow } = await import('@/features/sessionSnapshot/SessionSnapshotService')
      flushSnapshotNow()
    } catch {}
  } else if (document.visibilityState === 'visible') {
    handleAppRestored()
  }
})
window.addEventListener('pageshow', (e) => {
  if ((e as PageTransitionEvent).persisted) handleAppRestored()
})

// 启用 Vite HMR
if (import.meta.hot) {
  import.meta.hot.accept()
  
  // 监听 HMR 更新
  import.meta.hot.on('vite:beforeUpdate', () => {
    console.log('[HMR] 准备更新...')
  })
  
  import.meta.hot.on('vite:afterUpdate', () => {
    console.log('[HMR] 更新完成')
  })
  
  import.meta.hot.on('vite:error', (err) => {
    console.error('[HMR] 更新错误:', err)
  })
}

export { app, pinia }
