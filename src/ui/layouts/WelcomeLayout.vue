<template>
  <div class="welcome">
    <!-- 网页版功能提示：常驻欢迎页顶部，桌面端不显示（组件内部按 isTauri 隐藏） -->
    <WebNoticeBanner class="welcome-notice" />
    <!-- 中英文切换（样式参照列表页，右上角；网页端下移让开提示条） -->
    <div class="language-settings" :class="{ 'web-offset': !isTauri() }">
      <div
        class="language-choice-item"
        :class="{ selected: locale === 'zh' }"
        @click="handleLanguageChange('zh')"
        @pointerup="handleLanguageChange('zh')"
      >
        中文
      </div>
      <div
        class="language-choice-item"
        :class="{ selected: locale === 'en' }"
        @click="handleLanguageChange('en')"
        @pointerup="handleLanguageChange('en')"
      >
        English
      </div>
    </div>
    <div class="main-panel">
      <div class="items-wrapper">
        <div class="item new-project-item" data-testid="new-project-button" @click="handleNewProject" @pointerup="handleNewProject">
          <div class="item-icon">
            <font-awesome-icon :icon="['fas', 'plus']" />
          </div>
          <div class="item-name">{{ t('welcome.new.name') }}</div>
          <div class="description">{{ t('welcome.new.description') }}</div>
        </div>
        <div class="item open-project-item" data-testid="open-project-button" @click="handleOpenProject" @pointerup="handleOpenProject">
          <div class="item-icon">
            <font-awesome-icon :icon="['fas', 'folder-open']" />
          </div>
          <div class="item-name">{{ t('welcome.open.name') }}</div>
          <div class="description">{{ t('welcome.open.description') }}</div>
        </div>
        <div
          class="item import-font-item"
          @click="handleImportFont"
          @pointerup="handleImportFont"
        >
          <div class="item-icon">
            <font-awesome-icon :icon="['fas', 'archive']" />
          </div>
          <div class="item-name">{{ t('welcome.import.name') }}</div>
          <div class="description">{{ t('welcome.import.description') }}</div>
        </div>
        <div
          class="item template-item"
          data-testid="import-template-button"
          @click="handleImportTemplate"
          @pointerup="handleImportTemplate"
        >
          <div class="item-icon">
            <font-awesome-icon :icon="['fas', 'fa-file-import']" />
          </div>
          <div class="item-name">{{ t('welcome.template.name') }}</div>
          <div class="description">{{ t('welcome.template.description') }}</div>
        </div>
      </div>
      <!-- 玩一玩字玩按钮已隐藏（产品要求），四按钮组由 .welcome 的 flex 居中保持在页面正中 -->
    </div>

    <!-- 会话恢复入口：页面最底部居中的灰色小字，不影响主布局 -->
    <div
      v-if="hasSnapshot && !projectStore.hasFiles"
      class="restore-hint"
      data-testid="restore-session-button"
      @click="handleRestoreSession"
      @pointerup="handleRestoreSession"
    >
      {{ t('welcome.restore.name') }}
    </div>

    <NewProjectDialog
      v-model:show="showNewProjectDialog"
      @confirm="handleProjectCreated"
    />
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, nextTick } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useMessage, useDialog } from 'naive-ui'
import { createDebouncedHandler } from '@/utils/debounce-click'
import { isTauri } from '@/utils/env'
import { isProjectCreating } from '@/features/editor/services/projectCreationLock'
import WebNoticeBanner from '@/ui/components/WebNoticeBanner.vue'
import NewProjectDialog from '@/ui/dialogs/NewProjectDialog.vue'
import { fileHandler } from '@/features/editor/menus/FileHandler'
import { useProjectStore } from '@/stores/project'
import { useEditorStore } from '@/stores/editor'
import { useCharacterStore } from '@/stores/character'
import { runFontLibraryImportPicker } from '@/features/editor/services/FontLibraryImportService'
import { importBundledDefaultTemplate } from '@/features/editor/services/DefaultTemplateImportService'
import { hasRestorableSession } from '@/features/sessionSnapshot/SessionSnapshotService'
import { restoreLastSession } from '@/features/sessionSnapshot/restoreSession'

// 单包 SPA：全部静态导入（低带宽下把等待集中在首屏一次，点击零等待，见 router 注释）
const { locale, t } = useI18n()
const message = useMessage()
const dialog = useDialog()
const projectStore = useProjectStore()
const editorStore = useEditorStore()
const characterStore = useCharacterStore()

const router = useRouter()
const showNewProjectDialog = ref(false)

// 会话恢复入口：存在未过期快照时显示
const hasSnapshot = ref(false)
onMounted(() => {
  void (async () => {
    hasSnapshot.value = await hasRestorableSession()
  })()
})

const _handleRestoreSession = async () => {
  if (projectStore.hasFiles) {
    router.push('/editor')
    return
  }
  const ok = await restoreLastSession()
  if (ok) {
    message.success(t('welcome.restore.success'))
    router.push('/editor')
  } else {
    message.warning(t('welcome.restore.failed'))
  }
}
const handleRestoreSession = createDebouncedHandler(_handleRestoreSession, 'WelcomeLayout.restoreSession')

const _handleNewProject = () => {
  // 进程锁占用（正在创建工程）或对话框已打开：直接忽略，防止重复点击并行创建多个工程
  if (isProjectCreating() || showNewProjectDialog.value) return
  showNewProjectDialog.value = true
}

/**
 * 打开工程：在同步上下文中触发文件对话框（保留浏览器 user activation），
 * 文件读取完成后再跳转到编辑器页面加载工程。
 *
 * 修复：此前先 router.push + await 再 openFile，导致 input.click() 不在
 * 用户手势的直接同步调用链中，浏览器静默阻止文件对话框正常工作。
 */
const _handleOpenProject = () => {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = '.fp,.json'
  input.style.display = 'none'

  let handled = false

  input.addEventListener('change', async (e: Event) => {
    if (handled) return
    handled = true

    const target = e.target as HTMLInputElement
    const files = target.files
    if (!files || files.length === 0) {
      document.body.removeChild(input)
      return
    }

    const file = files[0]

    // 读取文件为 ArrayBuffer
    let buf: ArrayBuffer
    try {
      buf = await new Promise<ArrayBuffer>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result as ArrayBuffer)
        reader.onerror = () => reject(new Error('Failed to read file'))
        reader.readAsArrayBuffer(file)
      })
    } catch (err) {
      console.error('Failed to read file:', err)
      document.body.removeChild(input)
      return
    }

    document.body.removeChild(input)

    // 跳转到编辑器页面（进度条在 EditorLayout 中显示）
    router.push('/editor')
    await nextTick()
    await new Promise((resolve) => {
      requestAnimationFrame(() => {
        setTimeout(() => resolve(undefined), 100)
      })
    })

    // 加载工程
    try {
      await fileHandler.loadFromArrayBuffer(buf)
    } catch (error: any) {
      console.error('Failed to open project:', error)
    }
  })

  // 用户取消文件选择（cancel 事件兼容性不佳，这里兜底清理 DOM）
  input.addEventListener('cancel', () => {
    if (!handled) {
      handled = true
      document.body.removeChild(input)
    }
  })

  document.body.appendChild(input)
  // 关键：在用户手势的同步调用链中触发文件对话框
  input.click()
}

// 使用防重复调用包装
const handleNewProject = createDebouncedHandler(_handleNewProject, 'WelcomeLayout.newProject')
const handleOpenProject = createDebouncedHandler(_handleOpenProject, 'WelcomeLayout.openProject')

const _handleImportFont = async () => {
  try {
    router.push('/editor')
    await nextTick()
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => {
        setTimeout(() => resolve(), 100)
      })
    })
    await runFontLibraryImportPicker(
      { projectStore, editorStore, characterStore },
      { t, message, dialog, router },
    )
  } catch (e) {
    console.error('Welcome import font failed', e)
  }
}

const handleImportFont = createDebouncedHandler(_handleImportFont, 'WelcomeLayout.importFont')

const _handleImportTemplate = async () => {
  if (!isTauri()) {
    message.warning(t('welcome.template.webOnlyHint'), { duration: 120000 })
    return
  }
  try {
    router.push('/editor')
    await nextTick()
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => {
        setTimeout(() => resolve(), 100)
      })
    })
    await importBundledDefaultTemplate()
  } catch (e) {
    console.error('Welcome import template failed', e)
    message.error(String((e as Error)?.message || e))
  }
}

const handleImportTemplate = createDebouncedHandler(_handleImportTemplate, 'WelcomeLayout.importTemplate')

const handleProjectCreated = () => {
  // 工程创建成功后跳转到编辑器
  router.push('/editor')
}

// 中英文切换（与列表页 FilesBar 一致：切换 locale 并同步 Tauri 原生菜单语言）
const _handleLanguageChange = async (lang: 'zh' | 'en') => {
  locale.value = lang
  if (isTauri()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core')
      await invoke('update_menu_language', { language: lang })
    } catch (error) {
      console.error('Failed to update menu language:', error)
    }
  }
}
// 防抖按参数区分：快速在 中文/English 之间连点不会被吞
const handleLanguageChange = createDebouncedHandler(
  _handleLanguageChange,
  'WelcomeLayout.languageChange',
  (args) => args[0],
)
</script>

<style scoped>
.welcome {
  width: 100%;
  height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: var(--dark-0);
  position: relative;
}

.welcome .main-panel {
  display: flex;
  flex-direction: column;
  align-items: center;
}

/* 网页版提示条：贴顶不参与居中布局 */
.welcome .welcome-notice {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  z-index: 10;
}

/* 中英文切换：右上角（样式参照列表页 FilesBar；深色底上用浅色文字，悬停与列表页一致） */
.welcome .language-settings {
  position: absolute;
  top: 20px;
  right: 24px;
  z-index: 10;
  display: flex;
  flex-direction: row;
  gap: 10px;
  align-items: center;
  justify-content: center;
  font-size: 14px;
}

/* 网页端：下移让开顶部功能提示条（Tauri 桌面端保持 top: 20px） */
.welcome .language-settings.web-offset {
  top: 56px;
}

.welcome .language-choice-item {
  color: var(--light-0);
  min-width: 50px;
  text-align: center;
  cursor: pointer;
  padding: 2px 12px;
  border-radius: 20px;
  transition: all 0.2s ease;
  white-space: nowrap;
  display: flex;
  align-items: center;
  justify-content: center;
}

.welcome .language-choice-item.selected {
  background-color: var(--primary-0);
  color: var(--light-0);
}

.welcome .language-choice-item:not(.selected):hover {
  background-color: var(--primary-5);
  color: var(--primary-0);
}

/* 会话恢复入口：页面最底部居中的灰色小字，不影响主布局 */
.welcome .restore-hint {
  position: absolute;
  bottom: 24px;
  left: 50%;
  transform: translateX(-50%);
  font-size: 13px;
  color: var(--light-5);
  text-align: center;
  cursor: pointer;
  user-select: none;
}

.welcome .restore-hint:hover {
  color: var(--accent);
  text-decoration: underline;
}

.welcome .items-wrapper {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 30px;
  width: 360px;
  height: 360px;
}

.welcome .items-wrapper .item {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--primary-1);
  border-radius: var(--radius-lg);
  cursor: pointer;
  background-color: var(--primary-0);
  transition: background-color 0.2s var(--ease-out), border-color 0.2s var(--ease-out),
    box-shadow 0.2s var(--ease-out);
}

.welcome .items-wrapper .item:hover {
  background-color: var(--primary-1);
  border-color: var(--primary-3);
  box-shadow: 0 8px 24px rgba(8, 11, 19, 0.5);
}

.welcome .items-wrapper .item:hover .item-icon {
  color: var(--accent-hover);
}

.welcome .items-wrapper .item:hover .item-name {
  color: var(--light-0);
}

.welcome .items-wrapper .item:hover .description {
  color: var(--light-2);
}

.welcome .items-wrapper .item .item-icon {
  flex: 0 0 60px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--light-2);
}

.welcome .items-wrapper .item .item-icon svg {
  width: 32px;
  height: 32px;
}

.welcome .items-wrapper .item .item-name {
  font-weight: bold;
  font-size: 18px;
  color: var(--light-2);
}

.welcome .items-wrapper .item .description {
  font-size: 10px;
  padding: 8px;
  color: var(--light-3);
}
</style>
