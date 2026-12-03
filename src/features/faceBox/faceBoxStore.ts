/**
 * 背景字面框配置 Store
 *
 * 与背景字体提示（纯内存）不同，字面框配置持久化到工程文件：
 * 直接读写 projectStore.selectedFile.faceBox，每次修改标记工程未保存。
 *
 * 设置分两级作用域（与背景字体提示一致）：
 * - applyToAll = true：使用全局 enabled/margin，所有字符生效
 * - applyToAll = false：仅当前字符生效，按字符 uuid 存 perChar
 */

import { defineStore } from 'pinia'
import { computed } from 'vue'
import { useProjectStore } from '@/stores/project'
import { useCharacterStore } from '@/stores/character'
import type { IFaceBoxConfig } from '@/core/types'

/** 字面框外边距默认值（em 单位；信息面板用 number input 编辑，范围 0~500） */
export const DEFAULT_FACE_BOX_MARGIN = 50

const DEFAULT_CONFIG = (): IFaceBoxConfig => ({
  applyToAll: false,
  enabled: false,
  margin: DEFAULT_FACE_BOX_MARGIN,
})

export const useFaceBoxStore = defineStore('faceBox', () => {
  const projectStore = useProjectStore()
  const characterStore = useCharacterStore()

  const config = computed<IFaceBoxConfig>(() => {
    const f = projectStore.selectedFile
    return f?.faceBox ?? DEFAULT_CONFIG()
  })

  function ensure(): IFaceBoxConfig {
    const f = projectStore.selectedFile
    if (!f) return DEFAULT_CONFIG()
    if (!f.faceBox) {
      f.faceBox = DEFAULT_CONFIG()
    }
    if (!f.faceBox.perChar) f.faceBox.perChar = {}
    return f.faceBox
  }

  function markUnsaved(): void {
    const f = projectStore.selectedFile
    if (f) projectStore.markFileUnsaved(f.uuid)
  }

  /** 面板显示用：当前编辑字符的生效配置 */
  const effective = computed(() => {
    const c = config.value
    if (c.applyToAll) return { enabled: c.enabled, margin: c.margin }
    const uuid = characterStore.editingCharacter?.uuid
    const per = uuid ? c.perChar?.[uuid] : undefined
    return per
      ? { enabled: per.enabled, margin: per.margin }
      : { enabled: false, margin: c.margin }
  })

  /** 重绘签名：编辑器 watch 此值，变化时重绘画布 */
  const renderSignature = computed(() => {
    const e = effective.value
    return `${e.enabled}|${e.margin}`
  })

  /** 指定字符的生效配置（画布渲染用，与面板当前字符解耦） */
  function effectiveConfigFor(uuid: string | undefined): { enabled: boolean; margin: number } {
    const c = config.value
    if (c.applyToAll) return { enabled: c.enabled, margin: c.margin }
    const per = uuid ? c.perChar?.[uuid] : undefined
    return per
      ? { enabled: per.enabled, margin: per.margin }
      : { enabled: false, margin: c.margin }
  }

  /** 设置显示开关：按作用域路由写入 */
  function setEnabled(v: boolean): void {
    const c = ensure()
    if (c.applyToAll) {
      c.enabled = v
    } else {
      const uuid = characterStore.editingCharacter?.uuid
      if (uuid) {
        c.perChar![uuid] = { enabled: v, margin: c.perChar![uuid]?.margin ?? c.margin }
      }
    }
    markUnsaved()
  }

  /** 设置字面框外边距：按作用域路由写入 */
  function setMargin(v: number): void {
    const c = ensure()
    if (c.applyToAll) {
      c.margin = v
    } else {
      const uuid = characterStore.editingCharacter?.uuid
      if (uuid) {
        c.perChar![uuid] = { enabled: c.perChar![uuid]?.enabled ?? false, margin: v }
      }
    }
    markUnsaved()
  }

  /** 切换作用域：先把当前生效值复制到新目标存储，避免视觉跳变 */
  function setApplyToAll(v: boolean): void {
    const c = ensure()
    if (v === c.applyToAll) return
    const e = effective.value
    if (v) {
      c.enabled = e.enabled
      c.margin = e.margin
      c.applyToAll = true
    } else {
      const uuid = characterStore.editingCharacter?.uuid
      if (uuid) {
        c.perChar![uuid] = { enabled: e.enabled, margin: e.margin }
      }
      c.applyToAll = false
    }
    markUnsaved()
  }

  return {
    config,
    effective,
    renderSignature,
    effectiveConfigFor,
    setEnabled,
    setMargin,
    setApplyToAll,
  }
})
