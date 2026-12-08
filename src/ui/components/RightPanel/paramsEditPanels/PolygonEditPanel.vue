<script setup lang="ts">
/**
 * 多边形组件参数编辑面板
 * 支持字符和字形两种编辑模式
 */

import { computed, ref, onUnmounted } from 'vue'
import { NInputNumber, NForm, NFormItem, NInput, NColorPicker, NButton, NSlider, useMessage } from 'naive-ui'
import { useI18n } from 'vue-i18n'
import { useComponentEditor } from '../composables/useComponentEditor'
import { EditStatus, IPolygonComponent, type IPenComponent } from '@/core/types'
import { useCharacterStore } from '@/stores/character'
import { useGlyphStore } from '@/stores/glyph'
import { fitPolygonToPenPoints } from '@/features/tools/polygonToPen/fitPolygonToPen'
import {
  setPolygonToPenPreview,
  clearPolygonToPenPreview,
  type PenPointDraft,
} from '@/features/tools/polygonToPen/polygonToPenPreview'
import { getEditCanvasContext } from '@/features/editor/editCanvas'
import { createDebouncedHandler } from '@/utils/debounce-click'
import { transformPoints, getBound } from '@/core/utils/math'

const { t } = useI18n()
const message = useMessage()
const characterStore = useCharacterStore()
const glyphStore = useGlyphStore()

const { selectedComponent, selectedComponentUUID, modifyComponent, editStatus } = useComponentEditor()

const handleChangeX = (x: number | null) => {
  if (x === null) return
  modifyComponent({ x })
}

const handleChangeY = (y: number | null) => {
  if (y === null) return
  modifyComponent({ y })
}

const handleChangeW = (w: number | null) => {
  if (w === null) return
  modifyComponent({ w })
}

const handleChangeH = (h: number | null) => {
  if (h === null) return
  modifyComponent({ h })
}

const handleChangeRot = (rotation: number | null) => {
  if (rotation === null) return
  modifyComponent({ rotation })
}

const handleChangeName = (name: string) => {
  modifyComponent({ name })
}

const polyFillColorDisplay = computed(() => {
  const v = (selectedComponent.value?.value as IPolygonComponent | undefined)?.fillColor
  return v && String(v).trim() ? v : null
})

const handleChangeFillColor = (color: string | null) => {
  if (!selectedComponent.value?.value) return
  const currentValue = selectedComponent.value.value as IPolygonComponent
  const trimmed = color?.trim()
  modifyComponent({
    value: {
      ...currentValue,
      fillColor: trimmed ? trimmed : undefined,
    },
  })
}

const clearPolyFillColor = () => handleChangeFillColor(null)

// ── 转换为钢笔路径：贝塞尔拟合 + 实时预览（编辑拟合曲线 → 确认转换 / 取消恢复默认） ──
/** 精度（1-10，值越大越贴合原多边形）：Catmull-Rom 张力 k = (1/6)×(10-精度)/9，连续响应 */
const DEFAULT_FIT_PRECISION = 5
const fitPrecision = ref(DEFAULT_FIT_PRECISION)
/** 是否处于拟合编辑模式（显示精度 + 确认/取消按钮，画布实时预览） */
const fitEditing = ref(false)
/** 当前拟合结果（绝对坐标，与画布预览一致），确认转换时直接使用 */
const currentFitPoints = ref<PenPointDraft[]>([])
const currentFitClose = ref(false)

/** 读取主选中多边形顶点，并用组件变换烘焙为绝对坐标（与识别图片钢笔组件同约定） */
function getPolygonAbsPts(): { abs: Array<{ x: number; y: number }>; close: boolean } | null {
  const comp = selectedComponent.value
  if (!comp || comp.type !== 'polygon') return null
  const value = comp.value as IPolygonComponent | undefined
  const raw = (value?.points ?? []) as Array<{ x: number; y: number }>
  if (!Array.isArray(raw) || raw.length < 3) return null
  const abs = transformPoints(
    raw.map((p) => ({ x: Number(p.x), y: Number(p.y) })),
    {
      x: comp.x, y: comp.y, w: comp.w, h: comp.h,
      rotation: comp.rotation, flipX: comp.flipX, flipY: comp.flipY,
    },
  )
  return { abs, close: !!value?.closePath }
}

/** 重新拟合（Catmull-Rom 张力模型，精度连续响应）并推给画布实时预览 */
function recomputeFitPreview(): boolean {
  const info = getPolygonAbsPts()
  if (!info) {
    message.warning(t('panels.paramsPanel.transformToCurve.notEnoughPoints'))
    return false
  }
  currentFitPoints.value = fitPolygonToPenPoints(info.abs, info.close, fitPrecision.value)
  currentFitClose.value = info.close
  setPolygonToPenPreview(selectedComponentUUID.value, currentFitPoints.value, info.close)
  return true
}

const _startFitEdit = () => {
  if (recomputeFitPreview()) fitEditing.value = true
}
const startFitEdit = createDebouncedHandler(_startFitEdit, 'PolygonEditPanel.startFitEdit')

/**
 * 实时预览：精度变化立即重新拟合并刷新画布预览。
 * 注意：slider 连续触发 update 事件，不能用 createDebouncedHandler（丢弃式防抖会吞掉
 * 最后一次停在目标值的事件 → 预览不更新/不稳定），直接同步执行即可（拟合开销极小）。
 */
function handleFitPrecisionChange() {
  if (fitEditing.value) recomputeFitPreview()
}

const _confirmFitConvert = () => {
  const comp = selectedComponent.value
  const uuid = selectedComponentUUID.value
  if (!comp || !uuid || comp.type !== 'polygon' || currentFitPoints.value.length === 0) {
    clearPolygonToPenPreview()
    fitEditing.value = false
    return
  }
  const value = comp.value as IPolygonComponent | undefined
  // 只改主选中组件（多选时不广播 type）；点为绝对坐标，变换烘焙为包围盒、rotation/flip 归零
  // （与识别图片钢笔组件同约定）→ 转换前后外观与预览完全一致
  const bound = getBound(currentFitPoints.value)
  const penValue: Partial<IPenComponent> = {
    points: currentFitPoints.value,
    strokeColor: value?.strokeColor ?? '#000000',
    fillColor: value?.fillColor && String(value.fillColor).trim() ? value.fillColor : undefined,
    closePath: currentFitClose.value,
    editMode: false,
  }
  try {
    const patch = {
      type: 'pen' as const,
      x: bound.x,
      y: bound.y,
      w: bound.w,
      h: bound.h,
      rotation: 0,
      flipX: false,
      flipY: false,
      value: penValue,
    }
    if (editStatus.value === EditStatus.Edit) {
      characterStore.modifyComponent(uuid, patch as any)
    } else if (editStatus.value === EditStatus.Glyph) {
      glyphStore.modifyComponent(uuid, patch as any)
    }
  } catch (e) {
    if (import.meta.env.DEV) {
      console.error('多边形转钢笔路径失败:', e)
    }
    message.error(t('panels.paramsPanel.transformToCurve.fail'))
    return
  }
  clearPolygonToPenPreview()
  fitEditing.value = false
  const ctx = getEditCanvasContext()
  ctx?.onRender()
}
const confirmFitConvert = createDebouncedHandler(_confirmFitConvert, 'PolygonEditPanel.confirmFitConvert')

const _cancelFitEdit = () => {
  // 取消：退出拟合编辑并恢复默认精度，不做任何转换
  clearPolygonToPenPreview()
  fitEditing.value = false
  fitPrecision.value = DEFAULT_FIT_PRECISION
}
const cancelFitEdit = createDebouncedHandler(_cancelFitEdit, 'PolygonEditPanel.cancelFitEdit')

onUnmounted(() => {
  // 切换工具/字符时清理画布预览
  clearPolygonToPenPreview()
})
</script>

<template>
  <div class="polygon-edit-panel">
    <template v-if="selectedComponent">
      <!-- 组件名称 -->
      <div class="name-wrap">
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
      
      <!-- 变换 -->
      <div class="transform-wrap">
        <div class="section-title">{{ t('panels.paramsPanel.transform.title') }}</div>
        <n-form label-placement="left" label-width="80px">
          <n-form-item :label="t('panels.paramsPanel.transform.x')">
            <n-input-number
              :value="selectedComponent.x"
              :precision="1"
              @update:value="handleChangeX"
            />
          </n-form-item>
          <n-form-item :label="t('panels.paramsPanel.transform.y')">
            <n-input-number
              :value="selectedComponent.y"
              :precision="1"
              @update:value="handleChangeY"
            />
          </n-form-item>
          <n-form-item :label="t('panels.paramsPanel.width')">
            <n-input-number
              :value="selectedComponent.w"
              :precision="1"
              :min="0"
              @update:value="handleChangeW"
            />
          </n-form-item>
          <n-form-item :label="t('panels.paramsPanel.height')">
            <n-input-number
              :value="selectedComponent.h"
              :precision="1"
              :min="0"
              @update:value="handleChangeH"
            />
          </n-form-item>
          <n-form-item :label="t('panels.paramsPanel.transform.rotation')">
            <n-input-number
              :value="selectedComponent.rotation"
              :precision="1"
              @update:value="handleChangeRot"
            />
          </n-form-item>
        </n-form>
      </div>
      
      <!-- 转换为钢笔路径（字符和字形都显示）：贝塞尔拟合，精度可调 -->
      <div class="transform-to-curve-wrap" v-if="selectedComponent.type === 'polygon'">
        <div class="section-title">{{ t('panels.paramsPanel.transformToCurve.title') }}</div>

        <!-- 默认：编辑拟合曲线入口 -->
        <n-button
          v-if="!fitEditing"
          type="primary"
          class="transform-to-curve-button"
          @click="startFitEdit"
          @pointerup="startFitEdit"
          style="width: calc(100% - 20px); margin: 10px;"
        >
          {{ t('panels.paramsPanel.transformToCurve.editFitCurve') }}
        </n-button>

        <!-- 拟合编辑：精度实时预览 + 确认转换 / 取消 -->
        <template v-else>
          <n-form label-placement="left" label-width="80px">
            <n-form-item :label="t('panels.paramsPanel.transformToCurve.precision')">
              <n-slider
                v-model:value="fitPrecision"
                :min="1"
                :max="10"
                :step="0.5"
                @update:value="handleFitPrecisionChange"
              />
            </n-form-item>
          </n-form>
          <div class="fit-confirm-row">
            <n-button
              type="primary"
              size="small"
              @click="confirmFitConvert"
              @pointerup="confirmFitConvert"
            >
              {{ t('panels.paramsPanel.transformToCurve.confirmConvert') }}
            </n-button>
            <n-button size="small" @click="cancelFitEdit" @pointerup="cancelFitEdit">
              {{ t('panels.paramsPanel.transformToCurve.cancel') }}
            </n-button>
          </div>
        </template>
      </div>

      <div class="fill-color-wrap" v-if="editStatus === EditStatus.Edit">
        <div class="section-title">{{ t('panels.paramsPanel.fillColor.title') }}</div>
        <p class="fill-color-hint">{{ t('panels.paramsPanel.fillColor.hint') }}</p>
        <n-form label-placement="left" label-width="80px">
          <n-form-item :label="t('panels.paramsPanel.fillColor.label')" :show-feedback="false">
            <div class="fill-color-row">
              <div class="params-fill-color-wrap">
                <n-color-picker
                  size="small"
                  :value="polyFillColorDisplay"
                  :show-alpha="true"
                  @update:value="handleChangeFillColor"
                />
              </div>
              <n-button size="small" quaternary @click="clearPolyFillColor">
                {{ t('panels.paramsPanel.fillColor.clear') }}
              </n-button>
            </div>
          </n-form-item>
        </n-form>
      </div>
    </template>
  </div>
</template>

<style scoped>
.polygon-edit-panel {
  padding: 10px;
  height: 100%;
  overflow: hidden;

  .section-title {
    font-size: 14px;
    font-weight: 600;
    margin-bottom: 20px;
    padding-bottom: 8px;
    border-bottom: 1px solid var(--dark-4);
    color: var(--light-2);
  }

  .transform-to-curve-button {
    margin-top: 0 !important;
    margin-bottom: 25px !important;
  }

  .fit-confirm-row {
    display: flex;
    gap: 8px;
    margin: 0 10px 25px;
    justify-content: center;

    .n-button {
      flex: 1;
    }
  }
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

.fill-color-row :deep(.params-fill-color-wrap .n-color-picker-trigger__value) {
  display: none !important;
}

.fill-color-row :deep(.n-button.n-button--small-type) {
  flex-shrink: 0;
}
</style>