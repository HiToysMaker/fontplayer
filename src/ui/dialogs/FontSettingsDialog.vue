<template>
  <n-modal
    :show="visible"
    preset="dialog"
    :title="tm('dialogs.fontSettingsDialog.title')"
    class="font-settings-dialog"
    :style="{ width: '480px' }"
    :mask-closable="false"
    @update:show="(v: boolean) => emit('update:show', v)"
  >
    <n-form
      v-if="selectedFile"
      ref="formRef"
      :model="formData"
      label-placement="left"
      label-width="100"
      style="margin-top: 16px"
    >
      <n-form-item :label="tm('dialogs.fontSettingsDialog.fontName')">
        <n-input v-model:value="formData.name" :maxlength="100" show-count />
      </n-form-item>
      <n-form-item label="unitsPerEm">
        <n-input-number
          v-model:value="formData.unitsPerEm"
          :precision="0"
          :disabled="true"
          style="width: 180px"
        />
      </n-form-item>
      <n-form-item label="ascender">
        <n-input-number
          v-model:value="formData.ascender"
          :precision="0"
          :disabled="true"
          style="width: 180px"
          @update:value="onAscenderChange"
        />
      </n-form-item>
      <n-form-item label="descender">
        <n-input-number
          v-model:value="formData.descender"
          :precision="0"
          :disabled="true"
          style="width: 180px"
          @update:value="onDescenderChange"
        />
      </n-form-item>
    </n-form>
    <template #action>
      <div class="dialog-footer">
        <n-button @click="handleOpenMore" @pointerup="handleOpenMore">{{ t('dialogs.fontSettingsDialog.moreSettings') }}</n-button>
        <n-button @click="handleCancel" @pointerup="handleCancel">{{ t('dialogs.fontSettingsDialog.cancel') }}</n-button>
        <n-button type="primary" @click="handleConfirm" @pointerup="handleConfirm">{{ t('dialogs.fontSettingsDialog.confirm') }}</n-button>
      </div>
    </template>
  </n-modal>
</template>

<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { NModal, NForm, NFormItem, NInput, NInputNumber, NButton } from 'naive-ui'
import { useI18n } from 'vue-i18n'
import { useProjectStore } from '@/stores/project'
import { createDebouncedHandler } from '@/utils/debounce-click'
import { getSafeEnName, hasChineseChar } from '@/fontManager/utils'

const { t, tm } = useI18n()
const projectStore = useProjectStore()

const props = defineProps<{
  show: boolean
}>()

const emit = defineEmits<{
  'update:show': [value: boolean]
  'open-more': []
}>()

const formRef = ref<any>(null)
const selectedFile = computed(() => projectStore.selectedFile)

const visible = computed({
  get: () => props.show,
  set: (v: boolean) => emit('update:show', v),
})

const formData = ref({
  name: 'untitled',
  unitsPerEm: 1000,
  ascender: 800,
  descender: -200,
})

watch(
  () => selectedFile.value,
  (file) => {
    if (file) {
      formData.value = {
        name: file.name,
        unitsPerEm: file.fontSettings?.unitsPerEm ?? 1000,
        ascender: file.fontSettings?.ascender ?? 800,
        descender: file.fontSettings?.descender ?? -200,
      }
    }
  },
  { immediate: true }
)

watch(
  () => props.show,
  (show) => {
    if (show && selectedFile.value) {
      const file = selectedFile.value
      formData.value = {
        name: file.name,
        unitsPerEm: file.fontSettings?.unitsPerEm ?? 1000,
        ascender: file.fontSettings?.ascender ?? 800,
        descender: file.fontSettings?.descender ?? -200,
      }
    }
  }
)

function onAscenderChange() {
  formData.value.descender = formData.value.ascender - formData.value.unitsPerEm
}

function onDescenderChange() {
  formData.value.ascender = formData.value.unitsPerEm + formData.value.descender
}

function openMore() {
  emit('open-more')
  visible.value = false
}

const handleOpenMore = createDebouncedHandler(openMore, 'FontSettingsDialog.openMore')

function _handleCancel() {
  visible.value = false
}

const handleCancel = createDebouncedHandler(_handleCancel, 'FontSettingsDialog.cancel')

/** 英文名 → PostScript 名（净化到纯 ASCII） */
function buildPostScriptName(enName: string): string {
  const en = enName.replace(/[^\x21-\x7E]/g, '').replace(/\s/g, '')
  return ((en || 'Untitled') + '-Regular').slice(0, 63)
}

/**
 * 单向联动：工程名称 → name 表 default 条目（nameID 1/4/6）。
 * 仅同步 default 条目（用户手工新增/编辑的非 default 条目不受影响）；
 * 反向（修改 name 表 → 工程名称）不联动。
 * 英文名优先复用 name 表中已维护的 ASCII 英文族名；拼音转换在 WKWebView
 * 中可能漏字，含中文即视为失败并走 charcode 兜底（见 getSafeEnName）。
 */
function syncNameTableWithProjectName(
  entries: unknown[] | undefined,
  projectName: string,
): unknown[] {
  if (!Array.isArray(entries)) return entries ?? []
  const storedEn = (entries as any[]).find((e: any) => e?.nameID === 1
    && e?.langID !== 0x804 && typeof e?.value === 'string'
    && e.value.trim() && !hasChineseChar(e.value))?.value?.trim()
  const enName = getSafeEnName(projectName, storedEn)
  return entries.map((entry: any) => {
    if (!entry || entry.default !== true) return entry
    const familyValue = entry.langID === 0x804 ? projectName : enName
    if (entry.nameID === 1) return { ...entry, value: familyValue }
    // nameID 3（uniqueID）与字库名称一致；nameID 4（fullName）为族名 + 样式名
    if (entry.nameID === 3) return { ...entry, value: familyValue }
    if (entry.nameID === 4) {
      const suffix = entry.langID === 0x804 ? ' 常规体' : ' Regular'
      return { ...entry, value: familyValue + suffix }
    }
    if (entry.nameID === 6) return { ...entry, value: buildPostScriptName(enName) }
    return entry
  })
}

function _handleConfirm() {
  const file = selectedFile.value
  if (!file) return
  const currentTables: any = file.fontSettings?.tables ?? {}
  const hasNameEntries = Array.isArray(currentTables.name)
  const fontSettings: any = {
    ...file.fontSettings,
    unitsPerEm: formData.value.unitsPerEm,
    ascender: formData.value.ascender,
    descender: formData.value.descender,
  }
  // 改名联动 name 表（仅当工程已有 name 表条目时；导入的字体工程无 name 表则不动）
  if (hasNameEntries) {
    fontSettings.tables = {
      ...currentTables,
      name: syncNameTableWithProjectName(currentTables.name, formData.value.name),
    }
  }
  projectStore.updateFile(file.uuid, {
    name: formData.value.name,
    fontSettings,
  })
  projectStore.markFileUnsaved(file.uuid)
  visible.value = false
}

const handleConfirm = createDebouncedHandler(_handleConfirm, 'FontSettingsDialog.confirm')
</script>

<style scoped>
.dialog-footer {
  display: flex;
  gap: 8px;
  justify-content: flex-end;
}
.n-input-number {
  width: 100% !important;
}
</style>
