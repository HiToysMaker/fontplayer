<template>
  <div class="smooth-connect-panel">
    <div class="panel-title">{{ t('panels.smoothConnect.title') }}</div>
    <div class="panel-desc">{{ t('panels.smoothConnect.desc') }}</div>

    <div class="field">
      <div class="field-label">{{ t('panels.smoothConnect.radius') }}</div>
      <n-slider v-model:value="radiusModel" :min="0" :max="100" :step="1" />
      <div class="field-hint">{{ t('panels.smoothConnect.radiusHint') }}</div>
    </div>

    <div class="field">
      <div class="field-label">{{ t('panels.smoothConnect.mode') }}</div>
      <n-radio-group v-model:value="modeModel" name="smooth-mode">
        <n-space vertical>
          <n-radio value="group">{{ t('panels.smoothConnect.modeGroup') }}</n-radio>
          <n-radio value="pen">{{ t('panels.smoothConnect.modePen') }}</n-radio>
        </n-space>
      </n-radio-group>
    </div>

    <div class="field">
      <div class="selection-hint">{{ selectionHint }}</div>
    </div>

    <div class="actions">
      <n-button type="primary" :disabled="snapshotCount < 2" @click="handleConfirm" @pointerup="handleConfirm">
        {{ t('panels.smoothConnect.confirm') }}
      </n-button>
      <n-button @click="handleCancel" @pointerup="handleCancel">
        {{ t('panels.smoothConnect.cancel') }}
      </n-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, onMounted, onUnmounted, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { NSlider, NRadioGroup, NRadio, NSpace, NButton, useMessage } from 'naive-ui'
import { useSmoothConnectStore } from '@/stores/smoothConnect'
import { useEditorStore } from '@/stores/editor'
import { useCharacterStore } from '@/stores/character'
import { useGlyphStore } from '@/stores/glyph'
import { useToolStore } from '@/stores/tool'
import { EditStatus } from '@/core/types'
import type { IComponent } from '@/core/types'
import { smoothConnectComponents } from '@/features/editor/services/SmoothConnectService'
import { createDebouncedHandler } from '@/utils/debounce-click'

const { t } = useI18n()
const message = useMessage()
const smoothConnectStore = useSmoothConnectStore()
const editorStore = useEditorStore()
const characterStore = useCharacterStore()
const glyphStore = useGlyphStore()
const toolStore = useToolStore()

const radiusModel = computed({
  get: () => smoothConnectStore.radius,
  set: (v: number) => smoothConnectStore.setRadius(v),
})
const modeModel = computed({
  get: () => smoothConnectStore.mode,
  set: (v: 'group' | 'pen') => smoothConnectStore.setMode(v),
})

const isEdit = computed(() => editorStore.editStatus === EditStatus.Edit)

// 进入面板时对「当前选中的组件」做快照，后续预览/确认都基于这份快照
const snapshot = ref<IComponent[]>([])
const previewUuids = ref<string[]>([])
let finished = false

const selectedComponents = computed<IComponent[]>(() => {
  const selectedUUIDs = isEdit.value
    ? characterStore.selectedComponentsUUIDs
    : (glyphStore as any).selectedComponentsUUIDs
  if (!selectedUUIDs?.length) return []
  const ordered = isEdit.value
    ? characterStore.orderedListWithItemsForCurrentCharacterFile
    : (glyphStore as any).orderedListWithItemsForCurrentGlyph
  return (ordered || []).filter((c: any) => selectedUUIDs.includes(c.uuid))
})

const snapshotCount = computed(() => snapshot.value.length)

const selectionHint = computed(() => {
  const n = snapshotCount.value
  if (n === 0) return t('panels.smoothConnect.selectHint')
  if (n === 1) return t('panels.smoothConnect.needTwo')
  return t('panels.smoothConnect.selectedCount', { count: n })
})

const store = () => (isEdit.value ? characterStore : glyphStore) as any

/** 重算预览：先移除旧预览，再写入新结果（原组件已隐藏，仅显示平滑结果） */
const updatePreview = () => {
  if (finished || snapshot.value.length < 2) return
  const s = store()
  for (const uuid of previewUuids.value) s.removeComponent(uuid)
  previewUuids.value = []

  const result = smoothConnectComponents(snapshot.value, {
    radius: smoothConnectStore.radius,
    mode: smoothConnectStore.mode,
  })
  const comps = result.groupComponent ? [result.groupComponent] : (result.penComponents || [])
  for (const c of comps) {
    s.addComponent(c)
    previewUuids.value.push(c.uuid)
  }
}

const cleanup = (success: boolean) => {
  if (finished) return
  finished = true
  const s = store()
  for (const uuid of previewUuids.value) s.removeComponent(uuid)
  previewUuids.value = []
  // 取消/退出时恢复原组件可见
  if (!success) {
    for (const c of snapshot.value) s.modifyComponent(c.uuid, { visible: true })
  }
  snapshot.value = []
  smoothConnectStore.deactivate()
  toolStore.setTool('select')
  if (success) message.success(t('panels.smoothConnect.success'))
}

onMounted(() => {
  snapshot.value = selectedComponents.value.map((c) => JSON.parse(JSON.stringify(c)))
  // 隐藏原组件，预览时只显示平滑结果
  const s = store()
  for (const c of snapshot.value) s.modifyComponent(c.uuid, { visible: false })
  updatePreview()
})

// 参数实时变化 → 重算预览
watch([radiusModel, modeModel], () => updatePreview())

onUnmounted(() => {
  // 未确认即退出（切换工具/选中其它组件等）按取消处理，恢复原组件
  cleanup(false)
})

const _apply = () => {
  if (snapshot.value.length < 2) return
  const s = store()
  // 移除原组件
  for (const c of snapshot.value) s.removeComponent(c.uuid)
  // 移除预览
  for (const uuid of previewUuids.value) s.removeComponent(uuid)
  previewUuids.value = []
  // 写入最终结果
  const result = smoothConnectComponents(snapshot.value, {
    radius: smoothConnectStore.radius,
    mode: smoothConnectStore.mode,
  })
  const comps = result.groupComponent ? [result.groupComponent] : (result.penComponents || [])
  for (const c of comps) s.addComponent(c)
  cleanup(true)
}

const handleConfirm = createDebouncedHandler(_apply, 'SmoothConnectPanel.confirm')

const _cancel = () => cleanup(false)
const handleCancel = createDebouncedHandler(_cancel, 'SmoothConnectPanel.cancel')
</script>

<style scoped>
.smooth-connect-panel {
  padding: 16px 14px;
  color: var(--light-0);
}
.panel-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--light-0);
  margin-bottom: 6px;
}
.panel-desc {
  font-size: 12px;
  color: var(--light-2);
  margin-bottom: 16px;
  line-height: 1.5;
}
.field {
  margin-bottom: 16px;
}
.field-label {
  font-size: 13px;
  color: var(--light-1);
  margin-bottom: 8px;
}
.field-hint {
  font-size: 11px;
  color: var(--light-2);
  margin-top: 4px;
}
.selection-hint {
  font-size: 12px;
  color: var(--accent);
}
.actions {
  display: flex;
  gap: 10px;
  margin-top: 20px;
}
.actions :deep(.n-button) {
  flex: 1;
}
</style>
