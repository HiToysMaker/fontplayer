<template>
  <n-modal
    :show="visible"
    preset="dialog"
    :title="tm('dialogs.fontSettingsDialog.title')"
    class="font-settings-more-dialog"
    :style="{ width: '800px', height: '640px' }"
    :mask-closable="false"
    @update:show="(v: boolean) => emit('update:show', v)"
  >
    <n-config-provider :theme-overrides="tabsThemeOverrides">
      <n-tabs
        type="line"
        placement="left"
        class="font-settings-tabs"
        style="height: 460px"
        :value="activeTab"
        @update:value="onTabActivated"
        @pointerup="onTabPointerUp"
      >
        <n-tab-pane name="head" tab="head">
          <HeadTab :data="tables.head" />
        </n-tab-pane>
        <n-tab-pane name="hhea" tab="hhea">
          <HheaTab :data="tables.hhea" />
        </n-tab-pane>
        <n-tab-pane name="name" tab="name">
          <NameTab :data="tables.name" />
        </n-tab-pane>
        <n-tab-pane name="os_2" tab="os_2">
          <Os2Tab :data="tables.os2" />
        </n-tab-pane>
        <n-tab-pane name="post" tab="post">
          <PostTab :data="tables.post" />
        </n-tab-pane>
      </n-tabs>
    </n-config-provider>
    <template #action>
      <div class="dialog-footer">
        <n-button @click="handleCancel" @pointerup="handleCancel">{{ t('dialogs.fontSettingsDialog.cancel') }}</n-button>
        <n-button type="primary" @click="handleConfirm" @pointerup="handleConfirm">{{ t('dialogs.fontSettingsDialog.confirm') }}</n-button>
      </div>
    </template>
  </n-modal>
</template>

<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { NConfigProvider, NModal, NTabs, NTabPane, NButton, useMessage } from 'naive-ui'
import { useI18n } from 'vue-i18n'
import { getCSSVariable } from '@/utils/theme'
import { createDebouncedHandler } from '@/utils/debounce-click'
import { commitActiveInput } from '@/utils/tauri-input-fix'
import { useProjectStore } from '@/stores/project'
import * as R from 'ramda'
import HeadTab from './fontSettings/HeadTab.vue'
import HheaTab from './fontSettings/HheaTab.vue'
import NameTab from './fontSettings/NameTab.vue'
import Os2Tab from './fontSettings/Os2Tab.vue'
import PostTab from './fontSettings/PostTab.vue'
import {
  defaultHead,
  defaultHhea,
  defaultOs2,
  defaultPost,
  normalizeNameEntry,
  ensureDefaultManufacturerEntries,
  type NameTableEntry,
} from './fontSettings/types'

const { t, tm } = useI18n()
const projectStore = useProjectStore()
const message = useMessage()

const props = defineProps<{
  show: boolean
}>()

const emit = defineEmits<{
  'update:show': [value: boolean]
}>()

const selectedFile = computed(() => projectStore.selectedFile)

const visible = computed({
  get: () => props.show,
  set: (v: boolean) => emit('update:show', v),
})

const tabsThemeOverrides = computed(() => ({
  Tabs: {
    tabTextColorActiveLine: getCSSVariable('--primary-3', '#153063'),
    tabTextColorHoverLine: getCSSVariable('--primary-3', '#153063'),
  },
}))

const tables = ref<{
  head: ReturnType<typeof defaultHead>
  hhea: ReturnType<typeof defaultHhea>
  name: NameTableEntry[]
  os2: ReturnType<typeof defaultOs2>
  post: ReturnType<typeof defaultPost>
}>({
  head: defaultHead(),
  hhea: defaultHhea(),
  name: [],
  os2: defaultOs2(),
  post: defaultPost(),
})

const activeTab = ref('head')

/**
 * WKWebView 下 input 聚焦时首次点击 tab 的 click 会被 blur 吞掉（要点两次）。
 * pointer 事件不受影响：在 pointerup 里直接从 tab 元素 data-name 取目标 tab
 * 立即切换；先提交聚焦 input 的内容（未 blur 的 n-input-number 值不进模型，
 * 切换 pane 卸载后内容会丢失）。随后的 native click / 全局补发 click 只会
 * 设置同名 tab，重复激活是空操作。
 */
function onTabPointerUp(e: PointerEvent) {
  if (e.button !== 0) return
  const target = e.target as HTMLElement | null
  const tabEl = target?.closest?.('[data-name]') as HTMLElement | null
  if (!tabEl) return
  if (tabEl.getAttribute('data-disabled') !== null) return
  const name = tabEl.getAttribute('data-name')
  if (!name) return
  // 确认点到 tab 才切换：先提交聚焦 input 的内容（未 blur 的 n-input-number
  // 值不进模型，pane 卸载后内容会丢失），再立即切到目标 tab
  commitActiveInput()
  activeTab.value = name
}

function onTabActivated(name: string) {
  activeTab.value = name
}

function loadTables() {
  const file = selectedFile.value
  const existing = file?.fontSettings?.tables
  if (existing) {
    const nameList = Array.isArray(existing.name)
      ? (existing.name as Record<string, unknown>[]).map(normalizeNameEntry)
      : []
    // 生产企业（nameID 8）缺失时补入默认条目（中英），供用户查看/修改；
    // 已有条目（含用户自定义值）不覆盖
    ensureDefaultManufacturerEntries(nameList)
    tables.value = {
      head: R.mergeDeepRight(defaultHead(), existing.head || {}),
      hhea: R.mergeDeepRight(defaultHhea(), existing.hhea || {}),
      name: nameList,
      os2: R.mergeDeepRight(defaultOs2(), existing.os2 || {}),
      post: R.mergeDeepRight(defaultPost(), existing.post || {}),
    }
  } else {
    tables.value = {
      head: defaultHead(),
      hhea: defaultHhea(),
      name: [],
      os2: defaultOs2(),
      post: defaultPost(),
    }
  }
}

watch(
  () => [props.show, selectedFile.value] as const,
  ([show, file]) => {
    if (show && file) loadTables()
  },
  { immediate: true }
)

function _handleCancel() {
  visible.value = false
}

const handleCancel = createDebouncedHandler(_handleCancel, 'FontSettingsMoreDialog.cancel')

function _handleConfirm() {
  const file = selectedFile.value
  if (!file) return

  // 输入完直接点按钮时，聚焦的 n-input-number 可能还未 blur，内容没写入模型；
  // 主动 blur 一次让 naive-ui 同步提交，再读取 tables（无焦点时是空操作）
  commitActiveInput()

  // 表版本号格式为 uint16，校验不合规内容并提示（不关闭对话框）
  const versionFields: Array<['head' | 'hhea', 'majorVersion' | 'minorVersion']> = [
    ['head', 'majorVersion'],
    ['head', 'minorVersion'],
    ['hhea', 'majorVersion'],
    ['hhea', 'minorVersion'],
  ]
  const invalidFields: string[] = []
  for (const [table, field] of versionFields) {
    const value = tables.value[table][field]
    if (!Number.isInteger(value) || value < 0 || value > 0xffff) {
      invalidFields.push(`${table}.${field}`)
    }
  }
  if (invalidFields.length > 0) {
    message.warning(t('dialogs.fontSettingsDialog.invalidVersion', { field: invalidFields.join(', ') }))
    return
  }

  const current = file.fontSettings || {}
  projectStore.updateFile(file.uuid, {
    fontSettings: {
      unitsPerEm: file.fontSettings?.unitsPerEm ?? 1000,
      ascender: file.fontSettings?.ascender ?? 800,
      descender: file.fontSettings?.descender ?? -200,
      ...current,
      tables: {
        head: R.clone(tables.value.head),
        hhea: R.clone(tables.value.hhea),
        name: R.clone(tables.value.name),
        os2: R.clone(tables.value.os2),
        post: R.clone(tables.value.post),
      },
    },
  })
  projectStore.markFileUnsaved(file.uuid)
  visible.value = false
}

const handleConfirm = createDebouncedHandler(_handleConfirm, 'FontSettingsMoreDialog.confirm')
</script>

<style scoped>
.font-settings-tabs :deep(.n-tabs-pane-wrapper),
.font-settings-tabs :deep(.n-tab-pane) {
  min-width: 0;
  overflow: hidden;
}
.dialog-footer {
  display: flex;
  gap: 8px;
  justify-content: flex-end;
  margin-top: 20px;
}
</style>
