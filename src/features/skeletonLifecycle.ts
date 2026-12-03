/**
 * 骨架生命周期: 删除钢笔组件时的联动处理。
 *
 * 绑定骨架后删除钢笔组件:
 * - 无剩余钢笔组件 → 骨架失去绑定目标, 连骨架一并删除 (与 GlyphParamsPanel.removeSkeleton 同构的清理);
 * - 仍有其他钢笔组件 → 立即重新绑定 (剔除已删除组件, 不防抖)。
 *
 * 由 glyphStore.removeComponent 统一调用, 覆盖列表右键删除/剪切/菜单与键盘删除等全部路径。
 */
import { instanceManager } from '@/core/instance/InstanceManager'
import { CustomGlyph } from '@/core/instance/CustomGlyph'
import { kai_strokes as strokes } from '@/templates/strokes_1'
import { cancelSkeletonRebindScheduler, requestSkeletonRebindImmediately } from './skeletonRebindScheduler'
import {
  onSkeletonDragging,
  onSkeletonSelect,
  onWeightSetting,
  onSelectBone,
  selectedBone,
  selectedRefLineIdx,
  hoveredRefLineIdx,
  hoveredBindInfo,
  exitSkeletonFreeEdit,
} from '@/stores/skeletonDragger'
import { PenSelectTool } from '@/features/tools/select/PenSelectTool'

/**
 * 复位骨架交互状态 (骨架删除时调用)。
 * 关键: onSkeletonDragging 是普通 ref, 添加骨架(onChangeSkeleton)时置 true,
 * 删除骨架若不复位, SelectTool.onMouseUp 的 skeletonActive 恒为 true →
 * 点击不触发组件选择 → PenSelectTool 无法激活 → 无锚点/无法编辑。
 */
function resetSkeletonInteractionState(): void {
  onSkeletonDragging.value = false
  onSkeletonSelect.value = false
  onWeightSetting.value = false
  onSelectBone.value = false
  selectedBone.value = null
  selectedRefLineIdx.value = null
  hoveredRefLineIdx.value = null
  hoveredBindInfo.value = null
  // 自由编辑上下文同步清空, 避免 PenSelectTool 继续走骨架上下文渲染/命中
  PenSelectTool.skeletonFreeEditContext = null
  exitSkeletonFreeEdit()
}

/** 清理实例上的骨架运行时字段 (与 GlyphParamsPanel.removeSkeleton 中的清理一致) */
function clearInstanceSkeleton(inst: any): void {
  if (!inst) return
  inst.getSkeleton = null
  inst.onSkeletonDragStart = null
  inst.onSkeletonDrag = null
  inst.onSkeletonDragEnd = null
  inst._joints = []
  inst._reflines = []
}

/**
 * 删除字形骨架 (数据 + 实例运行时 + 骨架注入的参数)。
 * 与 GlyphParamsPanel.removeSkeleton 同构, 面板手动解绑也走这里。
 */
export function removeSkeletonFromGlyph(g: any, inst?: any): void {
  if (!g?.skeleton) return

  const { type } = g.skeleton

  if (type === 'glyphSkeleton') {
    clearInstanceSkeleton(inst)
    // 清理字重参数
    if (Array.isArray(g.parameters)) {
      const idx = (g.parameters as Array<any>).findIndex((p: any) => p?.name === '字重')
      if (idx !== -1) (g.parameters as Array<any>).splice(idx, 1)
    }
    g.skeleton = null
    resetSkeletonInteractionState()
    return
  }

  g.skeleton = null

  const stroke = strokes.find((s: any) => s.name === type)
  if (stroke) {
    clearInstanceSkeleton(inst)
    if (Array.isArray(g.parameters)) {
      const parameters = g.parameters as Array<any>
      for (let j = 0; j < stroke.params.length; j++) {
        const param = stroke.params[j]
        const idx = parameters.findIndex((p) => p?.name === param.name)
        if (idx !== -1) parameters.splice(idx, 1)
      }
      const otherParams = ['参考位置', '弯曲程度']
      for (let j = 0; j < otherParams.length; j++) {
        const idx = parameters.findIndex((p) => p?.name === otherParams[j])
        if (idx !== -1) parameters.splice(idx, 1)
      }
    }
  }
  resetSkeletonInteractionState()
}

/**
 * 删除钢笔组件后调用 (glyphStore.removeComponent):
 * 无剩余钢笔 → 连骨架一并删除; 仍有剩余 → 立即重绑剔除已删组件。
 */
export function onPenComponentRemoved(g: any): void {
  if (!g?.skeleton) return

  const remainingPens = (g.components || []).filter((c: any) => c.type === 'pen')
  // 未绑定的骨架 (预绑定状态, 无绑定数据): 无重绑意义, 且预绑定表单没有删除按钮,
  // 留着会卡死骨架交互状态 → 连骨架一并删除
  const hasBindData = !!(g.skeleton.skeletonBindData || g.skeleton.glyphSkeletonBindData)
  if (remainingPens.length === 0 || !hasBindData) {
    const inst = instanceManager.getInstance(
      g.uuid,
      () => new CustomGlyph(g),
      'glyph',
    )
    removeSkeletonFromGlyph(g, inst)
    // 无骨架后取消任何挂起的重绑 (重绑检查 hasBindData, 骨架已删)
    cancelSkeletonRebindScheduler()
    return
  }

  // 已绑定且仍有钢笔组件: 立即重绑, 绑定数据剔除已删除组件 (不防抖, 删除时自动执行)
  requestSkeletonRebindImmediately()
}
