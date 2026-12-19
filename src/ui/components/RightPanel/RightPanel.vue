<script setup lang="ts">
/**
 * 右面板
 * 根据编辑状态和选中的组件类型显示相应的参数编辑面板
 */

import { watch } from 'vue'
import { storeToRefs } from 'pinia'
import { NEmpty } from 'naive-ui'
import { useI18n } from 'vue-i18n'
import { useComponentEditor } from './composables/useComponentEditor'
import { EditStatus } from '@/core/types'
import { useToolStore } from '@/stores/tool'
import { useEditorStore } from '@/stores/editor'
import { skeletonFreeEdit } from '@/stores/skeletonDragger'
// 导入各个参数编辑面板
import PenEditPanel from './paramsEditPanels/PenEditPanel.vue'
import EllipseEditPanel from './paramsEditPanels/EllipseEditPanel.vue'
import RectangleEditPanel from './paramsEditPanels/RectangleEditPanel.vue'
import PolygonEditPanel from './paramsEditPanels/PolygonEditPanel.vue'
import PictureEditPanel from './paramsEditPanels/PictureEditPanel.vue'
import GlyphEditPanel from './paramsEditPanels/GlyphEditPanel.vue'
import GlyphParamsPanel from './paramsEditPanels/GlyphParamsPanel.vue'
import CharacterParamsPanel from './paramsEditPanels/CharacterParamsPanel.vue'
import MetricsEditPanel from './paramsEditPanels/MetricsEditPanel.vue'
import LayoutGridEditPanel from './paramsEditPanels/LayoutGridEditPanel.vue'
import PictureImportParamsPanel from './paramsEditPanels/PictureImportParamsPanel.vue'
import EffectParamsPanel from './paramsEditPanels/EffectParamsPanel.vue'
import SkeletonPanel from './paramsEditPanels/SkeletonPanel.vue'
import InfoPanel from './paramsEditPanels/InfoPanel.vue'
import AdvancedEditPanel from './paramsEditPanels/AdvancedEditPanel.vue'
import SmoothConnectPanel from './paramsEditPanels/SmoothConnectPanel.vue'
import { useEffectStore } from '@/features/effects/effectStore'
import { useSmoothConnectStore } from '@/stores/smoothConnect'

const { t } = useI18n()

const { selectedComponent, selectedComponentUUID, editStatus } = useComponentEditor()
const toolStore = useToolStore()
const { tool } = storeToRefs(toolStore)
const editorStore = useEditorStore()
const { infoPanelVisible, advancedEditPanelVisible } = storeToRefs(editorStore)
const effectStore = useEffectStore()
const smoothConnectStore = useSmoothConnectStore()
const { active: smoothConnectActive } = storeToRefs(smoothConnectStore)

// 信息/高级编辑面板自动让位：切换工具 / 激活效果滤镜 / 离开编辑态时收起（选中组件让位由 characterStore.setSelection 处理）
watch(tool, () => {
  editorStore.hideInfoPanel()
  editorStore.hideAdvancedEditPanel()
})
watch(
  () => effectStore.isActive,
  (active) => {
    if (active) {
      editorStore.hideInfoPanel()
      editorStore.hideAdvancedEditPanel()
    }
  },
)
watch(editStatus, () => {
  editorStore.hideInfoPanel()
  editorStore.hideAdvancedEditPanel()
})

// 调试信息
if (import.meta.env.DEV) {
  watch([selectedComponent, selectedComponentUUID, editStatus], ([comp, uuid, status]) => {
    console.log('[RightPanel] State changed:', {
      editStatus: status,
      selectedComponentUUID: uuid,
      selectedComponent: comp ? { type: comp.type, name: comp.name, uuid: comp.uuid } : null
    })
  }, { immediate: true })
}
</script>

<template>
  <div class="right-panel" data-testid="parameter-panel">
    <!-- 效果滤镜参数面板（最高优先级，在其他任何面板之前显示） -->
    <effect-params-panel v-if="effectStore.isActive" />
    <picture-import-params-panel v-else-if="editStatus === EditStatus.Pic" />
    <!-- 信息/高级编辑面板：独立 flag（不抢占工具）。
         必须排在工具面板（params/metrics/grid/skeleton）与组件面板之前，
         否则这些分支会遮蔽 flag 面板，表现为「选中参数工具时点击图标无反应」。 -->
    <info-panel
      v-else-if="editStatus === EditStatus.Edit && infoPanelVisible"
    />
    <advanced-edit-panel
      v-else-if="editStatus === EditStatus.Edit && advancedEditPanelVisible"
    />
    <!-- 平滑连接工具面板：编辑/字形编辑态下激活时展示 -->
    <smooth-connect-panel
      v-else-if="smoothConnectActive && (editStatus === EditStatus.Edit || editStatus === EditStatus.Glyph)"
    />
    <!-- 骨架提取面板 -->
    <skeleton-panel
      v-else-if="editStatus === EditStatus.Edit && tool === 'skeleton'"
      ref="skeletonPanelRef"
    />
    <!-- 字符编辑 metrics 工具：度量参数 -->
    <metrics-edit-panel
      v-else-if="editStatus === EditStatus.Edit && tool === 'metrics'"
    />
    <layout-grid-edit-panel
      v-else-if="editStatus === EditStatus.Edit && tool === 'grid'"
    />
    <!-- 字符编辑 params 工具：显示字符参数面板（轮廓编辑期间保持字形面板） -->
    <character-params-panel
      v-else-if="editStatus === EditStatus.Edit && tool === 'params' && !skeletonFreeEdit"
    />
    <!-- 字形编辑 params 工具：显示字形参数面板（骨架绑定等） -->
    <glyph-params-panel
      v-else-if="editStatus === EditStatus.Glyph && tool === 'params' && !skeletonFreeEdit"
    />
    <!-- 基础组件面板（不区分字符/字形） -->
    <pen-edit-panel
      v-else-if="selectedComponentUUID && selectedComponent?.type === 'pen'"
    />
    <ellipse-edit-panel
      v-else-if="selectedComponentUUID && selectedComponent?.type === 'ellipse'"
    />
    <rectangle-edit-panel
      v-else-if="selectedComponentUUID && selectedComponent?.type === 'rectangle'"
    />
    <polygon-edit-panel
      v-else-if="selectedComponentUUID && selectedComponent?.type === 'polygon'"
    />
    <picture-edit-panel
      v-else-if="selectedComponentUUID && selectedComponent?.type === 'picture'"
    />
    
    <!-- 字形组件（合并后，内部会根据 editStatus 自动选择正确的 store） -->
    <glyph-edit-panel
      v-else-if="selectedComponentUUID && selectedComponent?.type === 'glyph'"
    />
    
    <!-- 未选中组件时的提示 -->
    <div v-else class="empty-panel">
      <n-empty :description="t('panels.rightPanel.selectComponent')" />
    </div>
  </div>
</template>

<style scoped>
.right-panel {
  width: 100%;
  height: 100%;
  text-align: left;
  overflow-y: auto;
  z-index: 99;
  background-color: var(--dark-0);
  border-left: 1px solid var(--dark-4);
}

.empty-panel {
  padding: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
}
</style>
