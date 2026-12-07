/**
 * 环境检测工具
 */

/**
 * 检测是否在 Tauri 环境中
 */
export function isTauri(): boolean {
  return typeof window !== 'undefined' && !!(window as any).__TAURI_INTERNALS__
}

/**
 * 获取当前环境
 */
export function getEnv(): 'web' | 'tauri' {
  return isTauri() ? 'tauri' : 'web'
}

/**
 * 检测手机/平板浏览器（在线体验仅支持桌面端）：
 * 1. UA 命中移动设备 → 移动端；
 * 2. 桌面操作系统 UA（Windows NT / X11 / CrOS）明确排除——Win 触屏笔记本
 *    （maxTouchPoints>1）配 1366×768 等小分辨率屏会被「触屏+小屏」启发式误判，
 *    桌面系统一律视为桌面端；
 * 3. Macintosh UA 可能是 Mac 或 iPadOS 桌面模式（后者触屏且屏小），用触屏+小屏判定；
 * 4. 其他 UA 沿用触屏+小屏启发式（折叠屏等）。
 */
export function isMobileBrowser(): boolean {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') return false
  const ua = navigator.userAgent || ''
  if (/Android|iPhone|iPod|iPad/i.test(ua)) return true
  if (/Windows NT|X11|CrOS/i.test(ua)) return false
  const touch = (navigator.maxTouchPoints ?? 0) > 1
  const small = Math.min(window.screen?.width || 0, window.screen?.height || 0) < 900
  return touch && small
}
