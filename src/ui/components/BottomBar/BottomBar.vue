<template>
  <div class="bottom-bar">
    <div class="bottom-bar-row" v-if="editStatus === EditStatus.Edit || editStatus === EditStatus.Glyph">
      <!-- 钢笔路径编辑提示（钢笔创建/编辑模式下显示） -->
      <div v-if="penPathEditingActive" class="pen-edit-hint">
        <n-popover trigger="hover" placement="top" :show-arrow="true">
          <template #trigger>
            <span class="pen-edit-hint-trigger">
              <font-awesome-icon :icon="['fas', 'circle-question']" class="pen-edit-hint-icon" />
              <span class="pen-edit-hint-label">{{ t('panels.bottomBar.penEditHint.label') }}</span>
            </span>
          </template>
          <div class="pen-edit-hint-pop">
            <div class="pen-edit-hint-title">{{ t('panels.bottomBar.penEditHint.title') }}</div>
            <ul class="pen-edit-hint-list">
              <li>{{ t('panels.bottomBar.penEditHint.addAnchor') }}</li>
              <li>{{ t('panels.bottomBar.penEditHint.deleteAnchor') }}</li>
              <li>{{ t('panels.bottomBar.penEditHint.switchAnchor') }}</li>
              <li>{{ t('panels.bottomBar.penEditHint.cycleControl') }}</li>
              <li>{{ t('panels.bottomBar.penEditHint.movePoint') }}</li>
              <li>{{ t('panels.bottomBar.penEditHint.dragPoint') }}</li>
            </ul>
          </div>
        </n-popover>
      </div>
      <!-- 笔画组件（脚本组件）拖拽吸附提示：字符编辑中选中字形组件时显示 -->
      <div v-if="showGlyphSnapHint" class="pen-edit-hint">
        <n-popover trigger="hover" placement="top" :show-arrow="true">
          <template #trigger>
            <span class="pen-edit-hint-trigger">
              <font-awesome-icon :icon="['fas', 'circle-question']" class="pen-edit-hint-icon" />
              <span class="pen-edit-hint-label">{{ t('panels.bottomBar.glyphSnapHint.label') }}</span>
            </span>
          </template>
          <div class="pen-edit-hint-pop">
            <div class="pen-edit-hint-title">{{ t('panels.bottomBar.glyphSnapHint.title') }}</div>
            <ul class="pen-edit-hint-list">
              <li>{{ t('panels.bottomBar.glyphSnapHint.snap') }}</li>
              <li>{{ t('panels.bottomBar.glyphSnapHint.cancelSnap') }}</li>
            </ul>
          </div>
        </n-popover>
      </div>
      <span class="tools-wrapper">
        <!-- <span class="translate-wrapper">
          <div v-if="tool === 'translateMover'" class="translate-input-wrapper">
            <n-input
              v-model:value="translateText"
              class="translate-text"
              :disabled="true"
            />
            <n-button size="small" @click="resetTranslate" @pointerup="resetTranslate" class="reset-btn">{{ t('panels.bottomBar.reset') }}</n-button>
          </div>
          <font-awesome-icon
            v-else
            class="translate-btn"
            @click="onTranslate"
            @pointerup="onTranslate"
            icon="fa-regular fa-hand"
          />
          <font-awesome-icon
            v-if="tool === 'translateMover'"
            class="translate-edit-btn"
            @click="offTranslate"
            @pointerup="offTranslate"
            icon="fa-solid fa-hand"
          />
        </span> -->
        <span class="coords-wrapper">
          <n-input
            v-if="bottomBarTool === 'coordsViewer'"
            v-model:value="coordsText"
            class="coords-text"
            :disabled="true"
          >
            <template #prefix>
              {{ t('panels.bottomBar.coords') }}
            </template>
          </n-input>
          <font-awesome-icon
            v-else
            class="coords-btn"
            @click="onCoordsViewer"
            @pointerup="onCoordsViewer"
            icon="fa-solid fa-arrow-pointer"
          />
          <font-awesome-icon
            v-if="bottomBarTool === 'coordsViewer'"
            class="coords-edit-btn"
            @click="offCoordsViewer"
            @pointerup="offCoordsViewer"
            icon="fa-solid fa-arrow-pointer"
          />
        </span>
        <span class="zoom-settings-wrapper">
          <span class="zoom-out" @click="zoomEditOut" @pointerup="zoomEditOut">
            <font-awesome-icon :icon="['fas', 'magnifying-glass-minus']" />
          </span>
          <n-input-number
            class="zoom-value"
            :value="zoom"
            :min="0"
            :max="200"
            :step="1"
            size="tiny"
            @update:value="onZoomChange"
          >
            <template #suffix>%</template>
          </n-input-number>
          <span class="zoom-in" @click="zoomEditIn" @pointerup="zoomEditIn">
            <font-awesome-icon :icon="['fas', 'magnifying-glass-plus']" />
          </span>
        </span>
      </span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { NInput, NButton, NInputNumber, NPopover } from 'naive-ui'
import { useI18n } from 'vue-i18n'
import { computed } from 'vue'
import { useBottomBar } from './composables/useBottomBar'
import { EditStatus } from '@/core/types'
import { penPathEditingActive } from '@/features/tools/penEditStatus'
import { useCharacterStore } from '@/stores/character'

const { t } = useI18n()

const characterStore = useCharacterStore()

// 字符编辑中选中字形（脚本）组件时，在底部栏左侧展示拖拽吸附提示
const showGlyphSnapHint = computed(() => {
  if (editStatus.value !== EditStatus.Edit) return false
  if (penPathEditingActive.value) return false
  const selected = characterStore.selectedComponents
  return selected.some((c) => c.type === 'glyph')
})

const {
  editStatus,
  bottomBarTool,
  coordsText,
  // translateText, // translate 功能暂时注释
  zoom,
  // resetTranslate, // translate 功能暂时注释
  zoomEditOut,
  zoomEditIn,
  onZoomChange,
  // onTranslate, // translate 功能暂时注释
  // offTranslate, // translate 功能暂时注释
  onCoordsViewer,
  offCoordsViewer,
} = useBottomBar()
</script>

<style scoped>
.bottom-bar,
.bottom-bar-row {
  width: 100%;
  position: relative;
  z-index: 99;
  background-color: var(--surface-light);
}

.bottom-bar {
  border-top: 1px solid var(--border-light);
}

.bottom-bar-row {
  display: flex;
  align-items: center;
  min-height: 36px;
}

.pen-edit-hint {
  position: absolute;
  left: 5px;
  top: 0;
  bottom: 0;
  display: flex;
  align-items: center;
  z-index: 100;
}

.pen-edit-hint-trigger {
  display: flex;
  align-items: center;
  gap: 5px;
  line-height: 30px;
  cursor: help;
  color: var(--primary-0);
  font-size: 12px;
  padding: 0 4px;
  white-space: nowrap;
}

.pen-edit-hint-icon {
  font-size: 14px;
}

.pen-edit-hint-label {
  user-select: none;
}

.pen-edit-hint-pop {
  max-width: 360px;
  padding: 4px 2px;
}

.pen-edit-hint-title {
  font-size: 13px;
  font-weight: 600;
  margin-bottom: 8px;
  color: var(--light-1);
}

.pen-edit-hint-list {
  margin: 0;
  padding-left: 18px;
}

.pen-edit-hint-list li {
  font-size: 12px;
  line-height: 1.7;
  color: var(--light-2);
}

.tools-wrapper {
  position: absolute;
  right: 5px;
  display: flex;
  flex-direction: row;
  align-items: center;
}

.translate-wrapper {
  line-height: 30px;
  display: flex;
  align-items: center;
}

.translate-input-wrapper {
  display: flex;
  align-items: center;
  gap: 4px;
}

.reset-btn {
  flex-shrink: 0;
}

.translate-btn,
.translate-edit-btn {
  cursor: pointer;
  padding: 4px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.coords-wrapper {
  line-height: 30px;
  margin: 0 10px;
  display: flex;
  align-items: center;
}

.coords-btn,
.coords-edit-btn {
  cursor: pointer;
  padding: 4px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.coords-text {
  width: 160px;
}

.zoom-settings-wrapper {
  display: flex;
  flex-direction: row;
  width: 220px;
  margin-left: auto;
  align-items: center;
}

.zoom-out,
.zoom-in {
  flex: 0 0 36px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 4px;
}

.zoom-value,
.translate-text,
.coords-text {
  flex: auto;
  border-radius: 0;
  height: 20px;
  margin: 6px 0;
}

.zoom-value {
  min-width: 60px;
  flex: 1 1 auto;
}

.translate-text,
.coords-text {
  width: 120px;
  margin: 0 10px;
}
</style>

<style>
.tools-wrapper {
  --n-text-color: var(--primary-0) !important;
  color: var(--primary-0) !important;
  .n-input-number {
    border: none !important;
  }
  .n-input__border {
    border: var(--primary-0) 1px solid;
  }
  .n-button {
    width: 14px;
    height: 14px;
  }
  .n-input__input-el {
    font-size: 12px;
    height: 20px;
  }
}
</style>