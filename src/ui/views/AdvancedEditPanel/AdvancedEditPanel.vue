<script setup lang="ts">
import { NButton } from 'naive-ui'
import { computed, onMounted, onUnmounted, watch } from 'vue'
import {
  useAdvancedEditStore,
  PanelType,
} from '@/stores/advancedEdit'
import { useProjectStore } from '@/stores/project'
import { DEFAULT_TEMPLATE_PROJECT_TAG, AI_FEATURE_TEST_TAG } from '@/features/editor/services/ProjectLoader'
import GlobalParamsPanel from './GlobalParamsPanel.vue'
import ConditionFilterPanel from './ConditionFilterPanel.vue'
import ScriptsPanel from './ScriptsPanel.vue'
import StrokeStyleReplacePanel from './StrokeStyleReplacePanel.vue'
import ShiYanStylePanel from './ShiYanStylePanel.vue'

const advancedEdit = useAdvancedEditStore()
const projectStore = useProjectStore()

const showScriptTab = computed(
  () => projectStore.selectedFile?.tag === DEFAULT_TEMPLATE_PROJECT_TAG || projectStore.selectedFile?.tag === AI_FEATURE_TEST_TAG,
)

const SHI_YAN_TAG = '字玩实验黑体'
const showShiYanTab = computed(
  () => projectStore.selectedFile?.tag === SHI_YAN_TAG,
)

watch(
  showScriptTab,
  (show) => {
    if (!show && advancedEdit.activePanel === PanelType.Script) {
      advancedEdit.setActivePanel(PanelType.GlobalVariables)
    }
  },
  { immediate: true },
)

watch(
  showShiYanTab,
  (show) => {
    if (!show && advancedEdit.activePanel === PanelType.ShiYanStyleDesign) {
      advancedEdit.setActivePanel(PanelType.GlobalVariables)
    }
  },
  { immediate: true },
)

onMounted(() => {
  void advancedEdit.enterPanel()
})

onUnmounted(() => {
  advancedEdit.exitPanel()
})
</script>

<template>
  <div class="advanced-edit-panel">
    <header class="advanced-edit-panel-header">
      <div class="title">
        <n-button
          size="small"
          :type="advancedEdit.activePanel === PanelType.GlobalVariables ? 'primary' : 'default'"
          @pointerdown="() => advancedEdit.setActivePanel(PanelType.GlobalVariables)"
        >
          <template #icon>
            <font-awesome-icon :icon="['fas', 'wrench']" />
          </template>
          全局变量
        </n-button>
        <n-button
          size="small"
          :type="advancedEdit.activePanel === PanelType.StrokeStyleReplace ? 'primary' : 'default'"
          @pointerdown="() => advancedEdit.setActivePanel(PanelType.StrokeStyleReplace)"
        >
          <template #icon>
            <font-awesome-icon :icon="['fas', 'wrench']" />
          </template>
          笔画风格替换
        </n-button>
        <!-- 条件筛选待开发，先隐藏入口（PanelType 与面板组件保留，开发完成后再放开） -->
        <n-button
          v-if="false"
          size="small"
          :type="advancedEdit.activePanel === PanelType.ConditionFilter ? 'primary' : 'default'"
          @pointerdown="() => advancedEdit.setActivePanel(PanelType.ConditionFilter)"
        >
          <template #icon>
            <font-awesome-icon :icon="['fas', 'wrench']" />
          </template>
          条件筛选
        </n-button>
        <n-button
          v-if="showShiYanTab"
          size="small"
          :type="advancedEdit.activePanel === PanelType.ShiYanStyleDesign ? 'primary' : 'default'"
          @pointerdown="() => advancedEdit.setActivePanel(PanelType.ShiYanStyleDesign)"
        >
          <template #icon>
            <font-awesome-icon :icon="['fas', 'wrench']" />
          </template>
          字玩实验黑体专属设计通道
        </n-button>
        <n-button
          v-if="showScriptTab"
          size="small"
          :type="advancedEdit.activePanel === PanelType.Script ? 'primary' : 'default'"
          @pointerdown="() => advancedEdit.setActivePanel(PanelType.Script)"
        >
          <template #icon>
            <font-awesome-icon :icon="['fas', 'wrench']" />
          </template>
          脚本
        </n-button>
      </div>
      <div class="to-list" @pointerdown="advancedEdit.exitToList">
        <font-awesome-icon class="to-list-icon" :icon="['fas', 'table-cells']" />
        <span class="to-list-label">字符列表</span>
      </div>
    </header>
    <main class="advanced-edit-panel-main">
      <GlobalParamsPanel v-if="advancedEdit.activePanel === PanelType.GlobalVariables" />
      <ConditionFilterPanel v-else-if="false && advancedEdit.activePanel === PanelType.ConditionFilter" />
      <ShiYanStylePanel v-else-if="showShiYanTab && advancedEdit.activePanel === PanelType.ShiYanStyleDesign" />
      <ScriptsPanel v-else-if="showScriptTab && advancedEdit.activePanel === PanelType.Script" />
      <StrokeStyleReplacePanel v-else-if="advancedEdit.activePanel === PanelType.StrokeStyleReplace" />
    </main>
  </div>
</template>

<style scoped>
.advanced-edit-panel {
  width: 100%;
  height: 100%;
}
.advanced-edit-panel-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  background-color: white;
  padding-left: 5px;
  flex-wrap: wrap;
  gap: 6px;
}
.title {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}
.to-list {
  margin: 5px;
  margin-left: auto;
  line-height: 40px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 100px;
  cursor: pointer;
  background-color: var(--primary-5);
  color: var(--primary-0);
}
.to-list:hover {
  background-color: var(--primary-4);
}
.to-list-icon {
  flex: 0 0 32px;
  text-align: center;
  color: var(--primary-0);
}
.to-list-label {
  color: var(--primary-0);
}
.advanced-edit-panel-main {
  width: 100%;
  height: calc(100% - 50px);
  background-color: white;
  overflow: hidden;
}
</style>
