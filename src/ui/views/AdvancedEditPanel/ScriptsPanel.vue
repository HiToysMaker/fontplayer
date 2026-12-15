<script setup lang="ts">
import { onMounted, ref, nextTick } from 'vue'
import CharacterZoomPreview from './CharacterZoomPreview.vue'
import {
  NButton,
  NFormItem,
  NInput,
  NInputNumber,
  NScrollbar,
  NSelect,
  NSlider,
  useMessage,
} from 'naive-ui'
import * as R from 'ramda'
import { ParameterType } from '@/core/types'
import { useAdvancedEditStore } from '@/stores/advancedEdit'
import { useProjectStore } from '@/stores/project'
import { useCharacterStore } from '@/stores/character'
import { useGlyphStore } from '@/stores/glyph'
import { characterDataManager } from '@/core/storage/CharacterDataManager'
import { updateWidthStrokesContrast } from '@/features/advancedEdit/scripts/width_strokes_contrast'
import { updateHeightStrokesContrast } from '@/features/advancedEdit/scripts/height_strokes_contrast'
import { updateWidthComponentsContrast } from '@/features/advancedEdit/scripts/width_components_contrast'
import { updateHeightComponentsContrast } from '@/features/advancedEdit/scripts/height_components_contrast'
import { updateHorizontalComponentsRatio } from '@/features/advancedEdit/scripts/horizontal_components_ratio'
import { updateVerticalComponentsRatio } from '@/features/advancedEdit/scripts/vertical_components_ratio'
import { componentsScriptsArr } from '@/features/advancedEdit/scripts/components_scripts'
import { defaultGridItem } from '@/stores/character'
import { createDebouncedHandler } from '@/utils/debounce-click'
import type { ICharacterFileLite } from '@/core/types'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const advancedEdit = useAdvancedEditStore()
const projectStore = useProjectStore()
const characterStore = useCharacterStore()
const glyphStore = useGlyphStore()
const message = useMessage()

function dispatchForceListRefresh(eventName: string): Promise<void> {
  return Promise.race([
    new Promise<void>((resolve) => {
      let settled = false
      const done = () => {
        if (settled) return
        settled = true
        resolve()
      }
      window.dispatchEvent(new CustomEvent(eventName, { detail: { done } }))
    }),
    new Promise<void>((resolve) => setTimeout(resolve, eventName === 'force-character-list-refresh' ? 800 : 80)),
  ])
}

const activeType = ref<'global' | 'components'>('global')
const activeTypeOptions = [
  { value: 'global', label: t('panels.globalAdvancedEdit.globalScripts') },
  { value: 'components', label: t('panels.globalAdvancedEdit.componentScripts') },
]

const activeScript = ref('')
const zoomedIndex = ref<number | null>(null)
const parameters = ref<
  Array<{ name: string; value: number; min: number; max: number; type: ParameterType; options?: any[] }>
>([])

const globalScripts = [
  {
    id: 'width_strokes_contrast',
    name: '笔画宽度对比度',
    parameters: [{ name: '对比度', value: 1.5, min: 0.1, max: 2, type: ParameterType.Number }],
  },
  {
    id: 'height_strokes_contrast',
    name: '笔画高度对比度',
    parameters: [{ name: '对比度', value: 1.5, min: 0.1, max: 2, type: ParameterType.Number }],
  },
  {
    id: 'width_components_contrast',
    name: '部件宽度对比度',
    parameters: [{ name: '对比度', value: 1.5, min: 0.1, max: 2, type: ParameterType.Number }],
  },
  {
    id: 'height_components_contrast',
    name: '部件高度对比度',
    parameters: [{ name: '对比度', value: 1.5, min: 0.1, max: 2, type: ParameterType.Number }],
  },
  {
    id: 'horizontal_components_ratio',
    name: '横向部件占地步比',
    parameters: [{ name: '对比度', value: 1.5, min: 0.1, max: 2, type: ParameterType.Number }],
  },
  {
    id: 'vertical_components_ratio',
    name: '纵向部件占地步比',
    parameters: [{ name: '对比度', value: 1.5, min: 0.1, max: 2, type: ParameterType.Number }],
  },
  {
    id: 'freeLayout',
    name: '自由布局',
    parameters: [],
  },
]

onMounted(() => {
  void advancedEdit.updatePreviewList()
})

function handleToggleEditSample() {
  advancedEdit.isEditingSample = !advancedEdit.isEditingSample
  if (!advancedEdit.isEditingSample) {
    void advancedEdit.updatePreviewList()
    advancedEdit.originSampleCharactersList = R.clone(advancedEdit.sampleCharactersList)
  }
}

function needsDecomposition(scriptId: string) {
  return (
    scriptId === 'width_strokes_contrast' ||
    scriptId === 'height_strokes_contrast' ||
    scriptId === 'width_components_contrast' ||
    scriptId === 'height_components_contrast' ||
    scriptId === 'horizontal_components_ratio' ||
    scriptId === 'vertical_components_ratio'
  )
}

/** 与 decomposition 字典、笔画脚本约定一致：decomposition 可为 null，但必须已写入（非 undefined）；matches 须非空数组 */
function characterHasDecompositionScriptData(ch: ICharacterFileLite): boolean {
  if (!Array.isArray(ch.matches) || ch.matches.length === 0) return false
  if (ch.decomposition === undefined) return false
  if (ch.decomposition === null) return true
  return typeof ch.decomposition === 'string'
}

function guardDecomposition(): boolean {
  const list = advancedEdit.sampleCharactersList
  if (!list.length) {
    message.warning(t('panels.globalAdvancedEdit.sampleCharsEmpty'))
    return false
  }
  const bad = list.find((ch) => !characterHasDecompositionScriptData(ch))
  if (bad) {
    if (import.meta.env.DEV) {
      const text = bad.character?.text ?? bad.uuid
      const matchesVal: unknown = (bad as any).matches
      const decompVal: unknown = (bad as any).decomposition
      const hasMatches = Array.isArray(matchesVal)
      const matchesLen = hasMatches ? (matchesVal as any[]).length : 'N/A'
      console.warn(`[decomposition] guardDecomposition: 字符「${text}」缺少数据 — matches: ${hasMatches ? `array[${matchesLen}]` : typeof matchesVal}, decomposition: ${decompVal === undefined ? 'undefined' : decompVal === null ? 'null' : `string(${(decompVal as string).slice(0, 30)}...)`}`)
    }
    message.warning(
      t('panels.globalAdvancedEdit.decompositionMissing', { name: bad.character?.text ?? bad.uuid }),
    )
    return false
  }
  return true
}

function updateScript() {
  if (activeScript.value === 'freeLayout') return
  if (needsDecomposition(activeScript.value) && !guardDecomposition()) return

  const origin = advancedEdit.originSampleCharactersList
  const current = advancedEdit.sampleCharactersList
  const params = parameters.value

  if (activeScript.value === 'width_strokes_contrast') {
    updateWidthStrokesContrast(origin, current, params)
  } else if (activeScript.value === 'height_strokes_contrast') {
    updateHeightStrokesContrast(origin, current, params)
  } else if (activeScript.value === 'width_components_contrast') {
    updateWidthComponentsContrast(origin, current, params)
  } else if (activeScript.value === 'height_components_contrast') {
    updateHeightComponentsContrast(origin, current, params)
  } else if (activeScript.value === 'horizontal_components_ratio') {
    updateHorizontalComponentsRatio(origin, current, params)
  } else if (activeScript.value === 'vertical_components_ratio') {
    updateVerticalComponentsRatio(origin, current, params)
  }

  if (activeType.value === 'components' && activeScript.value) {
    componentsScriptsArr
      .find((s) => s.id === activeScript.value)
      ?.update(origin, current, params)
  }

  advancedEdit.updateCharactersAndPreview()
}

function handleChangeParameter(parameter: (typeof parameters.value)[0], value: number, setValue = false) {
  if (setValue) parameter.value = value
  updateScript()
}

// ---- 自由布局 ----
const freeLayoutEditingTarget = ref<'initialGrid' | 'currentGrid'>('currentGrid')

function onFreeLayoutGridParamChange() {
  if (import.meta.env.DEV) {
    console.log('[freeLayout] onFreeLayoutGridParamChange: currentGrid.dy2 =', advancedEdit.freeLayoutCurrentGrid.dy2)
  }
  applyFreeLayoutToSamples()
}

function applyFreeLayoutToSamples() {
  // 恢复原始样例（不做组件修改），通过 grid 参数传递给 renderCharacterPreview 以非破坏性方式在轮廓计算时应用变换
  advancedEdit.sampleCharactersList = R.clone(advancedEdit.originSampleCharactersList)
  const grid = {
    initialGrid: advancedEdit.freeLayoutInitialGrid,
    currentGrid: advancedEdit.freeLayoutCurrentGrid,
  }
  advancedEdit.updateCharactersAndPreview(grid)
}

function resetFreeLayoutGrid() {
  const def = defaultGridItem()
  advancedEdit.freeLayoutInitialGrid = R.clone(def)
  advancedEdit.freeLayoutCurrentGrid = R.clone(def)
  freeLayoutEditingTarget.value = 'currentGrid'
  applyFreeLayoutToSamples()
}

function editFreeLayoutInitialGrid() {
  freeLayoutEditingTarget.value = 'initialGrid'
}

function editFreeLayoutCurrentGrid() {
  advancedEdit.freeLayoutCurrentGrid = R.clone(advancedEdit.freeLayoutInitialGrid)
  freeLayoutEditingTarget.value = 'currentGrid'
  applyFreeLayoutToSamples()
}

function resetFreeLayoutCurrentGrid() {
  advancedEdit.freeLayoutCurrentGrid = R.clone(advancedEdit.freeLayoutInitialGrid)
  applyFreeLayoutToSamples()
}

function handleSelectScript(script: { id: string; parameters: typeof parameters.value }) {
  if (script.id === 'freeLayout') {
    activeScript.value = 'freeLayout'
    parameters.value = []
    applyFreeLayoutToSamples()
    return
  }
  activeScript.value = script.id
  parameters.value = R.clone(script.parameters)
  updateScript()
}

function backToScriptSelection() {
  if (activeScript.value === 'freeLayout') {
    // 离开自由布局：恢复原始样例
    advancedEdit.sampleCharactersList = R.clone(advancedEdit.originSampleCharactersList)
    advancedEdit.updateCharactersAndPreview()
  }
  activeScript.value = ''
  parameters.value = []
}

/** Tauri webview 下 click 可能被 input blur 吃掉：click+pointerup 双层 + 防抖防止双重触发 */
const handleApplyScript = createDebouncedHandler(
  () => {
    void applyScriptToEntireProject()
  },
  'ScriptsPanel.applyScriptToEntireProject',
)

async function applyScriptToEntireProject() {
  if (activeScript.value === 'freeLayout') {
    await advancedEdit.applyFreeLayoutToEntireProject()
    return
  }
  const file = projectStore.selectedFile
  if (!file || !activeScript.value) {
    message.warning(t('panels.globalAdvancedEdit.selectScriptFirst'))
    return
  }

  const list = file.characterList ?? []
  const loadCount = list.length
  let lastYield = performance.now()

  projectStore.loading = true
  projectStore.loadingMessage = t('panels.globalAdvancedEdit.loadingAllChars')
  projectStore.loadingProgress = 0
  projectStore.loadingTotal = Math.max(1, loadCount)

  const origins: ICharacterFileLite[] = []
  const currents: ICharacterFileLite[] = []
  let skippedNoDecomp = 0

  let bulkCompleted = false
  try {
    for (let i = 0; i < list.length; i++) {
      const meta = list[i]
      const o = await characterDataManager.loadCharacter(file.uuid, meta.uuid)
      if (!o) continue
      if (needsDecomposition(activeScript.value) && !characterHasDecompositionScriptData(o)) {
        skippedNoDecomp++
        projectStore.loadingProgress = i + 1
        const now = performance.now()
        if (now - lastYield >= 16) {
          await new Promise<void>((r) => setTimeout(r, 0))
          lastYield = performance.now()
        }
        continue
      }
      origins.push(R.clone(o))
      currents.push(R.clone(o))
      projectStore.loadingProgress = i + 1
      const now = performance.now()
      if (now - lastYield >= 16) {
        await new Promise<void>((r) => setTimeout(r, 0))
        lastYield = performance.now()
      }
    }

    if (needsDecomposition(activeScript.value) && currents.length === 0) {
      message.warning(t('panels.globalAdvancedEdit.noProcessableChars'))
      return
    }

    projectStore.loadingTotal = Math.max(1, loadCount + currents.length)
    projectStore.loadingProgress = loadCount
    projectStore.loadingMessage = t('panels.globalAdvancedEdit.applyingScript')

    const params = parameters.value
    if (activeScript.value === 'width_strokes_contrast') {
      updateWidthStrokesContrast(origins, currents, params)
    } else if (activeScript.value === 'height_strokes_contrast') {
      updateHeightStrokesContrast(origins, currents, params)
    } else if (activeScript.value === 'width_components_contrast') {
      updateWidthComponentsContrast(origins, currents, params)
    } else if (activeScript.value === 'height_components_contrast') {
      updateHeightComponentsContrast(origins, currents, params)
    } else if (activeScript.value === 'horizontal_components_ratio') {
      updateHorizontalComponentsRatio(origins, currents, params)
    } else if (activeScript.value === 'vertical_components_ratio') {
      updateVerticalComponentsRatio(origins, currents, params)
    } else if (activeType.value === 'components') {
      componentsScriptsArr.find((s) => s.id === activeScript.value)?.update(origins, currents, params)
    }

    projectStore.loadingMessage = t('panels.globalAdvancedEdit.writingBack')
    for (let i = 0; i < currents.length; i++) {
      await characterDataManager.updateCharacter(file.uuid, currents[i])
      projectStore.loadingProgress = loadCount + i + 1
      const now = performance.now()
      if (now - lastYield >= 16) {
        await new Promise<void>((r) => setTimeout(r, 0))
        lastYield = performance.now()
      }
    }

    projectStore.markFileUnsaved(file.uuid)
    await characterStore.invalidateAllCachedCharacterPreviews()

    await advancedEdit.updateSampleCharactersList()
    await nextTick()
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          advancedEdit.updateCharactersAndPreview()
          resolve()
        })
      })
    })

    bulkCompleted = true
    if (skippedNoDecomp > 0) {
      message.success(t('panels.globalAdvancedEdit.writeBackPartial', { count: currents.length, skipped: skippedNoDecomp }))
    } else {
      message.success(t('panels.globalAdvancedEdit.writeBackAll'))
    }
  } finally {
    projectStore.loading = false
    projectStore.loadingProgress = 0
    projectStore.loadingTotal = 0
    projectStore.loadingMessage = ''
  }

  if (bulkCompleted) {
    characterStore.characterListVersion++
    glyphStore.glyphListVersion++
    await dispatchForceListRefresh('force-character-list-refresh')
  }
}
</script>

<template>
  <div class="wrap">
    <div class="scripts-panel">
      <div class="left">
        <div class="sample-characters-section">
          <h3>{{ t('panels.globalAdvancedEdit.sampleChars') }}</h3>
          <n-input
            v-model:value="advancedEdit.sampleCharacters"
            type="textarea"
            :rows="4"
            :disabled="!advancedEdit.isEditingSample"
            :placeholder="t('panels.globalAdvancedEdit.samplePlaceholder')"
            :maxlength="20"
            show-count
          />
          <n-button
            block
            :type="advancedEdit.isEditingSample ? 'success' : 'primary'"
            style="margin: 12px 0"
            @click="handleToggleEditSample"
          >
            {{ advancedEdit.isEditingSample ? t('panels.globalAdvancedEdit.confirm') : t('panels.globalAdvancedEdit.editSampleChars') }}
          </n-button>
        </div>
        <div class="update-section">
          <n-button
            type="error"
            size="large"
            block
            @click="handleApplyScript"
            @pointerup="handleApplyScript"
          >
            {{ t('panels.globalAdvancedEdit.applyAll') }}
          </n-button>
        </div>
      </div>
      <div class="main">
        <CharacterZoomPreview
          v-if="zoomedIndex !== null"
          :characters="advancedEdit.sampleCharactersList"
          :model-value="zoomedIndex"
          :show-grid="activeScript === 'freeLayout'"
          :grid-props="activeScript === 'freeLayout' ? advancedEdit.freeLayoutCurrentGrid : null"
          @update:model-value="zoomedIndex = $event"
          @close="zoomedIndex = null"
          @grid-change="(g) => { advancedEdit.freeLayoutCurrentGrid = g; applyFreeLayoutToSamples() }"
        />
        <div v-else class="characters" id="advanced-edit-characters-list">
          <div
            v-for="(ch, index) in advancedEdit.sampleCharactersList"
            :key="ch.uuid"
            class="character-preview char-preview"
            @click="zoomedIndex = index"
          >
            <canvas
              :id="`advanced-edit-preview-canvas-${ch.uuid}`"
              width="100"
              height="100"
            />
          </div>
        </div>
      </div>
      <div class="right">
        <div class="type-select">
          <n-select v-model:value="activeType" :options="activeTypeOptions" />
        </div>
        <n-scrollbar style="flex: 1; max-height: calc(100% - 52px)">
          <div v-if="activeType === 'global' && !activeScript" class="global-scripts-list">
            <div v-for="script in globalScripts" :key="script.id" class="script-item">
              <n-button block type="primary" @click="handleSelectScript(script)">{{ script.name }}</n-button>
            </div>
          </div>
          <div v-if="activeType === 'components' && !activeScript" class="components-scripts-list">
            <div v-for="script in componentsScriptsArr" :key="script.id" class="script-item">
              <n-button block type="primary" @click="handleSelectScript(script)">{{ script.name }}</n-button>
            </div>
          </div>
          <div v-if="activeScript === 'freeLayout'" class="parameters-wrap free-layout-panel">
            <div class="section-title">当前布局 (Current Grid)</div>
            <n-form-item label="dx" label-placement="left" label-width="60">
              <n-input-number v-model:value="advancedEdit.freeLayoutCurrentGrid.dx" :min="-1000" :max="1000" :precision="1" :show-button="false" :disabled="freeLayoutEditingTarget === 'initialGrid'" @update:value="onFreeLayoutGridParamChange" />
            </n-form-item>
            <n-form-item label="dy" label-placement="left" label-width="60">
              <n-input-number v-model:value="advancedEdit.freeLayoutCurrentGrid.dy" :min="-1000" :max="1000" :precision="1" :show-button="false" :disabled="freeLayoutEditingTarget === 'initialGrid'" @update:value="onFreeLayoutGridParamChange" />
            </n-form-item>
            <n-form-item label="dx1" label-placement="left" label-width="60">
              <n-input-number v-model:value="advancedEdit.freeLayoutCurrentGrid.dx1" :min="-1000" :max="1000" :precision="1" :show-button="false" :disabled="freeLayoutEditingTarget === 'initialGrid'" @update:value="onFreeLayoutGridParamChange" />
            </n-form-item>
            <n-form-item label="dx2" label-placement="left" label-width="60">
              <n-input-number v-model:value="advancedEdit.freeLayoutCurrentGrid.dx2" :min="-1000" :max="1000" :precision="1" :show-button="false" :disabled="freeLayoutEditingTarget === 'initialGrid'" @update:value="onFreeLayoutGridParamChange" />
            </n-form-item>
            <n-form-item label="dx3" label-placement="left" label-width="60">
              <n-input-number v-model:value="advancedEdit.freeLayoutCurrentGrid.dx3" :min="-1000" :max="1000" :precision="1" :show-button="false" :disabled="freeLayoutEditingTarget === 'initialGrid'" @update:value="onFreeLayoutGridParamChange" />
            </n-form-item>
            <n-form-item label="dx4" label-placement="left" label-width="60">
              <n-input-number v-model:value="advancedEdit.freeLayoutCurrentGrid.dx4" :min="-1000" :max="1000" :precision="1" :show-button="false" :disabled="freeLayoutEditingTarget === 'initialGrid'" @update:value="onFreeLayoutGridParamChange" />
            </n-form-item>
            <n-form-item label="dy1" label-placement="left" label-width="60">
              <n-input-number v-model:value="advancedEdit.freeLayoutCurrentGrid.dy1" :min="-1000" :max="1000" :precision="1" :show-button="false" :disabled="freeLayoutEditingTarget === 'initialGrid'" @update:value="onFreeLayoutGridParamChange" />
            </n-form-item>
            <n-form-item label="dy2" label-placement="left" label-width="60">
              <n-input-number v-model:value="advancedEdit.freeLayoutCurrentGrid.dy2" :min="-1000" :max="1000" :precision="1" :show-button="false" :disabled="freeLayoutEditingTarget === 'initialGrid'" @update:value="onFreeLayoutGridParamChange" />
            </n-form-item>
            <n-form-item label="dy3" label-placement="left" label-width="60">
              <n-input-number v-model:value="advancedEdit.freeLayoutCurrentGrid.dy3" :min="-1000" :max="1000" :precision="1" :show-button="false" :disabled="freeLayoutEditingTarget === 'initialGrid'" @update:value="onFreeLayoutGridParamChange" />
            </n-form-item>
            <n-form-item label="dy4" label-placement="left" label-width="60">
              <n-input-number v-model:value="advancedEdit.freeLayoutCurrentGrid.dy4" :min="-1000" :max="1000" :precision="1" :show-button="false" :disabled="freeLayoutEditingTarget === 'initialGrid'" @update:value="onFreeLayoutGridParamChange" />
            </n-form-item>
            <n-form-item label="ox" label-placement="left" label-width="60">
              <n-input-number v-model:value="advancedEdit.freeLayoutCurrentGrid.ox" :min="-1000" :max="1000" :precision="1" :show-button="false" :disabled="freeLayoutEditingTarget === 'initialGrid'" @update:value="onFreeLayoutGridParamChange" />
            </n-form-item>
            <n-form-item label="oy" label-placement="left" label-width="60">
              <n-input-number v-model:value="advancedEdit.freeLayoutCurrentGrid.oy" :min="-1000" :max="1000" :precision="1" :show-button="false" :disabled="freeLayoutEditingTarget === 'initialGrid'" @update:value="onFreeLayoutGridParamChange" />
            </n-form-item>
            <n-form-item label="width" label-placement="left" label-width="60">
              <n-input-number v-model:value="advancedEdit.freeLayoutCurrentGrid.width" :min="-1000" :max="1000" :precision="1" :show-button="false" :disabled="freeLayoutEditingTarget === 'initialGrid'" @update:value="onFreeLayoutGridParamChange" />
            </n-form-item>
            <n-form-item label="height" label-placement="left" label-width="60">
              <n-input-number v-model:value="advancedEdit.freeLayoutCurrentGrid.height" :min="-1000" :max="1000" :precision="1" :show-button="false" :disabled="freeLayoutEditingTarget === 'initialGrid'" @update:value="onFreeLayoutGridParamChange" />
            </n-form-item>
            <n-form-item label="centerSquareScale" label-placement="left" label-width="60">
              <n-input-number v-model:value="advancedEdit.freeLayoutCurrentGrid.centerSquareScale" :min="0" :max="1" :step="0.05" :precision="2" :show-button="false" :disabled="freeLayoutEditingTarget === 'initialGrid'" @update:value="onFreeLayoutGridParamChange" />
            </n-form-item>
            <n-button block style="margin-bottom: 6px" @click="editFreeLayoutCurrentGrid">{{ t('panels.globalAdvancedEdit.editCurrentGrid') }}</n-button>
            <n-button block style="margin-bottom: 6px" :disabled="freeLayoutEditingTarget === 'initialGrid'" @click="resetFreeLayoutCurrentGrid">{{ t('panels.globalAdvancedEdit.resetCurrentGrid') }}</n-button>

            <div class="section-title">初始布局 (Initial Grid)</div>
            <n-form-item label="dx" label-placement="left" label-width="60">
              <n-input-number v-model:value="advancedEdit.freeLayoutInitialGrid.dx" :min="-1000" :max="1000" :precision="1" :show-button="false" :disabled="freeLayoutEditingTarget === 'currentGrid'" @update:value="onFreeLayoutGridParamChange" />
            </n-form-item>
            <n-form-item label="dy" label-placement="left" label-width="60">
              <n-input-number v-model:value="advancedEdit.freeLayoutInitialGrid.dy" :min="-1000" :max="1000" :precision="1" :show-button="false" :disabled="freeLayoutEditingTarget === 'currentGrid'" @update:value="onFreeLayoutGridParamChange" />
            </n-form-item>
            <n-form-item label="dx1" label-placement="left" label-width="60">
              <n-input-number v-model:value="advancedEdit.freeLayoutInitialGrid.dx1" :min="-1000" :max="1000" :precision="1" :show-button="false" :disabled="freeLayoutEditingTarget === 'currentGrid'" @update:value="onFreeLayoutGridParamChange" />
            </n-form-item>
            <n-form-item label="dx2" label-placement="left" label-width="60">
              <n-input-number v-model:value="advancedEdit.freeLayoutInitialGrid.dx2" :min="-1000" :max="1000" :precision="1" :show-button="false" :disabled="freeLayoutEditingTarget === 'currentGrid'" @update:value="onFreeLayoutGridParamChange" />
            </n-form-item>
            <n-form-item label="dx3" label-placement="left" label-width="60">
              <n-input-number v-model:value="advancedEdit.freeLayoutInitialGrid.dx3" :min="-1000" :max="1000" :precision="1" :show-button="false" :disabled="freeLayoutEditingTarget === 'currentGrid'" @update:value="onFreeLayoutGridParamChange" />
            </n-form-item>
            <n-form-item label="dx4" label-placement="left" label-width="60">
              <n-input-number v-model:value="advancedEdit.freeLayoutInitialGrid.dx4" :min="-1000" :max="1000" :precision="1" :show-button="false" :disabled="freeLayoutEditingTarget === 'currentGrid'" @update:value="onFreeLayoutGridParamChange" />
            </n-form-item>
            <n-form-item label="dy1" label-placement="left" label-width="60">
              <n-input-number v-model:value="advancedEdit.freeLayoutInitialGrid.dy1" :min="-1000" :max="1000" :precision="1" :show-button="false" :disabled="freeLayoutEditingTarget === 'currentGrid'" @update:value="onFreeLayoutGridParamChange" />
            </n-form-item>
            <n-form-item label="dy2" label-placement="left" label-width="60">
              <n-input-number v-model:value="advancedEdit.freeLayoutInitialGrid.dy2" :min="-1000" :max="1000" :precision="1" :show-button="false" :disabled="freeLayoutEditingTarget === 'currentGrid'" @update:value="onFreeLayoutGridParamChange" />
            </n-form-item>
            <n-form-item label="dy3" label-placement="left" label-width="60">
              <n-input-number v-model:value="advancedEdit.freeLayoutInitialGrid.dy3" :min="-1000" :max="1000" :precision="1" :show-button="false" :disabled="freeLayoutEditingTarget === 'currentGrid'" @update:value="onFreeLayoutGridParamChange" />
            </n-form-item>
            <n-form-item label="dy4" label-placement="left" label-width="60">
              <n-input-number v-model:value="advancedEdit.freeLayoutInitialGrid.dy4" :min="-1000" :max="1000" :precision="1" :show-button="false" :disabled="freeLayoutEditingTarget === 'currentGrid'" @update:value="onFreeLayoutGridParamChange" />
            </n-form-item>
            <n-form-item label="ox" label-placement="left" label-width="60">
              <n-input-number v-model:value="advancedEdit.freeLayoutInitialGrid.ox" :min="-1000" :max="1000" :precision="1" :show-button="false" :disabled="freeLayoutEditingTarget === 'currentGrid'" @update:value="onFreeLayoutGridParamChange" />
            </n-form-item>
            <n-form-item label="oy" label-placement="left" label-width="60">
              <n-input-number v-model:value="advancedEdit.freeLayoutInitialGrid.oy" :min="-1000" :max="1000" :precision="1" :show-button="false" :disabled="freeLayoutEditingTarget === 'currentGrid'" @update:value="onFreeLayoutGridParamChange" />
            </n-form-item>
            <n-form-item label="width" label-placement="left" label-width="60">
              <n-input-number v-model:value="advancedEdit.freeLayoutInitialGrid.width" :min="-1000" :max="1000" :precision="1" :show-button="false" :disabled="freeLayoutEditingTarget === 'currentGrid'" @update:value="onFreeLayoutGridParamChange" />
            </n-form-item>
            <n-form-item label="height" label-placement="left" label-width="60">
              <n-input-number v-model:value="advancedEdit.freeLayoutInitialGrid.height" :min="-1000" :max="1000" :precision="1" :show-button="false" :disabled="freeLayoutEditingTarget === 'currentGrid'" @update:value="onFreeLayoutGridParamChange" />
            </n-form-item>
            <n-form-item label="centerSquareScale" label-placement="left" label-width="60">
              <n-input-number v-model:value="advancedEdit.freeLayoutInitialGrid.centerSquareScale" :min="0" :max="1" :step="0.05" :precision="2" :show-button="false" :disabled="freeLayoutEditingTarget === 'currentGrid'" @update:value="onFreeLayoutGridParamChange" />
            </n-form-item>
            <n-button block style="margin-bottom: 6px" @click="editFreeLayoutInitialGrid">编辑初始布局</n-button>

            <n-button block style="margin-bottom: 12px" @click="resetFreeLayoutGrid">重置全部布局</n-button>
            <n-button type="primary" block style="margin-top: 12px" @click="backToScriptSelection">
              返回脚本选择
            </n-button>
          </div>
          <div v-else-if="activeScript" class="parameters-wrap">
            <n-form-item
              v-for="parameter in parameters"
              :key="parameter.name"
              :label="parameter.name"
              label-placement="left"
              label-width="80"
            >
              <div v-if="parameter.type === ParameterType.Number" class="param-wrapper">
                <n-input-number
                  v-model:value="parameter.value"
                  :step="parameter.max <= 10 ? 0.01 : 1"
                  :min="parameter.min"
                  :max="parameter.max"
                  :precision="parameter.max <= 10 ? 2 : 0"
                  style="width: 100%"
                  @update:value="(v) => handleChangeParameter(parameter, v as number, true)"
                />
                <n-slider
                  v-model:value="parameter.value"
                  :step="parameter.max <= 10 ? 0.01 : 1"
                  :min="parameter.min"
                  :max="parameter.max"
                  @update:value="(v) => handleChangeParameter(parameter, v as number, false)"
                />
              </div>
              <div v-else-if="parameter.type === ParameterType.Enum" class="param-wrapper">
                <n-select
                  v-model:value="parameter.value"
                  :options="parameter.options || []"
                  class="enum-param-select"
                  @update:value="() => updateScript()"
                />
              </div>
            </n-form-item>
            <n-button type="primary" block style="margin-top: 12px" @click="backToScriptSelection">
              返回脚本选择
            </n-button>
          </div>
        </n-scrollbar>
      </div>
    </div>
  </div>
</template>

<style scoped>
.wrap {
  width: 100%;
  height: 100%;
  display: flex;
  justify-content: center;
  align-items: center;
  background-color: var(--dark-3);
}
.scripts-panel {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: row;
}
.left {
  border-right: 1px solid var(--light-5);
  flex: 0 0 300px;
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 16px;
  height: 100%;
  box-sizing: border-box;
}
.sample-characters-section h3 {
  margin: 0 0 12px 0;
  color: var(--light-0);
}
.update-section {
  margin-top: auto;
}
.main {
  flex: auto;
  overflow: auto;
}
.characters {
  display: flex;
  flex-wrap: wrap;
  align-content: flex-start;
  gap: 10px;
  padding: 10px;
  box-sizing: border-box;
}
.character-preview {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 100px;
  width: 100px;
  height: 100px;
  box-sizing: border-box;
  cursor: pointer;
}
.right {
  flex: 0 0 260px;
  border-left: 1px solid var(--light-5);
  display: flex;
  flex-direction: column;
  height: 100%;
}
.type-select {
  padding: 10px;
}
.script-item {
  padding: 0 10px 10px;
}
/* 与风格切换 .style-list 一致的内容区内边距 */
.parameters-wrap {
  padding: 10px;
  padding-bottom: 20px;
  box-sizing: border-box;
}
.param-wrapper {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
  min-width: 0;
}
.parameters-wrap :deep(.n-form-item-blank) {
  min-width: 0;
  width: 100%;
}
.parameters-wrap :deep(.n-form-item-blank > *) {
  flex: 1;
  min-width: 0;
  width: 100%;
}
.enum-param-select {
  width: 100%;
}
.parameters-wrap :deep(.enum-param-select.n-select) {
  width: 100%;
}
.parameters-wrap :deep(.enum-param-select .n-base-selection) {
  width: 100%;
}
.free-layout-panel {
  padding: 8px 4px;
}
.free-layout-panel .section-title {
  height: 32px;
  line-height: 32px;
  padding: 0 8px;
  margin: 8px 0 4px;
  border-bottom: 1px solid var(--light-5);
  font-size: 13px;
  font-weight: 600;
  opacity: 0.85;
}
</style>
