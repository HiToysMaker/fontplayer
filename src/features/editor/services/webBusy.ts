import { ref } from 'vue'

/**
 * 全局「操作进行中」状态（进程内计数器，零依赖）：
 * web 端慢网络下模板导入等操作需要数秒且原本没有任何反馈，用户会以为卡死。
 * 各慢操作通过 withWebBusy 包裹；WebBusyToast 组件在计数器 > 0 时显示加载提示。
 * 该状态与 UI 解耦：Tauri 端本地加载无延迟，组件按 isTauri 直接不渲染，不受影响。
 */

const busyCount = ref(0)
const busyLabel = ref('')

export function isWebBusy(): boolean {
  return busyCount.value > 0
}

export function getWebBusyLabel(): string {
  return busyLabel.value
}

export function beginWebBusy(label?: string): void {
  busyCount.value++
  if (label) busyLabel.value = label
}

export function endWebBusy(): void {
  busyCount.value = Math.max(0, busyCount.value - 1)
  if (busyCount.value === 0) busyLabel.value = ''
}

/** 包裹异步操作：开始/结束 busy（异常也会正常结束） */
export async function withWebBusy<T>(fn: () => Promise<T>, label?: string): Promise<T> {
  beginWebBusy(label)
  try {
    return await fn()
  } finally {
    endWebBusy()
  }
}
