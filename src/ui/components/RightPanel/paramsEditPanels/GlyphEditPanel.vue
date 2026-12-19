<script setup lang="ts">
/**
 * 字形组件参数编辑面板
 * 支持字符和字形两种编辑模式
 */

import { ref, computed, watch, nextTick, onMounted, onUnmounted, onErrorCaptured } from 'vue'
import { storeToRefs } from 'pinia'
import {
  NInputNumber,
  NForm,
  NFormItem,
  NInput,
  NEmpty,
  NSlider,
  NSelect,
  NSwitch,
  NIcon,
  NButton,
  NColorPicker,
  NPopover,
  NModal,
  useDialog,
  useMessage,
} from 'naive-ui'
import { useI18n } from 'vue-i18n'
import { useComponentEditor } from '../composables/useComponentEditor'
import { useEditorStore } from '@/stores/editor'
import { useCharacterStore } from '@/stores/character'
import { useGlyphStore } from '@/stores/glyph'
import { useProjectStore } from '@/stores/project'
import { useCharacterGridEditStore } from '@/stores/characterGridEdit'
import { EditStatus, ParameterType, PostProcessRuleType, type IParameter, type ICustomGlyph, type IConstant, type IVariable, type ICharacterFileLite } from '@/core/types'
import type { IGlyphComponent, PostProcessRule, IDifferenceRule, IDifferenceRetainWhitespaceRule } from '@/core/types'
import { executeGlyphScript } from '@/core/script/ScriptExecutor'
import { instanceManager } from '@/core/instance/InstanceManager'
import { CustomGlyph } from '@/core/instance/CustomGlyph'
import { glyphSkeletonBind, glyphSkeletonRebind } from '@/features/glyphSkeletonBind'
import { releaseStoredBindRuntimeData } from '@/features/skeletonSampling'
import { rule1, getRestrictRuleMinMax, getRestrictLockedRange, isRestrictScope, paramRestrictEnabled } from '@/templates/config/restrict'
import { confirmComponentRemovalImpact } from '@/features/animation/animationIntegrity'
import { orderedListWithItemsForGlyph } from '@/core/utils/glyph'
import { PenSelectTool } from '@/features/tools/select/PenSelectTool'
import { skeletonFreeEdit, enterSkeletonFreeEdit, exitSkeletonFreeEdit } from '@/stores/skeletonDragger'
import { toolManager } from '@/features/tools/base/ToolManager'
import { useToolStore } from '@/stores/tool'
import { getEditCanvasContext } from '@/features/editor/editCanvas'
import { expandGlyphComponent } from '@/features/editor/services/FormatGlyphService'
import { precisionFromParamMax, roundToPrecision, adaptiveStep, adaptivePrecision } from '@/utils/number'
import { genUUID } from '@/utils/uuid'
import { bakeComponentTransformIntoPoints } from '@/core/utils/math'
import {
  collectCharacterComponentHits,
  collectProjectConstantUsageHitsAsync,
  collectStandaloneGlyphEditingHits,
  dedupeConstantUsageHitsByComponent,
} from '@/features/editor/globalParam/traverseConstantUsages'
import { characterDataManager } from '@/core/storage/CharacterDataManager'
import {
  useEditorConstantsSessionStore,
} from '@/stores/editorConstantsSession'

const { t } = useI18n()
const dialog = useDialog()
const message = useMessage()

const { selectedComponent, selectedComponentUUID, selectedComponents, modifyComponent, editStatus } = useComponentEditor()

// ---- 参数约束（字玩默认模板 + 模板菜单导入的标准黑体/标准宋体笔画） ----
// 约束开启：命中 restrict 规则的延伸参数锁定（输入禁用 + 有效范围 min=max=锁定值，
// 骨架拖拽按 getParamRange 夹取关键点位置保持不动），值回到约束默认；
// 约束关闭：可在规则范围（±150，始终覆盖原始数据）内自由调整。
// paramRestrictEnabled 为共享状态（templates/config/restrict），骨架拖拽参数更新同样受其约束
// 锁定前数值（按参数对象引用存储，锁定期间随 modifyComponent 深拷贝同步刷新引用）
const restrictOriginalValues = new Map<string, { compUuid: string; paramName: string; param: IParameter; value: number }>()

function getGlyphNameForRestrict(): string {
  if (!selectedComponent.value || selectedComponent.value.type !== 'glyph') return ''
  return (selectedComponent.value.value as any)?.name || (selectedComponent.value as any).name || ''
}

function getGlyphStyleForRestrict(): string {
  if (!selectedComponent.value || selectedComponent.value.type !== 'glyph') return ''
  return (selectedComponent.value.value as any)?.style || (selectedComponent.value as any)?.style || ''
}

/** 约束作用域：默认模板工程，或选中字形为标准黑体/标准宋体模板笔画 */
const restrictScopeActive = computed(() =>
  isRestrictScope(projectStore.selectedFile?.tag, getGlyphStyleForRestrict()),
)

/** 选中字形是否命中至少一条约束规则（无命中参数时不显示开关） */
const hasRestrictRuleParams = computed(() => {
  const glyphName = getGlyphNameForRestrict()
  if (!glyphName) return false
  return rule1.some((r: any) => r.name === glyphName)
})

function getRestrictedMinMax(paramName: string): { min?: number; max?: number } | null {
  const glyphName = getGlyphNameForRestrict()
  if (!glyphName) return null
  const tag = projectStore.selectedFile?.tag
  const style = getGlyphStyleForRestrict()
  const param = glyphParameters.value.find((p) => p.name === paramName)
  // 开关开启：命中规则的延伸参数返回锁定范围（min=max=锁定值）；
  // 开关关闭：约束作用域内始终使用规则 min/max（±150 覆盖原始数据）。
  const locked = getRestrictLockedRange(tag, style, glyphName, paramName, param)
  if (locked) return locked
  return getRestrictRuleMinMax(tag, style, glyphName, paramName)
}

/** 开关开启时，命中规则的 Number 延伸参数处于锁定状态（输入禁用） */
function isRestrictLocked(parameter: IParameter): boolean {
  if (!paramRestrictEnabled.value) return false
  if (parameter.type !== ParameterType.Number) return false
  return getRestrictedMinMax(parameter.name) !== null
}

/** 约束默认值：规则默认优先，其次模板导入时烤入的字形默认值 */
function getRestrictDefaultValue(ruleParam: any, parameter: IParameter): number | undefined {
  const ruleDefault = ruleParam?.default
  if (ruleDefault !== undefined) return ruleDefault
  const baked = (parameter as any).default
  if (baked !== undefined) return baked
  return undefined
}

/** 开启约束：记录锁定前数值，并把命中规则的延伸参数值回到约束默认 */
function applyRestrictToParameters() {
  if (!restrictScopeActive.value) return
  const glyphName = getGlyphNameForRestrict()
  if (!glyphName) return
  const rule = rule1.find((r: any) => r.name === glyphName)
  if (!rule) return
  for (const rp of rule.params) {
    for (const param of glyphParameters.value) {
      if (param.name !== rp.name || param.type !== ParameterType.Number) continue
      restrictOriginalValues.set(param.uuid, {
        compUuid: selectedComponent.value!.uuid,
        paramName: param.name,
        param,
        value: param.value as number,
      })
      const def = getRestrictDefaultValue(rp, param)
      if (def !== undefined) param.value = def
    }
  }
}

/** 关闭约束：恢复锁定前的数值（按参数对象引用写回，与当前选中状态无关） */
function restoreRestrictParameters() {
  for (const { param, value } of restrictOriginalValues.values()) {
    param.value = value
  }
  restrictOriginalValues.clear()
}

function setParamRestrict(enabled: boolean) {
  paramRestrictEnabled.value = enabled
  if (enabled) {
    applyRestrictToParameters()
  } else {
    restoreRestrictParameters()
  }
  getEditCanvasContext()?.onRender()
}

// 切换组件：恢复上一个组件的锁定前数值；新组件默认开启约束（仅锁定输入，不重置数值）。
// 无选中组件（如字形定义编辑页）时关闭约束，保证定义编辑页的骨架拖拽始终可倾斜
watch(() => selectedComponent.value?.uuid, () => {
  restoreRestrictParameters()
  paramRestrictEnabled.value = !!selectedComponent.value && restrictScopeActive.value
})

// 面板卸载（取消选择 / 切换页面）：关闭约束共享状态，避免字形定义编辑页的骨架拖拽被锁定
onUnmounted(() => {
  restoreRestrictParameters()
  paramRestrictEnabled.value = false
})

const showSetAsModal = ref(false)
const showSelectModal = ref(false)
const dialogTargetParam = ref<IParameter | null>(null)
const setAsConstantName = ref('')
const selectConstantUuid = ref<string | null>(null)

const glyphInstanceFillColor = computed(() => {
  const c = selectedComponent.value
  if (!c || c.type !== 'glyph') return null
  // 优先读组件级 fillColor，其次读 value（字形定义深拷贝）上的 fillColor
  const compFill = c.fillColor
  if (compFill && String(compFill).trim()) return compFill
  const valFill = (c.value as any)?.fillColor
  return valFill && String(valFill).trim() ? valFill : null
})

const handleGlyphInstanceFillColor = (color: string | null) => {
  if (!selectedComponent.value || selectedComponent.value.type !== 'glyph') return
  const trimmed = color?.trim()
  const glyphValue = selectedComponent.value.value as ICustomGlyph
  if (!glyphValue) return

  // 写入字形对象本身（component.value.fillColor），而非外层 component。
  // 同时传 fillColor: undefined 清除旧数据中外层 component 上的 fillColor（向后兼容迁移）
  const updated = { ...glyphValue, fillColor: trimmed || undefined }
  modifyComponent({ value: updated, fillColor: undefined })
}

// --- 骨架绑定自由编辑 ---

const showSkeletonBindingSection = computed(() => {
  if (!selectedComponent.value || selectedComponent.value.type !== 'glyph') return false
  const glyphValue = selectedComponent.value.value as ICustomGlyph
  return !!(glyphValue && glyphValue.skeleton)
})

const skeletonFreeEditMode = computed(() => skeletonFreeEdit.value)
function findInnerPenComponents(glyphValue: ICustomGlyph): IGlyphComponent[] {
  // 与绑定引擎对齐：只处理顶层的普通钢笔组件
  return (glyphValue.components || []).filter((c) => c.type === 'pen') as IGlyphComponent[]
}

async function handleEnterFreeEdit() {
  try {
    if (!selectedComponent.value || selectedComponent.value.type !== 'glyph') return
    // 锁定保护: 锁定的字形组件不可进入自由编辑
    if ((selectedComponent.value as any)?.lock) {
      message.warning(t('panels.paramsPanel.skeletonBinding.componentLocked'))
      return
    }
    const glyphValue = selectedComponent.value.value as ICustomGlyph
    const innerPens = findInnerPenComponents(glyphValue)
    if (innerPens.length === 0) {
      message.warning(t('panels.paramsPanel.skeletonBinding.noPenComponent'))
      return
    }

    if (import.meta.env.DEV) {
      console.log('[SampledBind] enterFreeEdit glyphUUID=' + selectedComponent.value.uuid +
        ' pens=' + innerPens.length +
        ' penUUIDs=' + innerPens.map((p) => p.uuid).join(',') +
        ' components=' + (glyphValue.components?.length || 0) +
        ' hasSkeleton=' + !!glyphValue.skeleton)
    }

    // 模板脚本生成的钢笔点没有 type/uuid/origin 属性，而 PenSelectTool 的
    // 锚点渲染与命中检测依赖这些属性，需要为每支钢笔补充。
    // 三次贝塞尔点结构 [anchor, control1, control2, anchor, ...]：
    // - 锚点在 i % 3 === 0
    // - control1（i % 3 === 1）属于前一锚点 (i-1)
    // - control2（i % 3 === 2）属于后一锚点 (i+1)
    const enrichedByUuid = new Map<string, any>()
    const bakedByUuid = new Map<string, { x: number; y: number; w: number; h: number }>()
    for (const innerPen of innerPens) {
      // 烘焙钢笔组件变换进 points(渲染器语义), 使自由编辑的锚点显示真实几何;
      // 编辑完成后 handleRebind 的包围盒归一化与之一致
      const baked = bakeComponentTransformIntoPoints((innerPen.value as any)?.points || [], {
        x: (innerPen as any).x,
        y: (innerPen as any).y,
        w: (innerPen as any).w,
        h: (innerPen as any).h,
        rotation: (innerPen as any).rotation,
        flipX: (innerPen as any).flipX,
        flipY: (innerPen as any).flipY,
      })
      const bakedPoints = baked ? baked.points : (innerPen.value as any)?.points
      if (baked) {
        bakedByUuid.set(innerPen.uuid, { x: baked.x, y: baked.y, w: baked.w, h: baked.h })
      }
      const rawPoints = bakedPoints
      let enrichedPoints = rawPoints
      if (Array.isArray(rawPoints)) {
        const uuids = rawPoints.map(() => genUUID())
        enrichedPoints = rawPoints.map((p: any, i: number) => {
          const isAnchor = i % 3 === 0
          let origin: string | null = null
          if (!isAnchor) {
            origin = i % 3 === 1
              ? uuids[i - 1]
              : uuids[Math.min(i + 1, rawPoints.length - 1)]
          }
          return {
            ...p,
            type: p.type || (isAnchor ? 'anchor' : 'control'),
            uuid: p.uuid || uuids[i],
            isShow: p.isShow !== undefined ? p.isShow : isAnchor,
            origin: p.origin !== undefined ? p.origin : origin,
          }
        })
      }
      enrichedByUuid.set(innerPen.uuid, { ...innerPen.value, points: enrichedPoints, editMode: true } as any)
    }

    const penUuidSet = new Set(innerPens.map((p) => p.uuid))
    const updatedComponents = glyphValue.components.map((c: any) => {
      if (!penUuidSet.has(c.uuid)) return c
      const bakedBox = bakedByUuid.get(c.uuid)
      const next = { ...c, value: enrichedByUuid.get(c.uuid) }
      // 烘焙过的钢笔: 归一化组件盒与旋转/翻转
      if (bakedBox) {
        next.x = bakedBox.x
        next.y = bakedBox.y
        next.w = bakedBox.w
        next.h = bakedBox.h
        next.rotation = 0
        next.flipX = false
        next.flipY = false
      }
      return next
    })

    const updatedGlyphValue = { ...glyphValue, components: updatedComponents }
    modifyComponent({ value: updatedGlyphValue })

    if (import.meta.env.DEV) {
      console.log('[SampledBind] enterFreeEdit modifyComponent done, selectedComponent still:',
        !!selectedComponent.value, selectedComponent.value?.type)
    }

    await nextTick()

    if (import.meta.env.DEV) {
      console.log('[SampledBind] enterFreeEdit after nextTick, selectedComponent:',
        !!selectedComponent.value, selectedComponent.value?.type)
    }

    // 全部图层笔进入上下文 (实线编辑 + 虚线幽灵); 点击幽灵锚点即切换 active 笔编辑该图层。
    // 默认 active = 离当前参数值最近的关键帧图层的第一支笔 (进入时跳变最小)
    const contextPens = innerPens
    let defaultActiveUUID = contextPens[0]?.uuid || ''
    {
      const vs = glyphValue.variables || []
      if (vs.length && vs[0]?.keyframes?.length) {
        const cur = Number(vs[0].value)
        let bestLayer = ''
        let bestD = Infinity
        for (const kf of vs[0].keyframes) {
          const d = Math.abs(Number(kf.value) - cur)
          if (d < bestD) {
            bestD = d
            bestLayer = kf.layer
          }
        }
        const layerUUIDs = new Set(glyphValue.layers?.[bestLayer] || [])
        const firstOfLayer = contextPens.find((p) => layerUUIDs.has(p.uuid))
        if (firstOfLayer) defaultActiveUUID = firstOfLayer.uuid
      }
    }

    PenSelectTool.skeletonFreeEditContext = {
      glyphComponent: selectedComponent.value,
      pens: contextPens.map((p) => ({
        penComponent: enrichedByUuid.get(p.uuid)!,
        penUUID: p.uuid,
      })),
      activePenUUID: defaultActiveUUID,
    }
    enterSkeletonFreeEdit(contextPens.map((p) => p.uuid), glyphValue.uuid)

    // 切换到参数工具（'params'），轮廓编辑在此工具下进行
    const toolStore = useToolStore()
    toolStore.setTool('params')
    await nextTick()
    const ctx = getEditCanvasContext()
    if (import.meta.env.DEV) {
      console.log('[SampledBind] enterFreeEdit ctx:', !!ctx)
    }
    if (ctx) ctx.onRender()
  } catch (err) {
    if (import.meta.env.DEV) {
      console.error('[SampledBind] enterFreeEdit ERROR:', err)
    }
  }
}

async function handleRebind() {
  if ((selectedComponent.value as any)?.lock) {
    message.warning(t('panels.paramsPanel.skeletonBinding.componentLocked'))
    return
  }
  if (!selectedComponent.value || selectedComponent.value.type !== 'glyph') return
  let glyphValue = selectedComponent.value.value as ICustomGlyph
  const innerPens = findInnerPenComponents(glyphValue)
  if (innerPens.length === 0) return

  const instanceKey = selectedComponent.value.uuid

  try {
    // 关键：编辑操作写入的是骨架自由编辑上下文中的各支 penComponent，
    // 必须先同步所有钢笔编辑后的贝塞尔曲线控制点回 glyphValue，否则采样的是编辑前的旧曲线
    const skCtx = PenSelectTool.skeletonFreeEditContext
    const editedByUuid = new Map<string, any>()
    if (skCtx?.pens?.length) {
      for (const entry of skCtx.pens) {
        const pts = entry.penComponent?.points
        if (!Array.isArray(pts)) continue
        // 清理编辑会话属性（type/uuid/origin/isShow），仅保留 x/y 坐标
        const cleanPoints = pts.map((p: any) => ({ x: p.x, y: p.y }))
        const editedPenValue = { ...entry.penComponent, points: cleanPoints }
        editedByUuid.set(entry.penUUID, editedPenValue)
        // 关键：同步更新钢笔组件的包围盒（x/y/w/h）。
        // 渲染时 transformPoints 会把钢笔点映射到组件包围盒坐标系，
        // 若包围盒还是编辑前的旧值，编辑后的点会被压缩回旧包围盒 → 视觉上压扁
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
        for (const p of cleanPoints) {
          if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x
          if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y
        }
        const penBound = {
          x: minX, y: minY,
          w: (maxX - minX) || 0, h: (maxY - minY) || 0,
        }
        const syncedComponents = glyphValue.components.map((c: any) =>
          c.uuid === entry.penUUID
            ? {
                ...c,
                x: penBound.x,
                y: penBound.y,
                w: penBound.w,
                h: penBound.h,
                value: editedPenValue,
              }
            : c,
        )
        glyphValue = { ...glyphValue, components: syncedComponents }
      }
    }

    if (import.meta.env.DEV) {
      const boundsOf = (pts: any[]) => {
        let minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity
        for (const p of pts) {
          if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x
          if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y
        }
        return 'x[' + minX.toFixed(1) + ',' + maxX.toFixed(1) + '] y[' + minY.toFixed(1) + ',' + maxY.toFixed(1) + ']'
      }
      console.log('[SampledBind] rebind editedPens=' + editedByUuid.size)
      for (const [uuid, v] of editedByUuid) {
        console.log('[SampledBind] rebind pen=' + uuid + ' n=' + (v?.points?.length || 0) +
          ' ' + boundsOf(v?.points || []))
      }
    }

    // 在临时克隆上调用 instanceBasicGlyph，仅为了获取 getSkeleton 函数，
    // 避免在真实实例上触发 updateSkeletonTransformation（会用旧 bindData 覆盖编辑后的点）
    const clonedForSkeleton = JSON.parse(JSON.stringify(glyphValue))
    const tempGlyph = new CustomGlyph(clonedForSkeleton)
    const strokeType = glyphValue.skeleton?.type
    if (strokeType) {
      const { strokeFnMap } = await import('@/templates/strokeFnMap')
      const fn = (strokeFnMap as any)[strokeType]
      if (fn?.instanceBasicGlyph) {
        fn.instanceBasicGlyph(clonedForSkeleton, tempGlyph)
      }
    }

    // 获取真实实例并同步 _glyph 为编辑后的数据
    const glyphInstance = instanceManager.acquireTemporaryInstance(
      instanceKey,
      () => new CustomGlyph(glyphValue),
      'glyph',
    ) as CustomGlyph
    glyphInstance._glyph = glyphValue

    // 从临时实例复制 getSkeleton（避免在真实实例上调用 instanceBasicGlyph）
    if ((tempGlyph as any).getSkeleton) {
      ;(glyphInstance as any).getSkeleton = (tempGlyph as any).getSkeleton
    }

    // 执行重新绑定：glyphSkeletonBind 内部会
    // 1. 对编辑后的所有贝塞尔曲线段重新采样 1000 个点（buildSampledBindData）
    // 2. 对这 1000 个采样点计算骨骼绑定（ensurePointsBonesMap）
    glyphSkeletonBind(glyphInstance as any)

    const newBindData = (glyphInstance as any)._glyph?.skeleton?.skeletonBindData
    if (!newBindData) {
      message.warning(t('panels.paramsPanel.skeletonBinding.rebindFailed'))
      return
    }

    // 更新 glyph value：新的 skeletonBindData + 关闭 editMode
    const updatedSkeleton = { ...glyphValue.skeleton, skeletonBindData: newBindData }
    const editedUuidSet = new Set(editedByUuid.keys())
    const updatedComponents = glyphValue.components.map((c: any) =>
      editedUuidSet.has(c.uuid)
        ? { ...c, value: { ...(editedByUuid.get(c.uuid) ?? c.value), editMode: false } }
        : c,
    )
    const updatedGlyphValue = { ...glyphValue, skeleton: updatedSkeleton, components: updatedComponents }
    modifyComponent({ value: updatedGlyphValue })

    // 清理工具并切回选择工具
    PenSelectTool.skeletonFreeEditContext = null
    exitSkeletonFreeEdit()
    const toolStore = useToolStore()
    toolStore.setTool('select')

    // 刷新画布并完整初始化实例（此时 bindData 已是新的，updateSkeletonTransformation 为恒等变换）
    await nextTick()
    executeGlyphScript(updatedGlyphValue, instanceKey, { ignoreTempDataGuard: true })

    if (import.meta.env.DEV) {
      const storePen = (selectedComponent.value?.value as any)?.components?.find((c: any) => c.type === 'pen')
      const pts = storePen?.value?.points || []
      let minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity
      for (const p of pts) {
        if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x
        if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y
      }
      console.log('[SampledBind] rebind step4 storePenAfterAll n=' + pts.length +
        ' x[' + minX.toFixed(1) + ',' + maxX.toFixed(1) + '] y[' + minY.toFixed(1) + ',' + maxY.toFixed(1) + ']')
    }

    // 重新绑定完成，释放采样绑定运行时缓存（下次拖拽/权重绘制时惰性重建）
    // 注意：modifyComponent 会 R.clone 深拷贝绑定数据，store 中的拷贝也要释放
    releaseStoredBindRuntimeData(updatedGlyphValue.skeleton?.skeletonBindData)
    releaseStoredBindRuntimeData((selectedComponent.value?.value as any)?.skeleton?.skeletonBindData)

    message.success(t('panels.paramsPanel.skeletonBinding.rebindSuccess'))
  } catch (error) {
    console.error('[GlyphEditPanel] Rebind failed:', error)
    message.warning(t('panels.paramsPanel.skeletonBinding.rebindFailed'))
  }
}

const clearGlyphInstanceFillColor = () => handleGlyphInstanceFillColor(null)
const editorStore = useEditorStore()
const characterStore = useCharacterStore()
const glyphStore = useGlyphStore()
const projectStore = useProjectStore()
const characterGridEditStore = useCharacterGridEditStore()
const editorConstantsSession = useEditorConstantsSessionStore()
const { draftVersion } = storeToRefs(editorConstantsSession)

// ============ 诊断：追踪面板清空问题 ============
if (import.meta.env.DEV) {
  watch(selectedComponent, (comp) => {
    if (comp) {
      console.log('[SampledBind] Panel selectedComponent CHANGED: type=' + comp.type +
        ' uuid=' + comp.uuid +
        ' hasValue=' + !!comp.value +
        ' hasParameters=' + !!(comp.value as any)?.parameters?.length +
        ' skeletonType=' + ((comp.value as any)?.skeleton?.type || 'none'))
    } else {
      console.log('[SampledBind] Panel selectedComponent CHANGED: null')
    }
  })

  onErrorCaptured((err, instance, info) => {
    const instAny = instance as any
    console.error('[SampledBind] Panel RENDER ERROR:', err, 'info=' + info,
      'component=' + (instAny?.$options?.name || instAny?.type?.name || instAny?.type?.__name || 'unknown'))
    return false
  })
}

/** 与 VirtualCharacterList / VirtualGlyphList 约定：detail.done 在刷新完成后调用（可能多个 listener 共享同一 done） */
function dispatchForceListRefresh(eventName: string): Promise<void> {
  return Promise.race([
    new Promise<void>((resolve) => {
      let settled = false
      const done = () => {
        if (settled) return
        settled = true
        resolve()
      }
      window.dispatchEvent(new CustomEvent(eventName, { detail: { done } }))
    }),
    new Promise<void>((resolve) => setTimeout(resolve, eventName === 'force-character-list-refresh' ? 800 : 80)),
  ])
}

const getConstantMeta = (uuid: string): IConstant | null => {
  if (editorConstantsSession.active) {
    return editorConstantsSession.getConstantMeta(uuid)
  }
  return projectStore.selectedFile?.constants?.find((c) => c.uuid === uuid) || null
}

const selectableConstantsForDialog = computed((): IConstant[] => {
  const file = projectStore.selectedFile
  const param = dialogTargetParam.value
  if (!param) return []
  const pool = editorConstantsSession.active
    ? editorConstantsSession.workingConstants
    : file?.constants ?? []
  if (!pool.length) return []
  const desiredType =
    param.type === ParameterType.Constant
      ? (getConstantMeta(String(param.value))?.type ?? ParameterType.Number)
      : param.type
  return pool.filter((c) => (c.type ?? ParameterType.Number) === desiredType)
})

watch(
  () => [editStatus.value, projectStore.selectedFileUUID] as const,
  ([status]) => {
    if (status === EditStatus.Edit || status === EditStatus.Glyph) {
      editorConstantsSession.startSession(projectStore.selectedFile)
    } else {
      editorConstantsSession.endSession()
    }
  },
  { immediate: true },
)

watch(showSelectModal, (open) => {
  if (open && selectableConstantsForDialog.value.length) {
    selectConstantUuid.value = selectableConstantsForDialog.value[0].uuid
  }
})

function getCurrentSelectionTree(): string[] {
  if (editStatus.value === EditStatus.Edit) {
    return [...characterStore.selectedComponentsTree]
  }
  if (editStatus.value === EditStatus.Glyph) {
    return [...glyphStore.selectedComponentsTree]
  }
  return []
}

function selectComponentByMode(uuid: string, tree: string[]) {
  if (editStatus.value === EditStatus.Edit) {
    characterStore.selectComponent(uuid, tree)
  } else if (editStatus.value === EditStatus.Glyph) {
    glyphStore.selectComponent(uuid, tree)
  }
}

/** 已调用 cancelEditGlobalForUuid 之后：重算脚本并刷新主画布 / 列表缓存 */
function runCanvasRefreshAfterCancelGlobalDraft(constantUuid: string) {
  const status = editStatus.value
  const ch = characterStore.editingCharacter
  const eg = glyphStore.editingGlyph
  void nextTick().then(async () => {
    if (status === EditStatus.Edit && ch) {
      const hits = dedupeConstantUsageHitsByComponent(
        collectCharacterComponentHits(ch, constantUuid),
      )
      for (const h of hits) {
        if (h.glyph.script || h.glyph.script_reference || h.glyph.skeleton) {
          executeGlyphScript(h.glyph, h.componentUuid)
          if (!instanceManager.isEditing(h.componentUuid)) {
            instanceManager.releaseTemporaryInstance(h.componentUuid)
          }
        }
      }
    } else if (status === EditStatus.Glyph && eg) {
      const hits = dedupeConstantUsageHitsByComponent(
        collectStandaloneGlyphEditingHits(eg, constantUuid),
      )
      for (const h of hits) {
        if (h.glyph.script || h.glyph.script_reference || h.glyph.skeleton) {
          executeGlyphScript(h.glyph, h.componentUuid)
          if (!instanceManager.isEditing(h.componentUuid)) {
            instanceManager.releaseTemporaryInstance(h.componentUuid)
          }
        }
      }
    }
    characterStore.characterListVersion++
    glyphStore.glyphListVersion++
    if (status === EditStatus.Glyph) {
      glyphStore.programmingPreviewTick++
    }
    if (status === EditStatus.Edit) {
      characterGridEditStore.bumpMainCanvasRerender()
      await dispatchForceListRefresh('force-character-list-refresh')
    } else if (status === EditStatus.Glyph) {
      await dispatchForceListRefresh('force-glyph-list-refresh')
    }
  })
}

/** 当前编辑字符/字形内所有引用该常量的字形组件执行脚本；仅刷新主画布/编程预览，不更新列表缩略图 */
function runGlyphScriptsOnAllConstantUsagesInEditingScope(constantUuid: string): boolean {
  const status = editStatus.value
  if (status === EditStatus.Edit && characterStore.editingCharacter) {
    const hits = dedupeConstantUsageHitsByComponent(
      collectCharacterComponentHits(characterStore.editingCharacter, constantUuid),
    )
    for (const h of hits) {
      if (h.glyph.script || h.glyph.script_reference || h.glyph.skeleton) {
        executeGlyphScript(h.glyph, h.componentUuid)
        if (!instanceManager.isEditing(h.componentUuid)) {
          instanceManager.releaseTemporaryInstance(h.componentUuid)
        }
      }
    }
    characterGridEditStore.bumpMainCanvasRerender()
    return true
  }
  if (status === EditStatus.Glyph && glyphStore.editingGlyph) {
    const hits = dedupeConstantUsageHitsByComponent(
      collectStandaloneGlyphEditingHits(glyphStore.editingGlyph, constantUuid),
    )
    for (const h of hits) {
      if (h.glyph.script || h.glyph.script_reference || h.glyph.skeleton) {
        executeGlyphScript(h.glyph, h.componentUuid)
        if (!instanceManager.isEditing(h.componentUuid)) {
          instanceManager.releaseTemporaryInstance(h.componentUuid)
        }
      }
    }
    glyphStore.programmingPreviewTick++
    return true
  }
  return false
}

function isOtherGlobalEditLocking(parameter: IParameter) {
  void draftVersion.value
  if (parameter.type !== ParameterType.Constant) return false
  const self = String(parameter.value)
  const active = editorConstantsSession.getActiveEditingGlobalUuid()
  return !!active && active !== self
}

const selectionSnapshot = ref<{ uuid: string; tree: string[] }>({ uuid: '', tree: [] })
const selectionRevertGuard = ref(false)

watch(
  selectedComponentUUID,
  (newUuid, oldUuid) => {
    if (selectionRevertGuard.value) {
      selectionRevertGuard.value = false
      selectionSnapshot.value = {
        uuid: newUuid ?? '',
        tree: getCurrentSelectionTree(),
      }
      return
    }

    // 骨架自由编辑模式下的组件切换警告
    if (skeletonFreeEdit.value && oldUuid && newUuid && newUuid !== oldUuid) {
      const intended = {
        uuid: newUuid ?? '',
        tree: getCurrentSelectionTree(),
      }
      const snap = selectionSnapshot.value

      selectionRevertGuard.value = true
      selectComponentByMode(snap.uuid, snap.tree)

      dialog.warning({
        title: t('panels.paramsPanel.skeletonBinding.switchComponentTitle'),
        content: t('panels.paramsPanel.skeletonBinding.switchComponentWarning'),
        positiveText: t('panels.paramsPanel.skeletonBinding.switchComponentIgnore'),
        negativeText: t('panels.paramsPanel.skeletonBinding.switchComponentStay'),
        onPositiveClick: () => {
          exitSkeletonFreeEdit()
          PenSelectTool.skeletonFreeEditContext = null
          selectionRevertGuard.value = true
          selectComponentByMode(intended.uuid, intended.tree)
        },
      })
      return
    }

    const inPanel = editStatus.value === EditStatus.Edit || editStatus.value === EditStatus.Glyph
    if (!inPanel || !editorConstantsSession.active) {
      selectionSnapshot.value = {
        uuid: newUuid ?? '',
        tree: getCurrentSelectionTree(),
      }
      return
    }

    const activeGlobal = editorConstantsSession.getActiveEditingGlobalUuid()
    if (!activeGlobal) {
      selectionSnapshot.value = {
        uuid: newUuid ?? '',
        tree: getCurrentSelectionTree(),
      }
      return
    }

    if (oldUuid === undefined || newUuid === oldUuid) {
      selectionSnapshot.value = {
        uuid: newUuid ?? '',
        tree: getCurrentSelectionTree(),
      }
      return
    }

    const intended = {
      uuid: newUuid ?? '',
      tree: getCurrentSelectionTree(),
    }
    const snap = selectionSnapshot.value

    selectionRevertGuard.value = true
    selectComponentByMode(snap.uuid, snap.tree)

    dialog.warning({
      title: t('panels.paramsPanel.params.unsavedGlobalEditSwitchSelectionTitle'),
      content: t('panels.paramsPanel.params.unsavedGlobalEditSwitchSelection'),
      positiveText: t('panels.paramsPanel.params.switchSelectionIgnore'),
      negativeText: t('panels.paramsPanel.params.switchSelectionStay'),
      onPositiveClick: () => {
        editorConstantsSession.cancelEditGlobalForUuid(activeGlobal, projectStore.selectedFile)
        runCanvasRefreshAfterCancelGlobalDraft(activeGlobal)
        selectionRevertGuard.value = true
        selectComponentByMode(intended.uuid, intended.tree)
      },
    })
  },
)

onMounted(() => {
  selectionSnapshot.value = {
    uuid: selectedComponentUUID.value || '',
    tree: getCurrentSelectionTree(),
  }
})

function applyToCurrentEmbeddedGlyph(mutate: (gv: ICustomGlyph) => void) {
  const comp = selectedComponent.value
  if (!comp || comp.type !== 'glyph') return
  const gv0 = comp.value as ICustomGlyph
  const gv: ICustomGlyph = {
    ...gv0,
    parameters: (gv0.parameters || []).map((p) => ({ ...p })),
    system_script: gv0.system_script ? { ...gv0.system_script } : undefined,
  }
  mutate(gv)
  modifyComponent({ value: gv })
  void nextTick().then(() => executeGlyphScript(gv, comp.uuid))
}

function buildNewConstantFromParam(param: IParameter, name: string, uuid: string): IConstant | null {
  const trimmed = name.trim()
  if (!trimmed) return null
  if (param.type === ParameterType.Number) {
    const precision = precisionFromParamMax(param.max)
    return {
      uuid,
      name: trimmed,
      type: ParameterType.Number,
      value: roundToPrecision(Number(param.value), precision),
      min: param.min,
      max: param.max,
    }
  }
  if (param.type === ParameterType.Enum) {
    return {
      uuid,
      name: trimmed,
      type: ParameterType.Enum,
      value: Number(param.value),
      options: param.options ? param.options.map((o) => ({ ...o })) : [],
    }
  }
  if (param.type === ParameterType.Constant) {
    const meta = getConstantMeta(String(param.value))
    if (!meta) return null
    return {
      uuid,
      name: trimmed,
      type: meta.type ?? ParameterType.Number,
      value: meta.value,
      min: meta.min,
      max: meta.max,
      options: meta.options ? meta.options.map((o) => ({ ...o })) : undefined,
      ratio: meta.ratio,
      ratioed: meta.ratioed,
    }
  }
  return null
}

function openSetAsDialog(parameter: IParameter) {
  dialogTargetParam.value = parameter
  setAsConstantName.value = parameter.name
  showSetAsModal.value = true
}

function openSelectDialog(parameter: IParameter) {
  dialogTargetParam.value = parameter
  showSelectModal.value = true
}

function confirmSetAsGlobal() {
  const param = dialogTargetParam.value
  const file = projectStore.selectedFile
  if (!param || !file) return
  if (!setAsConstantName.value.trim()) {
    message.warning(t('panels.paramsPanel.params.emptyConstantName'))
    return
  }
  const newUuid = genUUID()
  const constant = buildNewConstantFromParam(param, setAsConstantName.value, newUuid)
  if (!constant) {
    message.warning(t('panels.paramsPanel.params.cannotCreateGlobalFromParam'))
    return
  }
  if (!file.constants) file.constants = []
  file.constants.push(constant)
  applyToCurrentEmbeddedGlyph((gv) => {
    const idx = gv.parameters.findIndex((p) => p.uuid === param.uuid)
    if (idx < 0) return
    gv.parameters[idx] = {
      ...gv.parameters[idx],
      type: ParameterType.Constant,
      value: newUuid,
    }
    if (gv.system_script && param.name in gv.system_script) {
      delete gv.system_script[param.name]
    }
  })
  projectStore.markFileUnsaved(file.uuid)
  editorConstantsSession.onNewConstantAppended(constant)
  showSetAsModal.value = false
  dialogTargetParam.value = null
}

function confirmSelectGlobal() {
  const param = dialogTargetParam.value
  const file = projectStore.selectedFile
  const uuidPick = selectConstantUuid.value
  if (!param || !file || !uuidPick) {
    if (!selectableConstantsForDialog.value.length) {
      message.warning(t('panels.paramsPanel.params.noMatchingGlobalParam'))
    }
    return
  }
  applyToCurrentEmbeddedGlyph((gv) => {
    const idx = gv.parameters.findIndex((p) => p.uuid === param.uuid)
    if (idx < 0) return
    gv.parameters[idx] = {
      ...gv.parameters[idx],
      type: ParameterType.Constant,
      value: uuidPick,
    }
    if (gv.system_script && param.name in gv.system_script) {
      delete gv.system_script[param.name]
    }
  })
  projectStore.markFileUnsaved(file.uuid)
  showSelectModal.value = false
  dialogTargetParam.value = null
}

function handleCancelGlobalParam(parameter: IParameter) {
  if (parameter.type !== ParameterType.Constant) return
  const meta = getConstantMeta(String(parameter.value))
  if (!meta) return
  const file = projectStore.selectedFile
  applyToCurrentEmbeddedGlyph((gv) => {
    const idx = gv.parameters.findIndex((p) => p.uuid === parameter.uuid)
    if (idx < 0) return
    const p = gv.parameters[idx]
    gv.parameters[idx] = {
      ...p,
      type: meta.type ?? ParameterType.Number,
      value: meta.value,
      min: meta.min,
      max: meta.max,
      options: meta.options ? meta.options.map((o) => ({ ...o })) : undefined,
      ratio: meta.ratio,
      ratioed: meta.ratioed,
    }
    if (gv.system_script && parameter.name in gv.system_script) {
      delete gv.system_script[parameter.name]
    }
  })
  if (file) projectStore.markFileUnsaved(file.uuid)
}

async function handleUpdateGlobalParam(parameter: IParameter) {
  if (parameter.type !== ParameterType.Constant) return
  const file = projectStore.selectedFile
  if (!file) return
  const constantUuid = String(parameter.value)
  editorConstantsSession.mergeConstantToFile(constantUuid, file)
  projectStore.markFileUnsaved(file.uuid)

  const charList = file.characterList ?? []
  const scanTotal = Math.max(1, charList.length + 1)

  projectStore.loading = true
  projectStore.loadingTotal = scanTotal
  projectStore.loadingProgress = 0
  projectStore.loadingMessage =
    charList.length === 0
      ? t('panels.paramsPanel.params.globalParamUpdateScanGlyphs')
      : t('panels.paramsPanel.params.globalParamUpdateScanCharacters', {
          current: 0,
          total: charList.length,
        })

  let hits: Awaited<ReturnType<typeof collectProjectConstantUsageHitsAsync>> = []
  try {
    hits = await collectProjectConstantUsageHitsAsync({
      file,
      constantUuid,
      editingCharacter: characterStore.editingCharacter,
      loadCharacter: (f, u) => characterDataManager.loadCharacter(f, u),
      onScanProgress: (done, total) => {
        projectStore.loadingProgress = done
        projectStore.loadingTotal = total
        if (charList.length === 0) {
          projectStore.loadingMessage = t('panels.paramsPanel.params.globalParamUpdateScanGlyphs')
        } else if (done <= charList.length) {
          projectStore.loadingMessage = t('panels.paramsPanel.params.globalParamUpdateScanCharacters', {
            current: done,
            total: charList.length,
          })
        } else {
          projectStore.loadingMessage = t('panels.paramsPanel.params.globalParamUpdateScanGlyphs')
        }
      },
    })
  } catch (e) {
    console.error('[handleUpdateGlobalParam] scan failed', e)
    message.error(String((e as Error)?.message || e))
  }

  const execTotal = Math.max(1, hits.length)
  projectStore.loadingTotal = execTotal
  projectStore.loadingProgress = 0
  projectStore.loadingMessage = t('panels.paramsPanel.params.globalParamUpdateProgress')

  try {
    if (hits.length === 0) {
      projectStore.loadingProgress = 1
    }
    let lastYieldTime = performance.now()
    for (let i = 0; i < hits.length; i++) {
      const h = hits[i]
      // 无脚本且无骨架的字形：executeGlyphScript 只会 clear() _components 而不填充，
      // 跳过以避免清空实例组件并触发渲染器死循环
      if (h.glyph.script || h.glyph.script_reference || h.glyph.skeleton) {
        executeGlyphScript(h.glyph, h.componentUuid)
        // 释放本次为更新创建的临时实例，避免 temporaryInstances 无限增长
        if (!instanceManager.isEditing(h.componentUuid)) {
          instanceManager.releaseTemporaryInstance(h.componentUuid)
        }
      }
      projectStore.loadingProgress = i + 1
      projectStore.loadingMessage =
        t('panels.paramsPanel.params.globalParamUpdateProgress') +
        ' ' +
        t('panels.paramsPanel.params.globalParamUpdateProgressDetail', {
          current: i + 1,
          total: hits.length,
        })
      // 时间驱动的让步：每 ~16ms 让出主线程，让浏览器有机会重绘进度条
      const now = performance.now()
      if (now - lastYieldTime >= 16) {
        await new Promise<void>(resolve => setTimeout(resolve, 0))
        lastYieldTime = performance.now()
      }
    }
  } finally {
    projectStore.loading = false
    projectStore.loadingProgress = 0
    projectStore.loadingTotal = 0
    projectStore.loadingMessage = ''
  }

  characterStore.characterListVersion++
  glyphStore.glyphListVersion++
  if (editStatus.value === EditStatus.Glyph) {
    glyphStore.programmingPreviewTick++
  }
  if (editStatus.value === EditStatus.Edit) {
    characterGridEditStore.bumpMainCanvasRerender()
    await dispatchForceListRefresh('force-character-list-refresh')
  } else if (editStatus.value === EditStatus.Glyph) {
    await dispatchForceListRefresh('force-glyph-list-refresh')
  }
  editorConstantsSession.clearEditingModeForUuid(constantUuid)
  editorConstantsSession.syncWorkingFromFile(projectStore.selectedFile)
  await nextTick()
}

function handleGlobalParamPrimaryAction(parameter: IParameter) {
  if (parameter.type !== ParameterType.Constant) return
  const uuid = String(parameter.value)
  if (!editorConstantsSession.isEditingGlobal(uuid)) {
    editorConstantsSession.beginEditGlobal(uuid)
    return
  }
  void handleUpdateGlobalParam(parameter)
}

function handleCancelEditGlobalDraft(parameter: IParameter) {
  if (parameter.type !== ParameterType.Constant) return
  const constantUuid = String(parameter.value)
  editorConstantsSession.cancelEditGlobalForUuid(constantUuid, projectStore.selectedFile)
  runCanvasRefreshAfterCancelGlobalDraft(constantUuid)
}

function isConstantControlsLocked(parameter: IParameter) {
  if (parameter.type !== ParameterType.Constant) return true
  return !editorConstantsSession.isEditingGlobal(String(parameter.value))
}

// 获取字形组件的参数数组
const glyphParameters = computed(() => {
  if (!selectedComponent.value || selectedComponent.value.type !== 'glyph') {
    return []
  }

  const glyphValue = selectedComponent.value.value as ICustomGlyph
  if (!glyphValue) return []

  // glyphSkeleton：显示参考字形的参数
  if ((glyphValue as any).skeleton?.type === 'glyphSkeleton') {
    const refData = (glyphValue as any).skeleton.referenceGlyphData
    if (refData?.parameters && Array.isArray(refData.parameters)) {
      return refData.parameters as IParameter[]
    }
    return []
  }

  if (!Array.isArray(glyphValue.parameters)) {
    return []
  }

  return glyphValue.parameters as IParameter[]
})

// modifyComponent 会深拷贝 value 并替换参数对象，锁定期间同步刷新 Map 中的参数引用，
// 保证取消约束 / 切换组件时能把锁定前数值写回 store 中的最新数据
watch(glyphParameters, (params) => {
  const currentUuid = selectedComponent.value?.uuid
  if (!currentUuid) return
  for (const entry of restrictOriginalValues.values()) {
    if (entry.compUuid !== currentUuid) continue
    const fresh = params.find((p) => p.name === entry.paramName)
    if (fresh) entry.param = fresh
  }
})

// 获取字形组件的可变参数
const glyphVariables = computed(() => {
  if (!selectedComponent.value || selectedComponent.value.type !== 'glyph') {
    return []
  }
  const glyphValue = selectedComponent.value.value as ICustomGlyph
  if (!glyphValue || !Array.isArray(glyphValue.variables)) {
    return []
  }
  return glyphValue.variables
})

// 处理可变参数值变化
function handleVariableChange(variable: { uuid: string; name: string; value: number }) {
  if (!selectedComponent.value || selectedComponent.value.type !== 'glyph') return

  // 锁定保护: 锁定的字形组件不可调整可变参数
  if ((selectedComponent.value as any)?.lock) {
    warnLockedThrottled()
    return
  }

  const glyphComponents = selectedComponents.value.filter(c => c.type === 'glyph')

  for (const comp of glyphComponents) {
    // 锁定保护: 多选场景下跳过锁定组件
    if ((comp as any)?.lock) continue
    const glyphValue = comp.value as ICustomGlyph
    if (!glyphValue?.variables) continue

    // 按名称匹配变量
    const v = glyphValue.variables.find(v => v.name === variable.name)
    if (!v) continue

    let clamped = variable.value
    if (v.min !== undefined && clamped < v.min) clamped = v.min
    if (v.max !== undefined && clamped > v.max) clamped = v.max
    v.value = clamped

    const updatedGlyphValue = { ...glyphValue, variables: [...glyphValue.variables] }

    if (editStatus.value === EditStatus.Edit) {
      characterStore.modifyComponent(comp.uuid, { value: updatedGlyphValue })
    } else {
      glyphStore.modifyComponent(comp.uuid, { value: updatedGlyphValue })
    }
  }

  // 触发 canvas 重绘
  getEditCanvasContext()?.onRender()
}

// 获取常量值（用于 Constant 类型参数）
const getConstantValue = (param: IParameter): number | string => {
  void draftVersion.value
  if (param.type !== ParameterType.Constant) {
    return param.value
  }

  const uuidValue = String(param.value)
  if (editorConstantsSession.active) {
    const v = editorConstantsSession.draftConstantsMap.getByUUID(uuidValue)
    if (v !== undefined) return v
  }

  const constantsMap = projectStore.constantsMap
  if (constantsMap && typeof constantsMap.getByUUID === 'function') {
    const resolvedValue = constantsMap.getByUUID(uuidValue)
    if (resolvedValue !== undefined) {
      return resolvedValue
    }
  }

  return param.value
}

/** n-input-number / n-slider 展示用：与 precision 规则一致，兼容旧工程里的浮点噪声 */
function displayGlyphNumberParamValue(parameter: IParameter): number {
  return roundToPrecision(
    Number(parameter.value),
    precisionFromParamMax(getRestrictedMinMax(parameter.name)?.max ?? parameter.max),
  )
}

function displayConstantNumberParamValue(parameter: IParameter): number {
  const meta = getConstantMeta(String(parameter.value))
  const max = meta?.max ?? parameter.max
  return roundToPrecision(Number(getConstantValue(parameter)), precisionFromParamMax(max))
}

// glyphSkeleton 组件的参数修改：更新参考字形参数 → 执行脚本 → 重新绑定
function handleGlyphSkeletonComponentParamChange(
  comp: any,
  parameter: IParameter,
  value: number | string,
): void {
  // 锁定保护: 锁定的字形组件不可调整参考字形参数
  if (comp?.lock) {
    message.warning(t('panels.paramsPanel.skeletonBinding.componentLocked'))
    return
  }
  const glyphValue = comp.value as any
  const skeleton = glyphValue?.skeleton
  if (!skeleton?.referenceGlyphData) return

  const refData = skeleton.referenceGlyphData
  const targetParam = (refData.parameters as IParameter[])?.find(
    (p: IParameter) => p.name === parameter.name,
  )
  if (!targetParam) return

  let processed: number | string = value
  if (typeof value === 'number') {
    if (targetParam.min !== undefined && value < targetParam.min) processed = targetParam.min
    if (targetParam.max !== undefined && value > targetParam.max) processed = targetParam.max
  }
  targetParam.value = processed

  // 同步参数到 glyphValue.parameters（脚本执行时 getParam 从此读取）
  if (!Array.isArray(glyphValue.parameters)) glyphValue.parameters = []
  const gParam = (glyphValue.parameters as any[]).find((p: any) => p.name === targetParam.name)
  if (gParam) { gParam.value = processed }
  else { (glyphValue.parameters as any[]).push({ ...targetParam }) }

  // 使用存储的适配脚本（函数名已匹配当前字形 UUID）
  const savedScript = glyphValue.script
  if (refData.adaptedScript) {
    glyphValue.script = refData.adaptedScript
    glyphValue.script_reference = undefined
  }

  try {
    executeGlyphScript(glyphValue as ICustomGlyph, comp.uuid, { ignoreTempDataGuard: true })
  } finally {
    glyphValue.script = savedScript
  }

  // 应用 ox/oy 偏移
  const inst = instanceManager.getInstance(
    comp.uuid,
    () => new CustomGlyph(glyphValue as any),
    'glyph',
  ) as any
  if (inst) {
    inst._components = []
    if (skeleton.glyphSkeletonBindData) {
      glyphSkeletonRebind(inst)
    }
  }

  // 写回 store
  const updatedValue = { ...glyphValue, skeleton: { ...skeleton, referenceGlyphData: { ...refData } } }
  if (editStatus.value === EditStatus.Edit) {
    characterStore.modifyComponent(comp.uuid, { value: updatedValue })
  } else {
    glyphStore.modifyComponent(comp.uuid, { value: updatedValue })
  }

  const ctx = getEditCanvasContext()
  ctx?.onRender()
}

function applyOxOyToInstance(inst: any) {
  const skel = inst?._glyph?.skeleton
  if (!skel || (!skel.ox && !skel.oy)) return
  const ox = skel.ox || 0; const oy = skel.oy || 0
  if (ox === 0 && oy === 0) return
  const joints = inst.getJoints?.() || []
  for (const j of joints) {
    if (j._x !== undefined) { j._x += ox; j._y += oy }
    else if (typeof j.x !== 'function' && j.x !== undefined) { j.x += ox; j.y += oy }
  }
}

// 处理参数值修改
// 锁定提示节流: 滑杆拖动会连续触发多次 handler, 短时间窗口内只提示一次;
// 窗口过期后 (如间隔几分钟) 再次尝试修改会重新提示。
const LOCKED_WARN_THROTTLE_MS = 3000
let lastLockedWarnAt = 0
function warnLockedThrottled() {
  const now = Date.now()
  if (now - lastLockedWarnAt < LOCKED_WARN_THROTTLE_MS) return
  lastLockedWarnAt = now
  message.warning(t('panels.paramsPanel.skeletonBinding.componentLocked'))
}

const handleChangeParameter = async (parameter: IParameter, value: number | string) => {
  if (!selectedComponent.value || selectedComponent.value.type !== 'glyph') {
    return
  }

  // 锁定保护: 锁定的字形组件不可通过参数改变样式 (字符/字形编辑界面共用此面板)
  if ((selectedComponent.value as any)?.lock) {
    warnLockedThrottled()
    return
  }

  // 参数约束开启时，命中规则的延伸参数处于锁定状态，忽略修改
  if (isRestrictLocked(parameter)) {
    return
  }

  // === glyphSkeleton：更新参考字形参数并重新绑定 ===
  const glyphValue = selectedComponent.value.value as ICustomGlyph
  if ((glyphValue as any)?.skeleton?.type === 'glyphSkeleton') {
    handleGlyphSkeletonComponentParamChange(selectedComponent.value, parameter, value)
    return
  }

  // 多选场景下所有 glyph 类型的选中组件
  const glyphComponents = selectedComponents.value.filter(c => c.type === 'glyph')

  // === Constant 类型：全局常量只更新一次，然后重建所有选中组件的 value 并执行脚本 ===
  if (parameter.type === ParameterType.Constant) {
    const constantUUID = String(parameter.value)
    let numericValue = typeof value === 'number' ? value : Number(value)
    const meta = getConstantMeta(constantUUID)
    const min = meta?.min ?? parameter.min
    const max = meta?.max ?? parameter.max
    if (min !== undefined && numericValue < min) numericValue = min
    if (max !== undefined && numericValue > max) numericValue = max
    const roundedValue = roundToPrecision(numericValue, precisionFromParamMax(max))

    if (editorConstantsSession.active) {
      if (!editorConstantsSession.isEditingGlobal(constantUUID)) return
      editorConstantsSession.updateWorkingConstant(constantUUID, roundedValue)
    } else {
      const constantsMap = projectStore.constantsMap
      if (constantsMap) {
        constantsMap.updateConstantValue(constantUUID, roundedValue)
        if (projectStore.selectedFile?.constants) {
          const constant = projectStore.selectedFile.constants.find((c) => c.uuid === constantUUID)
          if (constant) {
            constant.value = roundedValue
          }
        }
      }
    }

    // 重建每个选中 glyph 组件的 value（常量值由 constantsMap 在渲染时读取）
    for (const comp of glyphComponents) {
      // 锁定保护: 多选场景下跳过锁定组件
      if ((comp as any)?.lock) continue
      const gv = comp.value as ICustomGlyph
      if (!gv?.parameters) continue
      const updated = { ...gv, parameters: [...gv.parameters] }
      if (editStatus.value === EditStatus.Edit) {
        characterStore.modifyComponent(comp.uuid, { value: updated })
      } else {
        glyphStore.modifyComponent(comp.uuid, { value: updated })
      }
    }

    try {
      const ranAll = runGlyphScriptsOnAllConstantUsagesInEditingScope(constantUUID)
      if (!ranAll && selectedComponent.value) {
        // 用 store 合并后的最新值（modifyComponent 会深拷贝替换 value）
        const gv = selectedComponent.value.value as ICustomGlyph
        if (gv) executeGlyphScript(gv, selectedComponent.value.uuid)
      }
    } catch (error) {
      console.error('Error executing glyph script after constant change:', error)
    }

    // 常量修改后显式触发画布重绘
    const ctx = getEditCanvasContext()
    ctx?.onRender()
    return
  }

  // === Number / Enum 类型：按参数名称匹配，遍历所有选中 glyph 组件 ===
  // Enum: 目标选项 (显示组件 = 最后选中组件的选项), 用于校验其他组件的同名选项
  const sourceEnumOption =
    parameter.type === ParameterType.Enum
      ? (parameter.options || []).find((o: any) => o.value === value)
      : undefined

  let anyChanged = false
  for (const comp of glyphComponents) {
    // 锁定保护: 多选场景下跳过锁定组件
    if ((comp as any)?.lock) continue
    const glyphValue = comp.value as ICustomGlyph
    if (!glyphValue || !Array.isArray(glyphValue.parameters)) continue

    // 按名称匹配参数（不同组件的同一参数有不同 UUID）
    const param = glyphValue.parameters.find(p => p.name === parameter.name)
    if (!param) continue

    // Enum: 该组件须存在 value 与 name(label) 都与目标完全一致的选项才修改;
    // 没有该选项 (或同名不同义) 的组件跳过, 不做修改
    if (parameter.type === ParameterType.Enum) {
      const targetOpt = (param.options || []).find(
        (o: any) => o.value === value && o.label === sourceEnumOption?.label,
      )
      if (!targetOpt) continue
    }

    // 裁剪范围：默认模板工程使用 restrict 规则 min/max，其他工程使用参数自身 min/max
    let processedValue: number | string = value
    if (typeof value === 'number' && param.type === ParameterType.Number) {
      let clamped = value
      const restrictMinMax = getRestrictedMinMax(param.name)
      const effMin = restrictMinMax?.min ?? param.min
      const effMax = restrictMinMax?.max ?? param.max
      if (effMin !== undefined && clamped < effMin) clamped = effMin
      if (effMax !== undefined && clamped > effMax) clamped = effMax
      processedValue = roundToPrecision(clamped, precisionFromParamMax(effMax))
    }

    if (param.value === processedValue) continue

    param.value = processedValue
    anyChanged = true

    const updatedGlyphValue = {
      ...glyphValue,
      parameters: [...glyphValue.parameters],
    }

    // 通过 store 直接修改（绕过 composable 的 value-仅主组件限制）
    if (editStatus.value === EditStatus.Edit) {
      characterStore.modifyComponent(comp.uuid, { value: updatedGlyphValue })
    } else {
      glyphStore.modifyComponent(comp.uuid, { value: updatedGlyphValue })
    }

    // 关键：modifyComponent 内部会对 value 做 R.clone 深拷贝替换，
    // 必须用 store 合并后的最新值执行脚本，否则 LBS 写回的是已脱离 store 的旧组件对象
    const mergedValue = (comp.value as ICustomGlyph) || updatedGlyphValue

    try {
      executeGlyphScript(mergedValue, comp.uuid)
    } catch (error) {
      console.error('Error executing glyph script after parameter change:', error)
    }
  }

  // 显式重绘画布: 多选批量修改/相等值兜底场景下 watcher 可能不触发,
  // 否则必须切换选择 canvas 才刷新
  {
    const ctx = getEditCanvasContext()
    ctx?.onRender()
  }

  // 参数修改后显式触发画布重绘（store 深层变更不一定触发编辑器 watcher）
  const ctx = getEditCanvasContext()
  ctx?.onRender()
}

const handleChangeOX = (ox: number | null) => {
  if (ox === null || !selectedComponentUUID.value) return
  // 限制精度为1位小数（与 input-number 的 precision="1" 保持一致）
  modifyComponent({ ox: roundToPrecision(ox, 1) })
}

const handleChangeOY = (oy: number | null) => {
  if (oy === null || !selectedComponentUUID.value) return
  // 限制精度为1位小数（与 input-number 的 precision="1" 保持一致）
  modifyComponent({ oy: roundToPrecision(oy, 1) })
}

const handleChangeName = (name: string) => {
  if (!selectedComponentUUID.value) return
  modifyComponent({ name })
}

// ==================== 后处理规则 ====================

const postProcessEditMode = ref(false)
const editingPostProcessRules = ref<PostProcessRule[]>([])
const showAddRuleSelect = ref(false)

const availableRuleTypes = computed(() => [
  { label: t('panels.paramsPanel.postProcessRules.difference'), value: PostProcessRuleType.Difference },
  { label: t('panels.paramsPanel.postProcessRules.differenceRetainWhitespace'), value: PostProcessRuleType.DifferenceRetainWhitespace },
])

/** 当前编辑环境中可选的兄弟组件列表 */
const availableSiblingComponents = computed(() => {
  if (!selectedComponent.value) return []
  const currentUUID = selectedComponent.value.uuid
  let components: Array<{ uuid: string; name: string; type: string }> = []
  if (editStatus.value === EditStatus.Edit) {
    components = characterStore.editingCharacter?.components || []
  } else if (editStatus.value === EditStatus.Glyph) {
    components = glyphStore.editingGlyph?.components || []
  }
  return components
    .filter(c => c.uuid !== currentUUID)
    .map(c => ({ label: `${c.name} (${c.type})`, value: c.uuid }))
})

function enterPostProcessEditMode() {
  if (!selectedComponent.value || selectedComponent.value.type !== 'glyph') return
  const glyphValue = selectedComponent.value.value as ICustomGlyph
  editingPostProcessRules.value = JSON.parse(JSON.stringify(glyphValue.postProcessRules || []))
  postProcessEditMode.value = true
}

function cancelPostProcessEdit() {
  postProcessEditMode.value = false
  editingPostProcessRules.value = []
}

/** 应用后处理规则：规则已由 persistEditingRules 实时保存，此处只需重新执行脚本触发后处理渲染 */
async function applyPostProcessRules() {
  if (!selectedComponent.value || selectedComponent.value.type !== 'glyph') return
  const compUUID = selectedComponent.value.uuid
  // 规则数据已在每次编辑操作时由 persistEditingRules() 实时写入 store
  // 这里直接用 store 中的最新值执行脚本
  const glyphValue = selectedComponent.value.value as ICustomGlyph

  // 重新执行脚本，PostProcessEngine.executeAll 会自动应用后处理
  try {
    executeGlyphScript(glyphValue, compUUID, { ignoreTempDataGuard: true })
  } catch (e) {
    if (import.meta.env.DEV) { console.warn('[applyPostProcessRules] script execution failed:', e) }
  }

  postProcessEditMode.value = false
  editingPostProcessRules.value = []
  showAddRuleSelect.value = false

  // 触发画布重绘和列表刷新
  await nextTick()
  const ctx = getEditCanvasContext()
  ctx?.onRender()
  if (editStatus.value === EditStatus.Edit) {
    characterStore.characterListVersion++
  } else if (editStatus.value === EditStatus.Glyph) {
    glyphStore.glyphListVersion++
  }
}

/** 将编辑中的规则立即持久化到 component value（不重跑脚本） */
function persistEditingRules() {
  if (!selectedComponent.value || selectedComponent.value.type !== 'glyph') return
  const glyphValue = { ...selectedComponent.value.value } as ICustomGlyph
  glyphValue.postProcessRules = JSON.parse(JSON.stringify(editingPostProcessRules.value))
  modifyComponent({ value: glyphValue })
}

function handleAddPostProcessRule(ruleType: PostProcessRuleType) {
  if (ruleType === PostProcessRuleType.Difference) {
    editingPostProcessRules.value = [
      ...editingPostProcessRules.value,
      { type: PostProcessRuleType.Difference, targetComponentUUIDs: [] } as IDifferenceRule,
    ]
  } else if (ruleType === PostProcessRuleType.DifferenceRetainWhitespace) {
    editingPostProcessRules.value = [
      ...editingPostProcessRules.value,
      { type: PostProcessRuleType.DifferenceRetainWhitespace, targetComponentUUIDs: [], whitespaceMargin: 30 } as IDifferenceRetainWhitespaceRule,
    ]
  }
  showAddRuleSelect.value = false
  persistEditingRules()
}

function handleRemovePostProcessRule(ruleIndex: number) {
  editingPostProcessRules.value = editingPostProcessRules.value.filter((_, i) => i !== ruleIndex)
  persistEditingRules()
}

function handleAddTarget(ruleIndex: number, targetUUID: string) {
  const rules = [...editingPostProcessRules.value] as PostProcessRule[]
  const rule = { ...rules[ruleIndex] } as IDifferenceRule
  if (!rule.targetComponentUUIDs.includes(targetUUID)) {
    rule.targetComponentUUIDs = [...rule.targetComponentUUIDs, targetUUID]
  }
  rules[ruleIndex] = rule
  editingPostProcessRules.value = rules
  persistEditingRules()
}

function handleRemoveTarget(ruleIndex: number, targetIndex: number) {
  const rules = [...editingPostProcessRules.value] as PostProcessRule[]
  const rule = { ...rules[ruleIndex] } as IDifferenceRule
  rule.targetComponentUUIDs = rule.targetComponentUUIDs.filter((_, i) => i !== targetIndex)
  rules[ruleIndex] = rule
  editingPostProcessRules.value = rules
  persistEditingRules()
}

/** 根据 UUID 查找组件名称 */
function getComponentNameByUUID(uuid: string): string {
  let components: Array<{ uuid: string; name: string }> = []
  if (editStatus.value === EditStatus.Edit) {
    components = characterStore.editingCharacter?.components || []
  } else if (editStatus.value === EditStatus.Glyph) {
    components = glyphStore.editingGlyph?.components || []
  }
  return components.find(c => c.uuid === uuid)?.name || uuid
}

/** 获取规则类型的显示标签 */
function getRuleTypeLabel(type: PostProcessRuleType): string {
  if (type === PostProcessRuleType.DifferenceRetainWhitespace) {
    return t('panels.paramsPanel.postProcessRules.differenceRetainWhitespace')
  }
  return t('panels.paramsPanel.postProcessRules.difference')
}

/** 当前是否有已保存的后处理规则 */
const hasSavedPostProcessRules = computed(() => {
  if (!selectedComponent.value || selectedComponent.value.type !== 'glyph') return false
  const glyphValue = selectedComponent.value.value as ICustomGlyph
  return !!(glyphValue?.postProcessRules && glyphValue.postProcessRules.length > 0)
})

// 切换组件时退出编辑模式
watch(() => selectedComponent.value?.uuid, () => {
  postProcessEditMode.value = false
  editingPostProcessRules.value = []
  showAddRuleSelect.value = false
})

const handleFormatGlyphComponent = () => {
  if (!selectedComponent.value || selectedComponent.value.type !== 'glyph') {
    dialog.warning({
      title: t('panels.paramsPanel.formatComponent.title'),
      content:
        '请先选择一个字形组件。格式化会把脚本字形组件转换为普通轮廓组件，此操作不可撤销，继续前请确认已保存工程。',
      positiveText: '确定',
    })
    return
  }

  const glyphComponent = selectedComponent.value as any
  const { components, orderedItems } = expandGlyphComponent(glyphComponent)

  if (!components.length) {
    dialog.warning({
      title: t('panels.paramsPanel.formatComponent.title'),
      content:
        '该字形组件没有可转换的轮廓组件。格式化只对由脚本生成的笔画/几何组件生效。',
      positiveText: '确定',
    })
    return
  }

  dialog.warning({
    title: t('panels.paramsPanel.formatComponent.title'),
    content:
      '格式化会把当前选中的脚本字形组件转换为一组普通轮廓组件，并删除原脚本及参数，无法自动还原。是否继续？',
    positiveText: '确定',
    negativeText: '取消',
    onPositiveClick: async () => {
      // 动效引用确认拦截：替换的组件被动效引用时提示，确认后清除引用
      const targetChar =
        editStatus.value === EditStatus.Edit
          ? characterStore.editingCharacter
          : editStatus.value === EditStatus.Glyph
            ? glyphStore.editingGlyph
            : null
      const ok = await confirmComponentRemovalImpact({
        dialog,
        t,
        char: targetChar as ICharacterFileLite | null,
        uuids: [glyphComponent.uuid],
        action: '替换',
      })
      if (!ok) return

      // 如果在轮廓编辑中，先清理自由编辑状态
      if (skeletonFreeEdit.value) {
        PenSelectTool.skeletonFreeEditContext = null
        exitSkeletonFreeEdit()
        const toolStore = useToolStore()
        toolStore.setTool('select')
      }

      if (editStatus.value === EditStatus.Edit) {
        characterStore.replaceGlyphComponentWithComponents(
          glyphComponent.uuid,
          components as any,
          orderedItems,
        )
        await nextTick()
        characterStore.updateCharacterListFromEditFile()
      } else if (editStatus.value === EditStatus.Glyph) {
        glyphStore.replaceGlyphComponentWithComponents(
          glyphComponent.uuid,
          components as any,
          orderedItems,
        )
        await nextTick()
        glyphStore.updateGlyphListFromEditFile()
      }
      // 强制主画布同步重绘（否则格式化后需重新点选组件才刷新）
      characterGridEditStore.bumpMainCanvasRerender()
      projectStore.markFileUnsaved(projectStore.selectedFile!.uuid)
    },
  })
}
</script>

<template>
  <div class="glyph-edit-panel">    
    <template v-if="selectedComponent">
      <!-- 组件名称 -->
      <div class="section">
        <div class="section-title">{{ t('panels.paramsPanel.componentName.title') }}</div>
        <n-form label-placement="left" label-width="80px">
          <n-form-item :label="t('panels.paramsPanel.componentName.label')">
            <n-input
              :value="selectedComponent.name"
              @update:value="handleChangeName"
            />
          </n-form-item>
        </n-form>
      </div>

      <!-- 变换参数 -->
      <div class="section">
        <div class="section-title">{{ t('panels.paramsPanel.transform.title') }}</div>
        <n-form label-placement="left" label-width="80px">
          <n-form-item :label="t('panels.paramsPanel.transform.x')">
            <n-input-number
              :value="selectedComponent.ox != null ? roundToPrecision(selectedComponent.ox, 1) : undefined"
              :precision="1"
              :disabled="skeletonFreeEditMode"
              @update:value="handleChangeOX"
            />
          </n-form-item>
          <n-form-item :label="t('panels.paramsPanel.transform.y')">
            <n-input-number
              :value="selectedComponent.oy != null ? roundToPrecision(selectedComponent.oy, 1) : undefined"
              :precision="1"
              :disabled="skeletonFreeEditMode"
              @update:value="handleChangeOY"
            />
          </n-form-item>
        </n-form>
      </div>

      <!-- 关键点和辅助线 -->
      <div class="section">
        <div class="section-title">{{ t('panels.paramsPanel.joints.title') }} / {{ t('panels.paramsPanel.refLines.title') }}</div>
        <n-form label-placement="left" label-width="80px">
          <n-form-item :label="t('panels.paramsPanel.joints.title')">
            <n-switch
              :value="editorStore.checkJoints"
              @update:value="(v) => editorStore.checkJoints = v"
            />
          </n-form-item>
          <n-form-item :label="t('panels.paramsPanel.refLines.title')">
            <n-switch
              :value="editorStore.checkRefLines"
              @update:value="(v) => editorStore.checkRefLines = v"
            />
          </n-form-item>
        </n-form>
      </div>

      <!-- 可变参数 -->
      <div class="section" v-if="glyphVariables.length > 0">
        <div class="section-title">{{ t('panels.paramsPanel.variablesPanel.title') }}</div>
        <n-form label-placement="left" label-width="80px">
          <n-form-item
            v-for="variable in glyphVariables"
            :key="variable.uuid"
            :label="variable.name"
          >
            <div class="glyph-param-block">
              <n-input-number
                :value="variable.value"
                :min="variable.min"
                :max="variable.max"
                :precision="adaptivePrecision(variable.min, variable.max)"
                @update:value="(v: number | null) => v !== null && handleVariableChange({ uuid: variable.uuid, name: variable.name, value: v })"
              />
              <n-slider
                :value="variable.value"
                :min="variable.min"
                :max="variable.max"
                :step="adaptiveStep(variable.min, variable.max)"
                @update:value="(v: number) => handleVariableChange({ uuid: variable.uuid, name: variable.name, value: v })"
                style="width: 100%; margin-top: 8px;"
              />
              <div style="font-size: 10px; color: var(--n-text-color-3); margin-top: 4px;">
                {{ t('panels.paramsPanel.variablesPanel.variableMin') }}: {{ variable.min }} |
                {{ t('panels.paramsPanel.variablesPanel.variableDefault') }}: {{ variable.default }} |
                {{ t('panels.paramsPanel.variablesPanel.variableMax') }}: {{ variable.max }}
              </div>
            </div>
          </n-form-item>
        </n-form>
      </div>

      <!-- 参数列表 -->
      <div class="section" v-if="glyphParameters.length > 0">
        <div class="section-title">
          {{ t('panels.paramsPanel.params.title') }}
          <span v-if="selectedComponent?.type === 'glyph' && (selectedComponent.value as any)?.skeleton?.type === 'glyphSkeleton'"
                style="font-size: 11px; color: var(--primary-color); margin-left: 8px;">
            ({{ t('panels.paramsPanel.glyphParamsPanel.skeletonRefGlyph') }}: {{ (selectedComponent.value as any)?.skeleton?.referenceGlyphData?.name || '—' }})
          </span>
        </div>
        <!-- 参数约束开关（默认模板工程 / 标准黑体与标准宋体模板笔画） -->
        <n-form label-placement="left" label-width="80px">
          <n-form-item v-if="restrictScopeActive && hasRestrictRuleParams" :label="t('panels.paramsPanel.params.paramRestrict')">
            <n-switch :value="paramRestrictEnabled" @update:value="setParamRestrict" />
          </n-form-item>
          <n-form-item
            v-for="parameter in glyphParameters"
            :key="parameter.uuid"
            :label="parameter.name"
          >
            <!-- Number 类型参数 -->
            <template v-if="parameter.type === ParameterType.Number">
              <div class="glyph-param-block">
                <div class="param-inputs-grow">
                  <n-input-number
                    :value="displayGlyphNumberParamValue(parameter)"
                    :step="(getRestrictedMinMax(parameter.name)?.max ?? parameter.max) && (getRestrictedMinMax(parameter.name)?.max ?? parameter.max) <= 10 ? 0.01 : 1"
                    :min="getRestrictedMinMax(parameter.name)?.min ?? parameter.min"
                    :max="getRestrictedMinMax(parameter.name)?.max ?? parameter.max"
                    :disabled="skeletonFreeEditMode || isRestrictLocked(parameter)"
                    :precision="precisionFromParamMax(getRestrictedMinMax(parameter.name)?.max ?? parameter.max)"
                    @update:value="(v) => handleChangeParameter(parameter, v ?? 0)"
                    @blur="() => handleChangeParameter(parameter, displayGlyphNumberParamValue(parameter))"
                    @keyup.enter="() => handleChangeParameter(parameter, displayGlyphNumberParamValue(parameter))"
                  />
                  <n-slider
                    :value="displayGlyphNumberParamValue(parameter)"
                    :step="(getRestrictedMinMax(parameter.name)?.max ?? parameter.max) && (getRestrictedMinMax(parameter.name)?.max ?? parameter.max) <= 10 ? 0.01 : 1"
                    :min="getRestrictedMinMax(parameter.name)?.min ?? parameter.min ?? 0"
                    :max="getRestrictedMinMax(parameter.name)?.max ?? parameter.max ?? 100"
                    :disabled="skeletonFreeEditMode || isRestrictLocked(parameter)"
                    :precision="precisionFromParamMax(getRestrictedMinMax(parameter.name)?.max ?? parameter.max)"
                    @update:value="(v) => handleChangeParameter(parameter, v)"
                    style="width: 100%; margin-top: 8px;"
                  />
                </div>
                <n-popover trigger="click" placement="right" :width="260">
                  <template #trigger>
                    <span class="constant-note constant-note--trigger constant-note--local">
                      <span class="constant-note-text constant-note-text--local">{{ t('panels.paramsPanel.params.localVariableNote') }}</span>
                      <span class="constant-note-icon">
                        <n-icon>
                          <font-awesome-icon :icon="['fas', 'pen-to-square']" />
                        </n-icon>
                      </span>
                    </span>
                  </template>
                  <div class="global-param-popover-actions">
                    <n-button block size="small" @click="openSetAsDialog(parameter)">
                      {{ t('panels.paramsPanel.setAsGlobalParam') }}
                    </n-button>
                    <n-button block size="small" @click="openSelectDialog(parameter)">
                      {{ t('panels.paramsPanel.selectGlobalParam') }}
                    </n-button>
                  </div>
                </n-popover>
              </div>
            </template>
            
            <!-- Enum 类型参数 -->
            <template v-else-if="parameter.type === ParameterType.Enum">
              <div class="glyph-param-block">
                <n-select
                  class="enum-select-grow"
                  :value="parameter.value"
                  :options="parameter.options?.map(opt => ({ label: opt.label, value: opt.value })) || []"
                  @update:value="(v) => handleChangeParameter(parameter, v)"
                />
                <n-popover trigger="click" placement="right" :width="260">
                  <template #trigger>
                    <span class="constant-note constant-note--trigger constant-note--local">
                      <span class="constant-note-text constant-note-text--local">{{ t('panels.paramsPanel.params.localVariableNote') }}</span>
                      <span class="constant-note-icon">
                        <n-icon>
                          <font-awesome-icon :icon="['fas', 'pen-to-square']" />
                        </n-icon>
                      </span>
                    </span>
                  </template>
                  <div class="global-param-popover-actions">
                    <n-button block size="small" @click="openSetAsDialog(parameter)">
                      {{ t('panels.paramsPanel.setAsGlobalParam') }}
                    </n-button>
                    <n-button block size="small" @click="openSelectDialog(parameter)">
                      {{ t('panels.paramsPanel.selectGlobalParam') }}
                    </n-button>
                  </div>
                </n-popover>
              </div>
            </template>
            
            <!-- Constant 类型参数（显示常量值，可编辑但不更新列表；按常量自身 type 渲染） -->
            <template v-else-if="parameter.type === ParameterType.Constant">
              <div class="glyph-param-block">
                <template v-if="getConstantMeta(String(parameter.value))?.type === ParameterType.Enum">
                  <n-select
                    :value="getConstantValue(parameter) as any"
                    :disabled="isConstantControlsLocked(parameter)"
                    :options="getConstantMeta(String(parameter.value))?.options?.map((opt: any) => ({ label: opt.label, value: opt.value })) || []"
                    @update:value="(v) => handleChangeParameter(parameter, Number(v))"
                  />
                </template>
                <template v-else>
                  <n-input-number
                    :value="displayConstantNumberParamValue(parameter)"
                    :disabled="isConstantControlsLocked(parameter)"
                    :step="(getConstantMeta(String(parameter.value))?.max ?? parameter.max) && (getConstantMeta(String(parameter.value))?.max ?? parameter.max) <= 10 ? 0.01 : 1"
                    :min="getConstantMeta(String(parameter.value))?.min ?? parameter.min"
                    :max="getConstantMeta(String(parameter.value))?.max ?? parameter.max"
                    :precision="precisionFromParamMax(getConstantMeta(String(parameter.value))?.max ?? parameter.max)"
                    @update:value="(v) => handleChangeParameter(parameter, v ?? 0)"
                  />
                  <n-slider
                    :value="displayConstantNumberParamValue(parameter)"
                    :disabled="isConstantControlsLocked(parameter)"
                    :step="(getConstantMeta(String(parameter.value))?.max ?? parameter.max) && (getConstantMeta(String(parameter.value))?.max ?? parameter.max) <= 10 ? 0.01 : 1"
                    :min="getConstantMeta(String(parameter.value))?.min ?? (parameter.min ?? 0)"
                    :max="getConstantMeta(String(parameter.value))?.max ?? (parameter.max ?? 100)"
                    :precision="precisionFromParamMax(getConstantMeta(String(parameter.value))?.max ?? parameter.max)"
                    @update:value="(v) => handleChangeParameter(parameter, v)"
                    style="width: 100%; margin-top: 8px;"
                  />
                </template>
                <n-popover trigger="click" placement="right" :width="260">
                  <template #trigger>
                    <span class="constant-note constant-note--trigger constant-note--global">
                      <span class="constant-note-text constant-note-text--global">{{ t('panels.paramsPanel.params.globalConstantNote') }}</span>
                      <span class="constant-note-icon">
                        <n-icon>
                          <font-awesome-icon :icon="['fas', 'pen-to-square']" />
                        </n-icon>
                      </span>
                    </span>
                  </template>
                  <div class="global-param-popover-actions">
                    <n-button block size="small" @click="handleCancelGlobalParam(parameter)">
                      {{ t('panels.paramsPanel.cancelGlobalParam') }}
                    </n-button>
                    <n-button block size="small" @click="openSetAsDialog(parameter)">
                      {{ t('panels.paramsPanel.setAsGlobalParam') }}
                    </n-button>
                    <n-button block size="small" @click="openSelectDialog(parameter)">
                      {{ t('panels.paramsPanel.selectGlobalParam') }}
                    </n-button>
                    <n-button
                      v-if="editorConstantsSession.isEditingGlobal(String(parameter.value))"
                      block
                      size="small"
                      @click="handleCancelEditGlobalDraft(parameter)"
                    >
                      {{ t('panels.paramsPanel.params.cancelEditGlobalParam') }}
                    </n-button>
                    <n-button
                      type="primary"
                      block
                      size="small"
                      :disabled="isOtherGlobalEditLocking(parameter)"
                      @click="handleGlobalParamPrimaryAction(parameter)"
                    >
                      {{
                        editorConstantsSession.isEditingGlobal(String(parameter.value))
                          ? t('panels.paramsPanel.updateGlobalParam')
                          : t('panels.paramsPanel.params.editGlobalParam')
                      }}
                    </n-button>
                  </div>
                </n-popover>
              </div>
            </template>
          </n-form-item>
        </n-form>
      </div>

      <div
        class="fill-color-wrap"
        v-if="
          selectedComponent &&
          selectedComponent.type === 'glyph'
        "
      >
        <div class="section-title">{{ t('panels.paramsPanel.fillColor.title') }}</div>
        <p class="fill-color-hint">{{ t('panels.paramsPanel.fillColor.hint') }}</p>
        <n-form label-placement="left" label-width="80px">
          <n-form-item :label="t('panels.paramsPanel.fillColor.label')" :show-feedback="false">
            <div class="fill-color-row">
              <div class="params-fill-color-wrap">
                <n-color-picker
                  size="small"
                  :value="glyphInstanceFillColor"
                  :show-alpha="true"
                  @update:value="handleGlyphInstanceFillColor"
                />
              </div>
              <n-button size="small" quaternary @click="clearGlyphInstanceFillColor">
                {{ t('panels.paramsPanel.fillColor.clear') }}
              </n-button>
            </div>
          </n-form-item>
        </n-form>
      </div>

      <!-- 后处理规则 -->
      <div
        class="section"
        v-if="selectedComponent && selectedComponent.type === 'glyph'"
      >
        <div class="section-title">{{ t('panels.paramsPanel.postProcessRules.title') }}</div>

        <!-- 非编辑模式：显示编辑按钮 -->
        <template v-if="!postProcessEditMode">
          <div class="post-process-summary" v-if="hasSavedPostProcessRules">
            <span class="post-process-badge">
              {{ t('panels.paramsPanel.postProcessRules.rulesCount', { count: (selectedComponent.value as any)?.postProcessRules?.length || 0 }) }}
            </span>
          </div>
          <n-button
            block
            @click="enterPostProcessEditMode"
            @pointerup="enterPostProcessEditMode"
          >
            {{ t('panels.paramsPanel.postProcessRules.editRules') }}
          </n-button>
        </template>

        <!-- 编辑模式：显示规则编辑器 -->
        <template v-else>
          <div
            v-for="(rule, ruleIndex) in editingPostProcessRules"
            :key="ruleIndex"
            class="post-process-rule-item"
          >
            <div class="rule-header">
              <span class="rule-type-label">{{ getRuleTypeLabel(rule.type) }}</span>
              <n-button
                size="tiny"
                quaternary
                type="error"
                @click="handleRemovePostProcessRule(ruleIndex)"
                @pointerup="handleRemovePostProcessRule(ruleIndex)"
              >
                <template #icon>
                  <n-icon><font-awesome-icon :icon="['fas', 'trash']" /></n-icon>
                </template>
              </n-button>
            </div>

            <!-- 目标组件列表 -->
            <div class="target-list">
              <div
                v-for="(targetUUID, targetIndex) in rule.targetComponentUUIDs"
                :key="targetUUID"
                class="target-item"
              >
                <span class="target-name">{{ getComponentNameByUUID(targetUUID) }}</span>
                <n-button
                  size="tiny"
                  quaternary
                  type="error"
                  class="target-delete-btn"
                  @click="handleRemoveTarget(ruleIndex, targetIndex)"
                  @pointerup="handleRemoveTarget(ruleIndex, targetIndex)"
                >
                  <template #icon>
                    <n-icon size="12"><font-awesome-icon :icon="['fas', 'xmark']" /></n-icon>
                  </template>
                </n-button>
              </div>
              <div v-if="!rule.targetComponentUUIDs?.length" class="target-empty">
                {{ t('panels.paramsPanel.postProcessRules.noTargets') }}
              </div>
            </div>

            <!-- 添加目标组件选择 -->
            <n-select
              :value="null"
              :placeholder="t('panels.paramsPanel.postProcessRules.selectComponent')"
              :options="availableSiblingComponents"
              filterable
              clearable
              @update:value="(val: string) => handleAddTarget(ruleIndex, val)"
              style="margin-top: 8px;"
            />
          </div>

          <!-- 添加规则：默认显示按钮，点击后出现 select -->
          <n-button
            v-if="!showAddRuleSelect"
            block
            dashed
            @click="showAddRuleSelect = true"
            @pointerup="showAddRuleSelect = true"
            style="margin-top: 12px;"
          >
            {{ t('panels.paramsPanel.postProcessRules.addNewRule') }}
          </n-button>
          <n-select
            v-else
            :value="null"
            :placeholder="t('panels.paramsPanel.postProcessRules.addRule')"
            :options="availableRuleTypes"
            @update:value="(val: PostProcessRuleType) => handleAddPostProcessRule(val)"
            @blur="showAddRuleSelect = false"
            style="margin-top: 12px;"
          />

          <!-- 操作按钮 -->
          <div class="post-process-actions">
            <n-button
              type="primary"
              @click="applyPostProcessRules"
              @pointerup="applyPostProcessRules"
            >
              {{ t('panels.paramsPanel.postProcessRules.apply') }}
            </n-button>
            <n-button
              @click="cancelPostProcessEdit"
              @pointerup="cancelPostProcessEdit"
            >
              {{ t('panels.paramsPanel.postProcessRules.cancel') }}
            </n-button>
          </div>
        </template>
      </div>

      <!-- 格式化字形组件 -->
      <div
        class="format-component-wrap"
        v-if="selectedComponent && selectedComponent.type === 'glyph'"
      >
        <div class="section-title">
          {{ t('panels.paramsPanel.formatComponent.title') }}
        </div>
        <n-button
          type="warning"
          block
          class="format-button"
          @click="handleFormatGlyphComponent"
        >
          {{ t('panels.paramsPanel.formatComponent.button') }}
        </n-button>
      </div>

      <!-- 骨架绑定 -->
      <div class="section" v-if="showSkeletonBindingSection">
        <div class="section-title">{{ t('panels.paramsPanel.skeletonBinding.title') }}</div>
        <n-button
          v-if="!skeletonFreeEditMode"
          block
          @click="handleEnterFreeEdit"
          @pointerup="handleEnterFreeEdit"
        >
          {{ t('panels.paramsPanel.skeletonBinding.editOutline') }}
        </n-button>
        <template v-else>
          <n-button
            type="primary"
            block
            @click="handleRebind"
            @pointerup="handleRebind"
          >
            {{ t('panels.paramsPanel.skeletonBinding.doneRebind') }}
          </n-button>
          <n-button
            block
            style="margin-top: 8px"
            @click="handleFormatGlyphComponent"
            @pointerup="handleFormatGlyphComponent"
          >
            {{ t('panels.paramsPanel.skeletonBinding.formatGlyph') }}
          </n-button>
        </template>
      </div>
    </template>

    <div v-else class="empty-state">
      <n-empty :description="t('panels.paramsPanel.params.glyphPanelNoSelection')" />
    </div>

    <n-modal
      v-model:show="showSetAsModal"
      preset="dialog"
      :title="t('dialogs.setAsGlobalParamDialog.title')"
      :style="{ width: '360px' }"
    >
      <n-form label-placement="left" label-width="88">
        <n-form-item :label="t('dialogs.setAsGlobalParamDialog.paramName')">
          <n-input v-model:value="setAsConstantName" :maxlength="100" show-count @keyup.enter="confirmSetAsGlobal" />
        </n-form-item>
      </n-form>
      <template #action>
        <n-button @click="showSetAsModal = false">{{ t('dialogs.setAsGlobalParamDialog.cancel') }}</n-button>
        <n-button type="primary" @click="confirmSetAsGlobal">{{ t('dialogs.setAsGlobalParamDialog.confirm') }}</n-button>
      </template>
    </n-modal>

    <n-modal
      v-model:show="showSelectModal"
      preset="dialog"
      :title="t('dialogs.selectGlobalParamDialog.title')"
      :style="{ width: '360px' }"
    >
      <n-form label-placement="left" label-width="88">
        <n-form-item :label="t('dialogs.selectGlobalParamDialog.globalParam')">
          <n-select
            v-model:value="selectConstantUuid"
            :options="selectableConstantsForDialog.map((c) => ({ label: c.name, value: c.uuid }))"
            :placeholder="t('dialogs.selectGlobalParamDialog.globalParam')"
          />
        </n-form-item>
      </n-form>
      <template #action>
        <n-button @click="showSelectModal = false">{{ t('dialogs.selectGlobalParamDialog.cancel') }}</n-button>
        <n-button type="primary" @click="confirmSelectGlobal">{{ t('dialogs.selectGlobalParamDialog.confirm') }}</n-button>
      </template>
    </n-modal>
  </div>
</template>

<style scoped>
.glyph-edit-panel {
  padding: 10px;
  height: 100%;
  overflow-y: auto;
}

.section-title {
  font-size: 14px;
  font-weight: 600;
  margin-bottom: 20px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--dark-4);
  color: var(--light-2);
}

.param-inputs-grow {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.enum-select-grow {
  width: 100%;
  min-width: 0;
}

.global-param-popover-actions {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.glyph-param-block {
  display: flex;
  flex-direction: column;
  width: 100%;
  position: relative;
}

.glyph-param-block .n-input-number {
  width: 100%;
}

.glyph-param-block .n-slider {
  width: 100%;
}

.glyph-param-block .enum-select-grow {
  width: 100%;
}

.constant-note {
  font-size: 12px;
  font-weight: bold;
  white-space: nowrap;
  margin-top: 8px;
}

.constant-note--global {
  color: #7a2703;
}

.constant-note--local {
  color: var(--primary-0);
}

.constant-note :deep(.n-icon) {
  font-size: 14px !important;
}

.constant-note--trigger {
  cursor: pointer;
  display: inline-flex;
  align-items: center;
}

.constant-note-text {
  margin-right: 5px;
}

.constant-note-text--global {
  color: #7a2703;
}

.constant-note-text--local {
  color: var(--primary-0);
}

.format-component-wrap {
  margin-top: 24px;
  margin-bottom: 20px;
}

.format-button {
  margin-top: 8px;
}

.fill-color-hint {
  margin: -12px 0 6px 0;
  font-size: 12px;
  color: var(--n-text-color-3);
  line-height: 1.4;
}

.fill-color-wrap {
  margin-bottom: 0;
}

.fill-color-wrap :deep(.n-form) {
  margin-bottom: 0;
}

.fill-color-wrap :deep(.n-form-item) {
  margin-bottom: 0 !important;
}

.fill-color-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: nowrap;
}

.fill-color-row :deep(.params-fill-color-wrap) {
  width: 28px;
  height: 28px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  line-height: 0;
}

.fill-color-row :deep(.params-fill-color-wrap .n-color-picker) {
  width: 28px !important;
  height: 28px !important;
  max-height: 28px;
}

.fill-color-row :deep(.params-fill-color-wrap .n-color-picker-trigger) {
  height: 100% !important;
  min-height: 0;
  box-sizing: border-box;
}

.fill-color-row :deep(.params-fill-color-wrap .n-color-picker__value) {
  display: none !important;
}

.fill-color-row :deep(.n-button.n-button--small-type) {
  flex-shrink: 0;
}

.empty-state { padding: 40px 20px; text-align: center; }

/* 后处理规则样式 */
.post-process-summary {
  margin-bottom: 10px;
}

.post-process-badge {
  font-size: 12px;
  color: var(--n-text-color-2);
}

.post-process-rule-item {
  margin-bottom: 16px;
  padding: 10px;
  border: 1px solid var(--n-border-color);
  border-radius: 4px;
  background: var(--n-color-embedded);
}

.rule-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: var(--n-text-color-3);
  margin-bottom: 8px;
}

.target-list {
  margin-bottom: 4px;
}

.target-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 8px;
  margin-bottom: 4px;
  background: var(--n-color);
  border-radius: 2px;
  font-size: 12px;
}

.target-name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--primary-0);
}

.target-delete-btn {
  flex-shrink: 0;
  margin-left: 8px;
}

.target-empty {
  font-size: 12px;
  color: var(--n-text-color-3);
  padding: 4px 0;
}

.post-process-actions {
  display: flex;
  gap: 10px;
  margin-top: 14px;
}

.post-process-actions .n-button {
  flex: 1;
}

/* 后处理规则 n-select placeholder 和选中文本颜色 */
:deep(.n-base-selection .n-base-selection-placeholder) {
  color: var(--primary-0) !important;
}
:deep(.n-base-selection .n-base-selection-label) {
  color: var(--primary-0) !important;
}

.rule-type-label {
  font-size: 13px;
  font-weight: 500;
  color: var(--n-text-color-2);
}
</style>