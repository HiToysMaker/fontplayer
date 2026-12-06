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
 * UA 命中移动设备，或触屏且屏幕较小（折叠屏/平板竖屏等 UA 未命中的情况）
 */
export function isMobileBrowser(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent || ''
  const touch = navigator.maxTouchPoints > 1
  const small = Math.min(window.screen?.width || 0, window.screen?.height || 0) < 900
  return /Android|iPhone|iPad|iPod|Windows Phone|Mobile/i.test(ua) || (touch && small)
}
