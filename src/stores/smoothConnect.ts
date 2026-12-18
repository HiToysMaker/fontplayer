/**
 * 平滑连接工具状态
 * 点击工具栏「平滑连接」按钮进入工具态，右侧面板展示选项；
 * 确认后执行连接；退出/切换组件时恢复默认值。
 */

import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
import { useToolStore } from './tool'
import type { SmoothConnectMode } from '@/features/editor/services/SmoothConnectService'

export const useSmoothConnectStore = defineStore('smoothConnect', () => {
  const active = ref(false)
  const radius = ref(30)
  const mode = ref<SmoothConnectMode>('group')

  const DEFAULT_RADIUS = 30
  const DEFAULT_MODE: SmoothConnectMode = 'group'

  function resetDefaults() {
    radius.value = DEFAULT_RADIUS
    mode.value = DEFAULT_MODE
  }

  function activate() {
    active.value = true
    resetDefaults()
  }

  function deactivate() {
    active.value = false
    resetDefaults()
  }

  function setRadius(v: number) {
    radius.value = v
  }

  function setMode(v: SmoothConnectMode) {
    mode.value = v
  }

  // 切换工具即退出平滑连接（选择其他工具视为退出操作）
  const toolStore = useToolStore()
  watch(
    () => toolStore.tool,
    (t) => {
      if (active.value && t && t !== 'smooth-connect') {
        deactivate()
      }
    },
  )

  return {
    active,
    radius,
    mode,
    activate,
    deactivate,
    resetDefaults,
    setRadius,
    setMode,
  }
})
