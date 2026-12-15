<template>
  <div class="side-bar" :style="menuSizeStyle">
    <div ref="menuElRef" class="side-bar-menu">
      <div
        v-for="menu in displayMenuList"
        :key="menu.key"
        class="menu-item-wrapper"
        @mouseenter="handleMenuEnter(menu.key)"
        @mouseleave="handleMenuLeave(menu.key)"
      >
        <div 
          class="menu-icon-item"
          :class="{ 'is-hovered': hoveredMenu === menu.key }"
        >
          <div class="menu-icon-item-icon">
            <font-awesome-icon :icon="web_menu_icons[menu.key]" />
          </div>
          <div class="menu-icon-item-label">{{ menu.label }}</div>
        </div>
        
        <!-- 弹出菜单 -->
        <div
          v-if="hoveredMenu === menu.key && menu.submenu && menu.submenu.length > 0"
          class="menu-dropdown"
          :style="dropdownStyle"
          @mouseenter="handleMenuEnter(menu.key)"
          @mouseleave="handleMenuLeave(menu.key)"
        >
          <div
            v-for="subMenu in menu.submenu"
            :key="subMenu.key"
            class="menu-dropdown-item"
            :class="{ 
              'has-children': subMenu.submenu && subMenu.submenu.length > 0,
              'menu-item-disabled': subMenu.disabled 
            }"
            @mouseenter="handleSubMenuEnter(subMenu.key)"
            @mouseleave="handleSubMenuLeave(subMenu.key)"
            @click="!subMenu.disabled && handleMenuSelect(subMenu.key)"
            @pointerup="!subMenu.disabled && handleMenuSelect(subMenu.key)"
          >
            <span>{{ subMenu.label }}</span>
            <!-- 嵌套子菜单 -->
            <div
              v-if="hoveredSubMenu === subMenu.key && subMenu.submenu && subMenu.submenu.length > 0"
              class="menu-dropdown-nested"
              :style="nestedDropdownStyle"
              @mouseenter="handleSubMenuEnter(subMenu.key)"
              @mouseleave="handleSubMenuLeave(subMenu.key)"
            >
              <div
                v-for="subSubMenu in subMenu.submenu"
                :key="subSubMenu.key"
                class="menu-dropdown-item"
                @click.stop="handleMenuSelect(subSubMenu.key)"
                @pointerup.stop="handleMenuSelect(subSubMenu.key)"
              >
                {{ subSubMenu.label }}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
    
    <NewProjectDialog
      v-model:show="showNewProjectDialog"
      @confirm="handleProjectCreated"
    />
    <AddCharacterDialog v-model:show="showAddCharacterDialog" />
    <AddIconDialog v-model:show="showAddIconDialog" />
    <AddGlyphDialog
      v-model:show="showAddGlyphDialog"
      :category="addGlyphCategory"
    />
    <GlyphComponentsDialog v-model:show="showGlyphComponentsDialog" />
    <RandomStrokeDialog v-model:show="showRandomStrokeDialog" />
    <RandomCharDialog v-model:show="showRandomCharDialog" />
    <FontSettingsDialog
      v-model:show="showFontSettingsDialog"
      @open-more="handleFontSettingsOpenMore"
    />
    <FontSettingsMoreDialog v-model:show="showFontSettingsMoreDialog" />
    <PreferenceSettingsDialog v-model:show="showPreferenceSettingsDialog" />
    <LanguageSettingsDialog v-model:show="showLanguageSettingsDialog" />
    <SaveCharPngsDialog v-if="isDev" v-model:show="showSaveCharPngsDialog" :total="saveCharPngsTotal" @confirm="onSaveCharPngsConfirm" />
    <StrokeTrainingDataDialog v-if="isDev" v-model:show="showStrokeTrainingDataDialog" />
    <ExportFontDialog />
    <ExportVarFontDialog />
    <ExportColorFontDialog />
  </div>
</template>

<script setup lang="ts">
import {defineAsyncComponent, ref, computed, onMounted, onUnmounted, watch, nextTick, type Ref} from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useMessage, useDialog } from 'naive-ui'
import { fileHandler } from '@/features/editor/menus/FileHandler'
import { useProjectStore } from '@/stores/project'
import { useEditorStore } from '@/stores/editor'
import { useCharacterStore } from '@/stores/character'
import { useGlyphStore } from '@/stores/glyph'
import { EditStatus } from '@/core/types'
import { ImportExportSvgService } from '@/features/editor/services/ImportExportSvgService'
import { formatContainerGlyphComponents } from '@/features/editor/services/FormatGlyphService'
import { genUUID } from '@/utils/uuid'
import { applyBooleanOperation, type BooleanOp } from '@/features/editor/services/BooleanOperationService'
import type { IComponent } from '@/core/types'
import { isTauri } from '@/utils/env'
import NewProjectDialog from '@/ui/dialogs/NewProjectDialog.vue'
import AddCharacterDialog from '@/ui/dialogs/AddCharacterDialog.vue'
import AddIconDialog from '@/ui/dialogs/AddIconDialog.vue'
import AddGlyphDialog from '@/ui/dialogs/AddGlyphDialog.vue'
import GlyphComponentsDialog from '@/ui/dialogs/GlyphComponentsDialog.vue'
import FontSettingsDialog from '@/ui/dialogs/FontSettingsDialog.vue'
import FontSettingsMoreDialog from '@/ui/dialogs/FontSettingsMoreDialog.vue'
import PreferenceSettingsDialog from '@/ui/dialogs/PreferenceSettingsDialog.vue'
import LanguageSettingsDialog from '@/ui/dialogs/LanguageSettingsDialog.vue'
import SaveCharPngsDialog from '@/ui/dialogs/SaveCharPngsDialog.vue'
import StrokeTrainingDataDialog from '@/ui/dialogs/StrokeTrainingDataDialog.vue'
import ExportFontDialog from '@/ui/dialogs/ExportFontDialog.vue'
import ExportVarFontDialog from '@/ui/dialogs/ExportVarFontDialog.vue'
import ExportColorFontDialog from '@/ui/dialogs/ExportColorFontDialog.vue'
import { getWebMenu, traverse_web_menu } from '@/features/editor/menus/web_menus'
import { computeSidebarFit, type SidebarFitResult } from '@/features/editor/menus/sidebarFit'
import { templateHandlers } from '@/features/editor/menus/templatesHandlers'
import { createDebouncedHandler } from '@/utils/debounce-click'
import { createMenuHandlers, createDisabledRules } from '@/features/editor/menus/menuHandlers'
import type { MenuHandlerContext } from '@/features/editor/menus/menuHandlerTypes'
import { useDialogsStore } from '@/stores/dialogs'
import { saveCharPngsCount, saveCharPngsTotal } from '@/stores/saveCharPngs'
// AI 生成对话框按需加载：onnxruntime（约 3MB 含 wasm）只在该对话框首次打开时加载，
// 避免拖慢应用启动；网页版隐藏了 AI 入口，完全不会加载
const RandomStrokeDialog = defineAsyncComponent(() => import('@/ui/dialogs/RandomStrokeDialog.vue'))
const RandomCharDialog = defineAsyncComponent(() => import('@/ui/dialogs/RandomCharDialog.vue'))

const { t } = useI18n()
const message = useMessage()
const dialog = useDialog()
const isDev = import.meta.env.DEV
const router = useRouter()
const projectStore = useProjectStore()
const editorStore = useEditorStore()
const showNewProjectDialog = ref(false)
const showAddCharacterDialog = ref(false)
const showRandomStrokeDialog = ref(false)
const showRandomCharDialog = ref(false)
const showAddIconDialog = ref(false)
const showAddGlyphDialog = ref(false)
const addGlyphCategory = ref<'glyphs' | 'stroke_glyphs' | 'radical_glyphs' | 'comp_glyphs'>('glyphs')
const dialogsStore = useDialogsStore()
const showSaveCharPngsDialog = ref(false)
const showStrokeTrainingDataDialog = ref(false)
const onSaveCharPngsConfirm = () => {
	  window.dispatchEvent(new CustomEvent('save-char-pngs-count', { detail: saveCharPngsCount.value }))
	}
const showGlyphComponentsDialog = computed({
  get: () => dialogsStore.glyphComponentsDialogVisible,
  set: (v: boolean) => {
    if (v) dialogsStore.openGlyphComponentsDialog()
    else dialogsStore.closeGlyphComponentsDialog()
  },
})
const showFontSettingsDialog = ref(false)
const showFontSettingsMoreDialog = ref(false)
const showPreferenceSettingsDialog = ref(false)
const showLanguageSettingsDialog = ref(false)
const hoveredMenu = ref<string | null>(null)
const hoveredSubMenu = ref<string | null>(null)
let menuLeaveTimer: number | null = null
let subMenuLeaveTimer: number | null = null

const dropdownStyle = ref<Record<string, string>>({})
const nestedDropdownStyle = ref<Record<string, string>>({})

/**
 * 弹层 fixed 定位：锚在触发项右缘（原 CSS left:80px 相对 60px 宽 wrapper，即右缘外 20px），
 * 超出视口底部时向上平移；fixed 脱离侧栏 overflow:hidden 的裁剪（祖先链无 transform/filter）。
 */
function adjustDropdown(
  el: HTMLElement,
  wrapperSelector: string,
  styleRef: Ref<Record<string, string>>,
  rightGap = 20,
) {
  const wrapper = el.closest(wrapperSelector) as HTMLElement | null
  if (!wrapper) return
  const wrapperRect = wrapper.getBoundingClientRect()
  const dropdownHeight = el.offsetHeight
  const viewportHeight = window.innerHeight

  let top = wrapperRect.top
  const bottom = top + dropdownHeight
  if (bottom > viewportHeight) {
    top = Math.max(0, top - Math.min(bottom - viewportHeight, top))
  }

  const style: Record<string, string> = {
    left: `${wrapperRect.right + rightGap}px`,
    top: `${top}px`,
  }
  if (dropdownHeight > viewportHeight) {
    style.maxHeight = `${viewportHeight}px`
    style.overflowY = 'auto'
  }
  styleRef.value = style
}

watch(hoveredMenu, async (newVal) => {
  dropdownStyle.value = {}
  if (newVal) {
    await nextTick()
    const el = document.querySelector('.menu-dropdown') as HTMLElement | null
    if (el) adjustDropdown(el, '.menu-item-wrapper', dropdownStyle)
  }
})

watch(hoveredSubMenu, async (newVal) => {
  nestedDropdownStyle.value = {}
  if (newVal) {
    await nextTick()
    const el = document.querySelector('.menu-dropdown-nested') as HTMLElement | null
    if (el) adjustDropdown(el, '.menu-dropdown-item.has-children', nestedDropdownStyle, 0)
  }
})

// 图标映射（FontAwesome）
const web_menu_icons: Record<string, any> = {
  'file': ['fas', 'file'],
  'edit': ['fas', 'pencil'],
  'import': ['fas', 'upload'],
  'export': ['fas', 'download'],
  'character': ['fas', 'ticket'],
  'settings': ['fas', 'gear'],
  'templates': ['fas', 'list'],
  'tools': ['fas', 'wrench'],
  'effects': ['fas', 'bolt'],
  'applications': ['fas', 'shapes'],
  'test': ['fas', 'flask'],
  'more': ['fas', 'ellipsis-vertical'],
}

// 菜单处理器与禁用规则（由统一的 handlers 模块提供）
const characterStore = useCharacterStore()
const glyphStore = useGlyphStore()

const handlerContext: MenuHandlerContext = {
  projectStore,
  editorStore,
  characterStore,
  glyphStore,
  message,
  dialog,
  t,
  router,
  fileHandler,
  ImportExportSvgService,
  formatContainerGlyphComponents,
  templateHandlers,
}

const web_handlers = createMenuHandlers(handlerContext)
const web_disabled = createDisabledRules({ editorStore, projectStore })

// 获取菜单列表（带禁用状态）
const menuList = computed(() => {
  try {
    const web_menu = getWebMenu()
    const menus = traverse_web_menu(web_handlers, web_menu)
    // 为每个菜单项添加禁用状态
    return menus.map(menu => ({
      ...menu,
      submenu: menu.submenu?.map(subMenu => ({
        ...subMenu,
        disabled: web_disabled[subMenu.key] ? !web_disabled[subMenu.key]() : false,
      })),
    }))
  } catch (error) {
    console.error('Error loading menu:', error)
    return []
  }
})
// ── 侧栏自适应高度 ──────────────────────────────
// 实测侧栏可用高度（ResizeObserver），连续缩放菜单项尺寸；
// 低于 36px 下限时把低频项收进「更多」分组；超出部分由 overflow:hidden 隐藏（不滚动）。
const COLLAPSED_GROUP_KEYS = new Set(['import', 'export', 'settings', 'test'])

const menuElRef = ref<HTMLElement | null>(null)
// 初始值也按实际菜单项数量计算（生产环境无「测试」项，共 10 项；DEV 11 项），
// 避免首帧按默认 11 项渲染、挂载后跳动
const initialMovedCount = menuList.value.filter((m) => COLLAPSED_GROUP_KEYS.has(m.key)).length
const sidebarFit = ref<SidebarFitResult>(
  computeSidebarFit(665, menuList.value.length, menuList.value.length - initialMovedCount + 1),
)

const menuSizeStyle = computed(() => {
  const f = sidebarFit.value
  return {
    '--mi-h': `${f.itemHeight}px`,
    '--mi-gap': `${f.gap}px`,
    '--mi-icon': `${f.iconSize}px`,
    '--mi-font': `${f.labelSize}px`,
    '--mi-lh': `${f.labelLineHeight}px`,
    '--mi-radius': `${f.radius}px`,
    '--mi-pad': `${f.itemPadY}px`,
  } as Record<string, string>
})

/** 折叠模式下：高频项直排，低频项收进「更多」（子菜单即原顶级菜单，嵌套弹层逻辑复用） */
const displayMenuList = computed(() => {
  const menus = menuList.value
  if (!sidebarFit.value.collapsed) return menus
  const moved = menus.filter((m) => COLLAPSED_GROUP_KEYS.has(m.key))
  if (moved.length === 0) return menus
  const mains = menus.filter((m) => !COLLAPSED_GROUP_KEYS.has(m.key))
  return [...mains, { key: 'more', label: t('menus.more'), submenu: moved }]
})

let sidebarFitObserver: ResizeObserver | null = null
const updateSidebarFit = () => {
  const el = menuElRef.value
  if (!el) return
  const fullCount = menuList.value.length
  const movedCount = menuList.value.filter((m) => COLLAPSED_GROUP_KEYS.has(m.key)).length
  sidebarFit.value = computeSidebarFit(el.clientHeight, fullCount, fullCount - movedCount + 1)
}

const handleMenuEnter = (key: string) => {
  if (menuLeaveTimer) {
    clearTimeout(menuLeaveTimer)
    menuLeaveTimer = null
  }
  hoveredMenu.value = key
}

const handleMenuLeave = (key: string) => {
  menuLeaveTimer = window.setTimeout(() => {
    if (hoveredMenu.value === key) {
      hoveredMenu.value = null
      hoveredSubMenu.value = null
    }
  }, 200)
}

const handleSubMenuEnter = (key: string) => {
  if (subMenuLeaveTimer) {
    clearTimeout(subMenuLeaveTimer)
    subMenuLeaveTimer = null
  }
  hoveredSubMenu.value = key
}

const handleSubMenuLeave = (key: string) => {
  subMenuLeaveTimer = window.setTimeout(() => {
    if (hoveredSubMenu.value === key) {
      hoveredSubMenu.value = null
    }
  }, 200)
}

const _handleMenuSelect = async (key: string) => {
  // 分组项（含子菜单，如折叠模式「更多」里的导入/导出）只靠 hover 展开，点击不触发也不关闭
  const hasChildren = displayMenuList.value.some((m) => m.key === key && m.submenu && m.submenu.length > 0)
  if (hasChildren) return
  if (web_handlers[key]) {
    await web_handlers[key]()
  }
  hoveredMenu.value = null
  hoveredSubMenu.value = null
}

// 使用防重复调用包装，避免 click 和 pointerup 同时触发时重复调用
const handleMenuSelect = createDebouncedHandler(_handleMenuSelect, 'EditorSidebar.menuSelect', (args) => args[0])

// 监听 Tauri / 全局事件（新建工程、添加字符、添加图标）
const handleShowNewProjectDialog = () => {
  showNewProjectDialog.value = true
}

const handleShowAddCharacterDialog = () => {
  showAddCharacterDialog.value = true
}

const handleShowRandomStrokeDialog = () => {
  showRandomStrokeDialog.value = true
}

const handleShowRandomCharDialog = () => {
  showRandomCharDialog.value = true
}

const handleShowAddIconDialog = () => {
  showAddIconDialog.value = true
}

const handleShowAddGlyphDialog = (event?: Event) => {
  const customEvent = event as CustomEvent<{ glyphType?: string }> | undefined
  const glyphType = customEvent?.detail?.glyphType || 'glyphs'
  addGlyphCategory.value = glyphType as typeof addGlyphCategory.value
  showAddGlyphDialog.value = true
}

// 监听警告消息事件
const handleShowWarningMessage = (event: Event) => {
  const customEvent = event as CustomEvent<{ message: string }>
  if (customEvent.detail?.message) {
    message.warning(customEvent.detail.message)
  }
}

// 监听删除事件（仍沿用 tools handler，通过菜单 handlers 触发）
const handleEditorDelete = () => {
  web_handlers['delete'] && web_handlers['delete']()
}

const handleEditorRemoveOverlap = () => {
  web_handlers['remove_overlap']?.()
}

const opLabels: Record<string, string> = { union: '并集', intersect: '交集', subtract: '差集' }
const _handleEditorBooleanOperation = (event: Event) => {
  const op = (event as CustomEvent<{ operation: BooleanOp }>).detail?.operation
  if (!op) return
  const isEdit = editorStore.editStatus === EditStatus.Edit
  const selectedUUIDs = isEdit ? characterStore.selectedComponentsUUIDs : (glyphStore as any).selectedComponentsUUIDs
  if (!selectedUUIDs?.length || selectedUUIDs.length < 2) return
  const ordered = isEdit
    ? (characterStore as any).orderedListWithItemsForCurrentCharacterFile
    : (glyphStore as any).orderedListWithItemsForCurrentGlyph
  if (!ordered) return
  const selectedComponents = ordered.filter((c: any) => selectedUUIDs.includes(c.uuid))
  if (selectedComponents.length < 2) return

  dialog.warning({
    title: `确认${opLabels[op]}`,
    content: '布尔计算会删除原组件并生成一个新的钢笔组件，如果原组件包含脚本字形组件会对其进行格式化，确定执行？',
    positiveText: '确定',
    negativeText: '取消',
    onPositiveClick: async () => {
      const results = applyBooleanOperation(selectedComponents, op, genUUID)
      if (!results.length) return
      for (const c of selectedComponents) {
        if (isEdit) characterStore.removeComponent(c.uuid)
        else glyphStore.removeComponent(c.uuid)
      }
      for (const r of results) {
        if (isEdit) characterStore.addComponent(r)
        else glyphStore.addComponent(r as any)
      }
    },
  })
}
const handleEditorBooleanOperation = createDebouncedHandler(_handleEditorBooleanOperation, 'EditorSidebar.booleanOp')

const handleExportMetricsRefNative = async () => {
  web_handlers['export-metrics-ref']?.()
}

const handleExportJpegNative = async () => {
  web_handlers['export-jpeg']?.()
}

const handleExportPngNative = async () => {
  web_handlers['export-png']?.()
}

const handleExportSvgNative = async () => {
  web_handlers['export-svg']?.()
}

const handleExportFontNative = () => {
  // 原生菜单导出与侧边栏一致：打开导出设置对话框（轮廓存储方式 + 去除重叠等选项）
  const file = projectStore.selectedFile
  if (!file) {
    message.warning(t('dialogs.exportFontDialog.needProject'))
    return
  }
  dialogsStore.openExportFontDialog()
}

const handleExportVarFontNative = () => {
  const file = projectStore.selectedFile
  if (!file) {
    message.warning(t('dialogs.exportVarFontDialog.needProject'))
    return
  }
  if (!file.constants?.length) {
    message.warning(t('dialogs.exportVarFontDialog.needConstants'))
    return
  }
  dialogsStore.openExportVarFontDialog()
}

const handleExportColorFontNative = () => {
  if (!projectStore.selectedFile) {
    message.warning(t('dialogs.exportColorFontDialog.needProject'))
    return
  }
  dialogsStore.openExportColorFontDialog()
}

const handleImportFontNative = async () => {
  await web_handlers['import-font-file']?.()
}

const handleImportPicNative = () => {
  web_handlers['import-pic']?.()
}

// 将 EditStatus 转换为 Rust 端能理解的字符串格式
const editStatusToRustString = (status: EditStatus): string => {
  switch (status) {
    case EditStatus.Edit:
      return 'edit'
    case EditStatus.Glyph:
      return 'glyph'
    case EditStatus.Pic:
      return 'pic'
    case EditStatus.CharacterList:
      return 'characterlist'
    case EditStatus.GlyphList:
      return 'glyphlist'
    case EditStatus.StrokeGlyphList:
      return 'strokeglyphlist'
    case EditStatus.RadicalGlyphList:
      return 'radicalglyphlist'
    case EditStatus.CompGlyphList:
      return 'compglyphlist'
    case EditStatus.AdvancedEdit:
      return 'advancededit'
    default:
      return 'characterlist'
  }
}

// 更新 Tauri 菜单的启用/禁用状态
const updateTauriMenuDisabled = async () => {
  if (!isTauri()) return

  try {
    const { invoke } = await import('@tauri-apps/api/core')
    const statusString = editStatusToRustString(editorStore.editStatus)
    await invoke('toggle_menu_disabled', { editStatus: statusString })
    // 在 edit_status 规则之后，叠加工程打开状态的覆盖：有工程时禁用 open-file
    await invoke('update_menu_project_status', { hasProject: projectStore.hasFiles })
  } catch (error) {
    console.error('Failed to update Tauri menu disabled state:', error)
  }
}

// 监听编辑状态变化，更新菜单禁用状态
watch(() => editorStore.editStatus, () => {
  updateTauriMenuDisabled()
}, { immediate: true })

// 监听工程打开状态变化，更新 Tauri 原生菜单的 open-file 禁用状态
watch(() => projectStore.hasFiles, () => {
  updateTauriMenuDisabled()
})

// 具名 handler（避免匿名函数导致 removeEventListener 失效）
const onEditorCut = () => web_handlers['cut'] && web_handlers['cut']()
const onEditorCopy = () => web_handlers['copy'] && web_handlers['copy']()
const onEditorPaste = () => web_handlers['paste'] && web_handlers['paste']()
const onEditorUndo = () => web_handlers['undo'] && web_handlers['undo']()
const onEditorRedo = () => web_handlers['redo'] && web_handlers['redo']()
const onEditorImportGlyphs = () => web_handlers['import-glyphs']?.()
const onEditorExportGlyphs = () => web_handlers['export-glyphs']?.()
const onFontSettings = () => { showFontSettingsDialog.value = true }
const onPreferenceSettings = () => { showPreferenceSettingsDialog.value = true }
const onLanguageSettings = () => { showLanguageSettingsDialog.value = true }
const onTypesettingPreview = () => web_handlers['typesetting-preview']?.()
const onApplicationCard = () => web_handlers['application-card']?.()
const onApplicationLogo = () => web_handlers['application-logo']?.()
const onApplicationAvatar = () => web_handlers['application-avatar']?.()
const onSaveFile = async () => { try { await fileHandler.saveProjectTauriRememberPath() } catch (error) { console.error('Failed to save project from Tauri menu:', error) } }
const onSaveAs = async () => { try { await fileHandler.saveProjectTauriAs() } catch (error) { console.error('Failed to save-as project from Tauri menu:', error) } }

onMounted(() => {
  // 侧栏自适应：实测可用高度，随窗口/布局变化重算
  sidebarFitObserver = new ResizeObserver(updateSidebarFit)
  if (menuElRef.value) sidebarFitObserver.observe(menuElRef.value)
  updateSidebarFit()

  window.addEventListener('editor-show-new-project-dialog', handleShowNewProjectDialog)
  window.addEventListener('editor-add-character', handleShowAddCharacterDialog)
  window.addEventListener('editor-random-stroke-gen', handleShowRandomStrokeDialog)
  window.addEventListener('editor-random-char-gen', handleShowRandomCharDialog)
  window.addEventListener('editor-add-icon', handleShowAddIconDialog)
  window.addEventListener('editor-add-glyph', handleShowAddGlyphDialog)
  window.addEventListener('show-warning-message', handleShowWarningMessage)
  window.addEventListener('editor-delete', handleEditorDelete)
  window.addEventListener('editor-cut', onEditorCut)
  window.addEventListener('editor-copy', onEditorCopy)
  window.addEventListener('editor-paste', onEditorPaste)
  window.addEventListener('editor-undo', onEditorUndo)
  window.addEventListener('editor-redo', onEditorRedo)
  window.addEventListener('editor-import-glyphs', onEditorImportGlyphs)
  window.addEventListener('editor-import-pic', handleImportPicNative)
  window.addEventListener('editor-export-glyphs', onEditorExportGlyphs)
  window.addEventListener('editor-export-metrics-ref-native', handleExportMetricsRefNative)
  window.addEventListener('editor-export-jpeg-native', handleExportJpegNative)
  window.addEventListener('editor-export-png-native', handleExportPngNative)
  window.addEventListener('editor-export-svg-native', handleExportSvgNative)
  window.addEventListener('editor-export-font-native', handleExportFontNative)
  window.addEventListener('editor-export-var-font-native', handleExportVarFontNative)
  window.addEventListener('editor-export-color-font-native', handleExportColorFontNative)
  window.addEventListener('editor-import-font-native', handleImportFontNative)
  window.addEventListener('editor-remove-overlap', handleEditorRemoveOverlap)
  window.addEventListener('editor-component-boolean', handleEditorBooleanOperation)
  window.addEventListener('editor-font-settings', onFontSettings)
  window.addEventListener('editor-preference-settings', onPreferenceSettings)
  window.addEventListener('editor-typesetting-preview', onTypesettingPreview)
  window.addEventListener('editor-application-card', onApplicationCard)
  window.addEventListener('editor-application-logo', onApplicationLogo)
  window.addEventListener('editor-application-avatar', onApplicationAvatar)
  if (import.meta.env.DEV) {
    window.addEventListener('editor-show-save-char-pngs-dialog', (e: Event) => {
      const detail = (e as CustomEvent).detail as { total: number }
      saveCharPngsTotal.value = detail.total
      showSaveCharPngsDialog.value = true
    })
    window.addEventListener('editor-show-stroke-training-data-dialog', () => {
      showStrokeTrainingDataDialog.value = true
    })
  }
  window.addEventListener('editor-language-settings', onLanguageSettings)
  window.addEventListener('editor-template', handleEditorTemplate)
  window.addEventListener('save-file', onSaveFile)
  window.addEventListener('save-as', onSaveAs)
  if (import.meta.env.DEV) {
    window.addEventListener('editor-show-save-char-pngs-dialog', (e: Event) => {
      const detail = (e as CustomEvent).detail as { total: number }
      saveCharPngsTotal.value = detail.total
      saveCharPngsCount.value = Math.min(5000, detail.total)
      showSaveCharPngsDialog.value = true
    })
  }

  // 初始化 Tauri 菜单状态
  updateTauriMenuDisabled()
})

onUnmounted(() => {
  sidebarFitObserver?.disconnect()
  sidebarFitObserver = null

  window.removeEventListener('editor-show-new-project-dialog', handleShowNewProjectDialog)
  window.removeEventListener('editor-add-character', handleShowAddCharacterDialog)
  window.removeEventListener('editor-random-stroke-gen', handleShowRandomStrokeDialog)
  window.removeEventListener('editor-random-char-gen', handleShowRandomCharDialog)
  window.removeEventListener('editor-add-icon', handleShowAddIconDialog)
  window.removeEventListener('editor-add-glyph', handleShowAddGlyphDialog)
  window.removeEventListener('show-warning-message', handleShowWarningMessage)
  window.removeEventListener('editor-delete', handleEditorDelete)
  window.removeEventListener('editor-cut', onEditorCut)
  window.removeEventListener('editor-copy', onEditorCopy)
  window.removeEventListener('editor-paste', onEditorPaste)
  window.removeEventListener('editor-undo', onEditorUndo)
  window.removeEventListener('editor-redo', onEditorRedo)
  window.removeEventListener('editor-import-glyphs', onEditorImportGlyphs)
  window.removeEventListener('editor-import-pic', handleImportPicNative)
  window.removeEventListener('editor-export-glyphs', onEditorExportGlyphs)
  window.removeEventListener('editor-export-metrics-ref-native', handleExportMetricsRefNative)
  window.removeEventListener('editor-export-jpeg-native', handleExportJpegNative)
  window.removeEventListener('editor-export-png-native', handleExportPngNative)
  window.removeEventListener('editor-export-svg-native', handleExportSvgNative)
  window.removeEventListener('editor-export-font-native', handleExportFontNative)
  window.removeEventListener('editor-export-var-font-native', handleExportVarFontNative)
  window.removeEventListener('editor-export-color-font-native', handleExportColorFontNative)
  window.removeEventListener('editor-import-font-native', handleImportFontNative)
  window.removeEventListener('editor-remove-overlap', handleEditorRemoveOverlap)
  window.removeEventListener('editor-component-boolean', handleEditorBooleanOperation)
  window.removeEventListener('editor-font-settings', onFontSettings)
  window.removeEventListener('editor-preference-settings', onPreferenceSettings)
  window.removeEventListener('editor-typesetting-preview', onTypesettingPreview)
  window.removeEventListener('editor-application-card', onApplicationCard)
  window.removeEventListener('editor-application-logo', onApplicationLogo)
  window.removeEventListener('editor-application-avatar', onApplicationAvatar)
  window.removeEventListener('editor-language-settings', onLanguageSettings)
  window.removeEventListener('editor-template', handleEditorTemplate)
  window.removeEventListener('save-file', onSaveFile)
  window.removeEventListener('save-as', onSaveAs)
})

function handleFontSettingsOpenMore() {
  showFontSettingsDialog.value = false
  showFontSettingsMoreDialog.value = true
}

// 模板操作（Tauri 菜单通过 editor-template 事件触发）
function handleEditorTemplate(event: Event) {
  const key = (event as CustomEvent<{ templateKey: string }>).detail?.templateKey
  if (key && web_handlers[key]) {
    web_handlers[key]()
  }
}

const handleProjectCreated = () => {
  // 工程创建成功后的处理
}

</script>

<style scoped>
.side-bar {
  z-index: 10000;
  height: 100%;
  background-color: var(--dark-0);
  padding: 5px;
  width: 80px;
  box-sizing: border-box;
  position: relative;
  overflow: visible;
  padding-top: 10px;
  border-right: 1px solid var(--dark-4);
}

.side-bar-menu {
  height: 100%;
  max-height: 100%;
  background-color: var(--dark-0);
  width: 100%;
  /* 超过可用高度的部分直接隐藏（不滚动）；弹层为 fixed 定位，不受此裁剪 */
  overflow: hidden;
}

.menu-item-wrapper {
  position: relative;
  margin: 0 5px;
  margin-bottom: var(--mi-gap, 10px);
  width: 60px;
  height: var(--mi-h, 60px);
  overflow: visible;
}

.menu-icon-item {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  gap: 2px;
  width: 60px;
  height: var(--mi-h, 60px);
  background-color: var(--dark-2);
  border-radius: 0 var(--mi-radius, 14px) 0 var(--mi-radius, 14px);
  padding: var(--mi-pad, 8px) 4px;
  color: var(--light-0);
  cursor: pointer;
  transition: background-color 0.15s, color 0.15s;
  box-sizing: border-box;
}

.menu-icon-item.is-hovered {
  background-color: var(--dark-3);
}

.menu-icon-item-icon {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: var(--mi-icon, 20px);
  color: var(--light-2);
  transition: color 0.2s;
}

.menu-icon-item-icon svg {
  width: var(--mi-icon, 20px);
  height: var(--mi-icon, 20px);
}

.menu-icon-item.is-hovered .menu-icon-item-icon {
  color: var(--accent);
}

.menu-icon-item-label {
  flex: 0 0 auto;
  line-height: var(--mi-lh, 18px);
  font-size: var(--mi-font, 12px);
  text-align: center;
  color: var(--light-0);
}

/* 弹出菜单：fixed 定位（left/top 由 adjustDropdown 按触发项位置计算），
   脱离侧栏 overflow:hidden 裁剪；初始移出视口避免定位前闪现 */
.menu-dropdown {
  position: fixed;
  left: -10000px;
  top: -10000px;
  background-color: var(--dark-1);
  border: 1px solid var(--dark-4);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-float);
  min-width: 200px;
  width: 200px;
  max-width: 200px;
  padding: 5px 0;
  z-index: 10000;
}

.menu-dropdown-item {
  padding: 0 20px;
  min-height: 36px;
  line-height: 36px;
  color: var(--light-2);
  cursor: pointer;
  position: relative;
  transition: color 0.15s, background-color 0.15s;
}

.menu-dropdown-item:hover {
  background-color: var(--dark-3);
  color: var(--light-0);
}

.menu-dropdown-item.has-children::after {
  content: '▶';
  float: right;
  font-size: 10px;
  color: var(--light-2);
}

.menu-dropdown-item.has-children {
  position: relative;
}

/* 嵌套子菜单：同样 fixed 定位（left/top 由 adjustDropdown 按父项位置计算） */
.menu-dropdown-nested {
  position: fixed;
  left: -10000px;
  top: -10000px;
  background-color: var(--dark-1);
  border: 1px solid var(--dark-4);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-float);
  min-width: 200px;
  width: 200px;
  max-width: 200px;
  padding: 5px 0;
  z-index: 10001;
}

.menu-dropdown-nested .menu-dropdown-item {
  padding: 0 20px;
  min-height: 36px;
  line-height: 36px;
  color: var(--light-2);
  cursor: pointer;
}

.menu-dropdown-nested .menu-dropdown-item:hover {
  background-color: var(--dark-3);
  color: var(--light-0);
}

.menu-dropdown-item.menu-item-disabled {
  opacity: 0.5;
  cursor: not-allowed;
  pointer-events: none;
}

.menu-dropdown-item.menu-item-disabled:hover {
  background-color: transparent;
  color: var(--light-0);
}
</style>
