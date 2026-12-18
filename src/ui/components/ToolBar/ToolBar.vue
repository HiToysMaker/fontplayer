<template>
  <div class="tool-bar">
    <div class="tool-bar-row">
      <!-- 工具图标区域 -->
      <div class="tool-icons">
        <!-- 选择工具 -->
        <n-tooltip trigger="hover" placement="bottom">
          <template #trigger>
            <n-icon
              v-show="editStatus === EditStatus.Edit || editStatus === EditStatus.Glyph"
              class="tool-icon"
              :class="{
                'selected': tool === 'select',
              }"
              @click="switchTool('select')"
              @pointerup="switchTool('select')"
              size="40">
              <font-awesome-icon
                icon="fa-solid fa-arrow-pointer"
              />
            </n-icon>
          </template>
          {{ t('panels.toolBar.select') }}
        </n-tooltip>

        <!-- 钢笔工具 -->
        <n-tooltip trigger="hover" placement="bottom">
          <template #trigger>
            <n-icon
              v-show="editStatus === EditStatus.Edit || editStatus === EditStatus.Glyph"
              class="tool-icon"
              :class="{
                'selected': tool === 'pen',
              }"
              @click="switchTool('pen')"
              @pointerup="switchTool('pen')"
              size="40">
              <font-awesome-icon
                icon="fa-solid fa-pen-nib"
              />
            </n-icon>
          </template>
          {{ t('panels.toolBar.pen') }}
        </n-tooltip>

        <!-- 椭圆工具 -->
        <n-tooltip trigger="hover" placement="bottom">
          <template #trigger>
            <n-icon
              v-show="editStatus === EditStatus.Edit || editStatus === EditStatus.Glyph"
              class="tool-icon"
              :class="{
                'selected': tool === 'ellipse',
              }"
              @click="switchTool('ellipse')"
              @pointerup="switchTool('ellipse')"
              size="40">
              <font-awesome-icon
                icon="fa-regular fa-circle"
              />
            </n-icon>
          </template>
          {{ t('panels.toolBar.ellipse') }}
        </n-tooltip>

        <!-- 矩形工具 -->
        <n-tooltip trigger="hover" placement="bottom">
          <template #trigger>
            <n-icon
              v-show="editStatus === EditStatus.Edit || editStatus === EditStatus.Glyph"
              class="tool-icon"
              :class="{
                'selected': tool === 'rectangle',
              }"
              @click="switchTool('rectangle')"
              @pointerup="switchTool('rectangle')"
              size="40">
              <font-awesome-icon
                icon="fa-regular fa-square"
              />
            </n-icon>
          </template>
          {{ t('panels.toolBar.rectangle') }}
        </n-tooltip>

        <!-- 多边形工具 -->
        <n-tooltip trigger="hover" placement="bottom">
          <template #trigger>
            <n-icon
              v-show="editStatus === EditStatus.Edit || editStatus === EditStatus.Glyph"
              class="tool-icon"
              :class="{
                'selected': tool === 'polygon',
              }"
              @click="switchTool('polygon')"
              @pointerup="switchTool('polygon')"
              size="40">
              <font-awesome-icon
                icon="fa-solid fa-draw-polygon"
              />
            </n-icon>
          </template>
          {{ t('panels.toolBar.polygon') }}
        </n-tooltip>

        <!-- 图片工具 - 仅在字符编辑模式显示 -->
        <n-tooltip trigger="hover" placement="bottom">
          <template #trigger>
            <n-icon
              v-show="editStatus === EditStatus.Edit || editStatus === EditStatus.Glyph"
              class="tool-icon"
              :class="{
                'selected': tool === 'picture',
              }"
              @click="switchTool('picture')"
              @pointerup="switchTool('picture')"
              size="40">
              <font-awesome-icon
                icon="fa-solid fa-image"
              />
            </n-icon>
          </template>
          {{ t('panels.toolBar.picture') }}
        </n-tooltip>

        <!-- 字形组件工具 - 在字符和字形编辑模式显示 -->
        <n-tooltip trigger="hover" placement="bottom">
          <template #trigger>
            <n-icon
              v-show="editStatus === EditStatus.Edit || editStatus === EditStatus.Glyph"
              class="tool-icon"
              :class="{
                'selected': tool === 'glyph' || dialogsStore.glyphComponentsDialogVisible,
              }"
              @click="openGlyphComponentsDialog"
              @pointerup="openGlyphComponentsDialog"
              size="40">
              <font-awesome-icon
                :icon="['fas', 'font']"
              />
            </n-icon>
          </template>
          {{ t('panels.toolBar.glyph') }}
        </n-tooltip>

        <!-- 代码编辑器 - 在字符和字形编辑模式显示；可变字形禁用 -->
        <n-tooltip v-if="editingGlyphHasVariables && editStatus === EditStatus.Glyph" trigger="hover" placement="bottom">
          <template #trigger>
            <n-icon class="tool-icon code-icon disabled" size="40">
              <font-awesome-icon :icon="['fas', 'terminal']" />
            </n-icon>
          </template>
          {{ t('panels.paramsPanel.variablesPanel.variableGlyphNoScript') }}
        </n-tooltip>
        <n-tooltip v-else-if="editStatus === EditStatus.Edit || editStatus === EditStatus.Glyph" trigger="hover" placement="bottom">
          <template #trigger>
            <n-icon class="tool-icon code-icon" size="40"
              @click="switchTool('code')"
              @pointerup="switchTool('code')">
              <font-awesome-icon
              :icon="['fas', 'terminal']"
              />
            </n-icon>
          </template>
          {{ t('panels.toolBar.code') }}
        </n-tooltip>

        <!-- 参数工具 - 仅在字形编辑模式显示 -->
        <n-tooltip trigger="hover" placement="bottom">
          <template #trigger>
            <n-icon
              v-show="editStatus === EditStatus.Glyph || (editStatus === EditStatus.Edit && characterStore.editingCharacter?.script)"
              class="tool-icon"
              :class="{
                'selected': tool === 'params',
              }"
              @click="switchTool('params')"
              @pointerup="switchTool('params')"
              size="40">
              <font-awesome-icon
                :icon="['fas', 'sliders']"
              />
            </n-icon>
          </template>
          {{ t('panels.toolBar.params') }}
        </n-tooltip>

        <!-- 网格工具 - 仅在字符编辑模式显示 -->
        <n-tooltip trigger="hover" placement="bottom">
          <template #trigger>
            <n-icon
              v-show="editStatus === EditStatus.Edit"
              class="tool-icon"
              :class="{
                'selected': tool === 'grid',
              }"
              size="40"
              @click="switchTool('grid')"
              @pointerup="switchTool('grid')">
              <font-awesome-icon
                :class="{
                  'selected': tool === 'grid',
                }"
                :icon="['fas', 'table-cells']"
              />
            </n-icon>
          </template>
          {{ t('panels.toolBar.grid') }}
        </n-tooltip>

        <!-- 度量工具 - 仅在字符编辑模式显示 -->
        <n-tooltip trigger="hover" placement="bottom">
          <template #trigger>
            <n-icon
              v-show="editStatus === EditStatus.Edit"
              class="tool-icon"
              :class="{
                'selected': tool === 'metrics',
              }"
              size="40"
              @click="switchTool('metrics')"
              @pointerup="switchTool('metrics')">
              <font-awesome-icon
                :class="{
                  'selected': tool === 'metrics',
                }"
                :icon="['fas', 'text-width']"
              />
            </n-icon>
          </template>
          {{ t('panels.toolBar.metrics') }}
        </n-tooltip>

        <!-- 布尔运算分隔线和按钮 -->
        <template v-if="editStatus === EditStatus.Edit || editStatus === EditStatus.Glyph">
          <div class="boolean-separator"></div>
          <n-tooltip trigger="hover" placement="bottom"><template #trigger>
            <n-icon class="tool-icon boolean-icon" size="24" @click="handleBooleanOp('union')" @pointerup="handleBooleanOp('union')">
              <ShapeUnion16Filled />
            </n-icon></template>{{ t('panels.toolBar.boolean.union') }}
          </n-tooltip>
          <n-tooltip trigger="hover" placement="bottom"><template #trigger>
            <n-icon class="tool-icon boolean-icon" size="24" @click="handleBooleanOp('intersect')" @pointerup="handleBooleanOp('intersect')">
              <ShapeIntersect16Filled />
            </n-icon></template>{{ t('panels.toolBar.boolean.intersect') }}
          </n-tooltip>
          <n-tooltip trigger="hover" placement="bottom"><template #trigger>
            <n-icon class="tool-icon boolean-icon" size="24" @click="handleBooleanOp('subtract')" @pointerup="handleBooleanOp('subtract')">
              <ShapeSubtract16Filled />
            </n-icon></template>{{ t('panels.toolBar.boolean.subtract') }}
          </n-tooltip>
          <n-tooltip trigger="hover" placement="bottom"><template #trigger>
            <n-icon
              class="tool-icon boolean-icon"
              :class="{ 'selected': smoothConnectStore.active }"
              size="24"
              @click="handleSmoothConnectToggle"
              @pointerup="handleSmoothConnectToggle">
              <font-awesome-icon icon="fa-solid fa-bezier-curve" />
            </n-icon></template>{{ t('panels.toolBar.smoothConnect') }}
          </n-tooltip>
        </template>

        <!-- 高级编辑 + 信息按钮 - 仅在字符编辑模式显示，共用一个分隔（信息为 toggle，不抢占当前工具） -->
        <template v-if="editStatus === EditStatus.Edit">
          <div class="boolean-separator"></div>
          <n-tooltip trigger="hover" placement="bottom">
            <template #trigger>
              <n-icon
                class="tool-icon"
                :class="{ 'selected': editorStore.advancedEditPanelVisible }"
                size="40"
                @click="handleAdvancedEditToggle"
                @pointerup="handleAdvancedEditToggle">
                <font-awesome-icon :icon="['fas', 'gears']" />
              </n-icon>
            </template>
            {{ t('panels.toolBar.advancedEdit') }}
          </n-tooltip>
          <n-tooltip trigger="hover" placement="bottom">
            <template #trigger>
              <n-icon
                class="tool-icon"
                :class="{ 'selected': editorStore.infoPanelVisible }"
                size="40"
                @click="handleInfoToggle"
                @pointerup="handleInfoToggle">
                <font-awesome-icon :icon="['fas', 'circle-info']" />
              </n-icon>
            </template>
            {{ t('panels.toolBar.info') }}
          </n-tooltip>
        </template>

        <!-- 骨架提取按钮 - 仅在字符编辑模式且 DEV 环境显示 (生产环境隐藏) -->
        <template v-if="editStatus === EditStatus.Edit && isDev">
          <div class="boolean-separator"></div>
          <n-tooltip trigger="hover" placement="bottom">
            <template #trigger>
              <n-icon
                class="tool-icon"
                :class="{ 'selected': tool === 'skeleton' }"
                size="40"
                @click="switchTool('skeleton')"
                @pointerup="switchTool('skeleton')">
                <font-awesome-icon :icon="['fas', 'cubes']" />
              </n-icon>
            </template>
            {{ t('panels.skeletonPanel.title') }}
          </n-tooltip>
        </template>
      </div>

      <!-- 返回字符列表按钮（英文文案较长时按内容放宽，中文保持固定宽度） -->
      <div class="to-list" :class="{ 'to-list-en': locale === 'en' }" @click="handleToList" @pointerup="handleToList">
        <font-awesome-icon class="to-list-icon" :icon="['fas', 'table-cells']" />
        <span class="to-list-label">{{ t('panels.toolBar.characterList') }}</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { NIcon, NTooltip, useDialog } from 'naive-ui'
import { useEditorStore } from '@/stores/editor'
import { useToolStore } from '@/stores/tool'
import { useDialogsStore } from '@/stores/dialogs'
import { useGlyphStore } from '@/stores/glyph'
import { useCharacterStore } from '@/stores/character'
import { useProjectStore } from '@/stores/project'
import { useSmoothConnectStore } from '@/stores/smoothConnect'
import { EditStatus } from '@/core/types'
import { isTauri } from '@/utils/env'
// 深路径按需导入：@vicons/fluent 桶导入会把整个图标库打进 vite deps 预构建（约 12MB），
// 拖慢 dev 首次加载；改为单图标模块导入，预构建产物仅含用到的 3 个图标
import ShapeUnion16Filled from '@vicons/fluent/es/ShapeUnion16Filled'
import ShapeIntersect16Filled from '@vicons/fluent/es/ShapeIntersect16Filled'
import ShapeSubtract16Filled from '@vicons/fluent/es/ShapeSubtract16Filled'
import { genPictureComponent } from '@/features/tools/picture'
import { createDebouncedHandler } from '@/utils/debounce-click'
import { markToListNavigation } from '@/utils/listNavGuard'
import { confirmLeaveGlyphEditIfDirty } from '@/stores/editorConstantsSession'
import { type BooleanOp } from '@/features/editor/services/BooleanOperationService'
import {
  openProgrammingWindow,
  setupProgrammingWindowBridge,
} from '@/features/programming/programmingWindowBridge'

// DEV 环境标志: 生产环境隐藏骨架提取按钮及其分隔线
const isDev = import.meta.env.DEV

const { t, locale } = useI18n()
const dialog = useDialog()

const editorStore = useEditorStore()
const toolStore = useToolStore()
const dialogsStore = useDialogsStore()
const glyphStore = useGlyphStore()
const characterStore = useCharacterStore()
const projectStore = useProjectStore()
const smoothConnectStore = useSmoothConnectStore()

const editStatus = computed(() => editorStore.editStatus)
const tool = computed(() => toolStore.tool)

const editingGlyphHasVariables = computed(() => {
  const g = glyphStore.editingGlyph
  return !!(g?.variables && Array.isArray(g.variables) && g.variables.length > 0)
})

const _openGlyphComponentsDialog = () => {
  dialogsStore.openGlyphComponentsDialog()
}
const openGlyphComponentsDialog = createDebouncedHandler(
  _openGlyphComponentsDialog,
  'ToolBar.openGlyphComponentsDialog',
)

// 切换工具
const _switchTool = async (toolName: string) => {
  if (import.meta.env.DEV) {
    console.log('[ToolBar] switchTool:', toolName)
  }
  if (toolName === 'code') {
    void openProgrammingWindow()
    return
  }
  if (toolName === 'picture') {
    await handlePictureTool()
    return
  }
  toolStore.setTool(toolName)
  // 工具切换逻辑在 Editor 中通过 watch toolStore.tool 实现
}

const handlePictureTool = async () => {
  const file = projectStore.selectedFile
  if (!file) return
  const maxWidth = file.width
  const maxHeight = file.height

  let dataUrl: string | null = null

  if (isTauri()) {
    const { open } = await import('@tauri-apps/plugin-dialog')
    const { readFile } = await import('@tauri-apps/plugin-fs')
    const picked = await open({
      multiple: false,
      filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'bmp'] }],
    })
    if (!picked) return
    const filePath =
      typeof picked === 'string'
        ? picked
        : Array.isArray(picked)
          ? picked[0] ?? null
          : (picked as { path?: string }).path ?? null
    if (!filePath) return
    const bytes = await readFile(filePath)
    const lower = filePath.toLowerCase()
    const ext = lower.endsWith('.png') ? 'png' : lower.endsWith('.bmp') ? 'bmp' : 'jpeg'
    let binary = ''
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]!)
    }
    dataUrl = `data:image/${ext};base64,${btoa(binary)}`
  } else {
    dataUrl = await new Promise<string | null>((resolve) => {
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = 'image/jpeg,image/png,image/bmp'
      input.style.display = 'none'
      const cleanup = () => {
        if (input.parentNode) document.body.removeChild(input)
      }
      input.onchange = () => {
        const f = input.files?.[0]
        if (!f) {
          cleanup()
          resolve(null)
          return
        }
        const reader = new FileReader()
        reader.onload = () => {
          cleanup()
          resolve(reader.result as string)
        }
        reader.onerror = () => {
          cleanup()
          resolve(null)
        }
        reader.readAsDataURL(f)
      }
      document.body.appendChild(input)
      input.click()
    })
  }

  if (!dataUrl) return

  try {
    const component = await genPictureComponent(dataUrl, maxWidth, maxHeight)
    if (editorStore.editStatus === EditStatus.Edit) {
      characterStore.addComponent(component)
    } else if (editorStore.editStatus === EditStatus.Glyph) {
      glyphStore.addComponent(component as any)
    }
  } catch (e) {
    console.error('[ToolBar] Failed to generate picture component:', e)
  }
}
const switchTool = createDebouncedHandler(_switchTool, 'ToolBar.switchTool', (args) => args[0])

// ---- 信息面板：toggle 展示，不改变当前工具（拖拽编辑不受影响） ----
const _handleInfoToggle = () => {
  editorStore.toggleInfoPanel()
}
const handleInfoToggle = createDebouncedHandler(_handleInfoToggle, 'ToolBar.infoToggle')

// ---- 高级编辑面板：与信息面板同机制，toggle 展示，不改变当前工具 ----
const _handleAdvancedEditToggle = () => {
  editorStore.toggleAdvancedEditPanel()
}
const handleAdvancedEditToggle = createDebouncedHandler(_handleAdvancedEditToggle, 'ToolBar.advancedEditToggle')

// ---- 布尔运算：通过 window 事件触发，由 EditorSidebar 统一处理 ----
const _handleBooleanOp = (op: BooleanOp) => {
  window.dispatchEvent(new CustomEvent('editor-component-boolean', { detail: { operation: op } }))
}
const handleBooleanOp = createDebouncedHandler(_handleBooleanOp, 'ToolBar.booleanOp', (args: any) => args[0])

// ---- 平滑连接工具：切换激活态（点击进入，再点退出），右侧面板展示选项 ----
const _handleSmoothConnectToggle = () => {
  if (smoothConnectStore.active) {
    smoothConnectStore.deactivate()
    // 退出后回到选择工具
    if (toolStore.tool === 'smooth-connect') toolStore.setTool('select')
  } else {
    toolStore.setTool('smooth-connect')
    smoothConnectStore.activate()
  }
}
const handleSmoothConnectToggle = createDebouncedHandler(_handleSmoothConnectToggle, 'ToolBar.smoothConnectToggle')

let cleanupProgrammingBridge: (() => void) | null = null
onMounted(async () => {
  cleanupProgrammingBridge = await setupProgrammingWindowBridge()
})
onUnmounted(() => {
  cleanupProgrammingBridge?.()
  cleanupProgrammingBridge = null
})

// 返回列表
const _handleToList = async () => {
  if (
    editorStore.editStatus === EditStatus.Edit ||
    editorStore.editStatus === EditStatus.Glyph
  ) {
    const ok = await confirmLeaveGlyphEditIfDirty({ dialog, t })
    if (!ok) return
  }

  // 返回到之前保存的列表状态，如果没有则返回到字符列表
  const targetStatus = editorStore.prevStatus || EditStatus.CharacterList

  if (import.meta.env.DEV) {
    console.log(`[ToolBar] handleToList: current=${editorStore.editStatus}, prevStatus=${targetStatus}`)
  }

  // 确保返回到的是列表状态
  if (
    targetStatus === EditStatus.CharacterList ||
    targetStatus === EditStatus.StrokeGlyphList ||
    targetStatus === EditStatus.RadicalGlyphList ||
    targetStatus === EditStatus.CompGlyphList ||
    targetStatus === EditStatus.GlyphList
  ) {
    editorStore.setEditStatus(targetStatus)
  } else {
    // 如果 prevStatus 不是列表状态，默认返回到字符列表
    if (import.meta.env.DEV) {
      console.warn(`[ToolBar] prevStatus is not a list status: ${targetStatus}, defaulting to CharacterList`)
    }
    editorStore.setEditStatus(EditStatus.CharacterList)
  }

  // 防误触：跳回列表后鼠标正落在文件条语言切换按钮上，10 秒内屏蔽语言切换点击
  markToListNavigation()
}
const handleToList = createDebouncedHandler(_handleToList, 'ToolBar.handleToList')
</script>

<style scoped>
.tool-bar {
  width: 100%;
  height: 100%;
}

.tool-bar-row {
  width: 100%;
  height: 100%;
  background-color: var(--surface-light);
  border-bottom: 1px solid var(--border-light);
  display: flex;
  align-items: center;
  flex-direction: row;
}

.tool-icons {
  flex: 1;
  display: flex;
  align-items: center;
}

.tool-icon {
  width: 40px;
  height: 40px;
  cursor: pointer;
  margin: 4px 0 4px 4px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  transition: background-color 0.15s ease, color 0.15s ease;
  color: var(--primary-0);
}

.tool-icon:not(.code-icon):not(.selected):hover {
  background-color: var(--primary-5);
}

.tool-icon.code-icon:hover {
  background-color: var(--dark-4);
}

.tool-icon.selected {
  background-color: var(--primary-0);
  color: var(--primary-5);
}

/* 选中后再 hover：保持墨蓝系，避免浅色底 + 浅色图标看不清 */
.tool-icon.selected:hover {
  background-color: var(--primary-1);
  color: var(--primary-5);
}

.code-icon {
  width: 40px;
  height: 40px;
  cursor: pointer;
  margin: 4px 0 4px 4px;
  background-color: var(--dark-2);
  color: var(--light-0);
  border-radius: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.code-icon.disabled {
  cursor: not-allowed;
  opacity: 0.4;
  pointer-events: none;
}

/* 与 AdvancedEditPanel 右上角「字符列表」按钮一致（去掉过大 icon 字号与 label flex 撑开） */
.to-list {
  margin: 5px;
  margin-left: auto;
  line-height: 40px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 100px;
  /* 图标字形内部自带左侧留白，视觉上左边空隙大于右边；
     固定宽度内压缩右 padding 使「图标+文本」整体左移约 4px（不依赖文案长度） */
  padding-right: 8px;
  color: var(--primary-5);
  cursor: pointer;
  background-color: var(--primary-0);
  border-radius: 6px;
  transition: background-color 0.15s ease;
}

.to-list:hover {
  background-color: var(--primary-1);
}

/* 英文文案较长：按内容放宽宽度、不换行；中文保持上方固定 100px */
.to-list.to-list-en {
  flex: 0 0 auto;
  padding: 0 16px;
}

.to-list.to-list-en .to-list-label {
  white-space: nowrap;
}

.to-list-icon {
  flex: 0 0 32px;
  text-align: center;
  color: var(--primary-5);
}

.to-list-label { color: var(--primary-5); }
.boolean-separator { width: 1px; height: 28px; background: var(--border-light); margin: 4px 8px; flex-shrink: 0; }
.boolean-icon { cursor: pointer; opacity: 0.65; }
.boolean-icon:hover { opacity: 1; }
</style>
