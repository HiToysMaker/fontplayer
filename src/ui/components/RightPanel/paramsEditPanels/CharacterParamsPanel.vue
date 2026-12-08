<script setup lang="ts">
/**
 * Character Params Panel — 字符自身参数编辑
 * 当 editStatus=Edit 且 toolbar tool='params' 时显示
 */

import { computed } from 'vue'
import { NForm, NFormItem, NInputNumber, NSelect, NSlider, NDivider, NButton, NTooltip, useMessage, useDialog } from 'naive-ui'
import { useI18n } from 'vue-i18n'
import { useCharacterStore } from '@/stores/character'
import { useProjectStore } from '@/stores/project'
import { ParameterType, type IParameter } from '@/core/types'
import { executeCharacterScript, executeGlyphScript } from '@/core/script/ScriptExecutor'
import { getEditCanvasContext } from '@/features/editor/editCanvas'
import { getGlobalConstantsMap } from '@/core/script/ParametersMap'
import { createDebouncedHandler } from '@/utils/debounce-click'
import { defaultCharacterScriptTemplate } from '@/features/programming/glyphProgrammingUtils'
import type { ICustomGlyph } from '@/core/types'

const { t } = useI18n()
const characterStore = useCharacterStore()
const projectStore = useProjectStore()
const message = useMessage()
const dialog = useDialog()

const editingCharacter = computed(() => characterStore.editingCharacter)
const params = computed<IParameter[]>(() => editingCharacter.value?.parameters || [])

/** 解析常量参数的值（用于 Select 的 options） */
function getConstantOptions(param: IParameter): Array<{ label: string; value: number }> {
  if (param.type !== ParameterType.Constant) return []
  const constantsMap = getGlobalConstantsMap() || projectStore.constantsMap
  if (!constantsMap) return []
  const value = constantsMap.getByUUID(param.value as string)
  return [{ label: String(value ?? param.value), value: Number(value ?? param.value) }]
}

function getParamStep(param: IParameter): number {
  const min = Number(param.min ?? 0)
  const max = Number(param.max === 0 ? 0 : (param.max ?? 1000))
  return (max - min) <= 3 ? 0.05 : 1
}

function handleParamChange(param: IParameter, newValue: number | null | undefined) {
  if (newValue === null || newValue === undefined) return
  param.value = newValue
  rerenderAndExecute()
}

/** 重新执行字符脚本并刷新画布 */
function rerenderAndExecute() {
  const ch = editingCharacter.value
  if (!ch) return
  if (ch.script) {
    executeCharacterScript(ch, ch.uuid)
    // executeCharacterScript 内部已对子 glyph 调用 executeGlyphScript({ ignoreTempDataGuard: true })
    // 此处无需重复调用
  }
  const ctx = getEditCanvasContext()
  ctx?.onRender()
}

const hasParams = computed(() => params.value.length > 0)

/**
 * 脚本格式化：执行一次字符脚本（固化生成的组件数据）后删除脚本内容、
 * 仅保留函数基本结构（默认空模板，重新进入编辑时执行无副作用），不格式化组件。
 * 与字形格式化（展开 glyph 组件为普通组件）不同：组件数据原样保留。
 */
const _handleFormatScript = () => {
  const ch = editingCharacter.value
  if (!ch || !ch.script) {
    message.warning(t('panels.paramsPanel.scriptManagement.noScript'))
    return
  }
  dialog.warning({
    title: t('panels.paramsPanel.scriptManagement.confirmTitle'),
    content: t('panels.paramsPanel.scriptManagement.confirmContent'),
    positiveText: t('panels.paramsPanel.scriptManagement.confirmPositive'),
    negativeText: t('panels.paramsPanel.scriptManagement.confirmNegative'),
    onPositiveClick: () => {
      try {
        executeCharacterScript(ch, ch.uuid)
      } catch (e) {
        if (import.meta.env.DEV) {
          console.error('字符脚本格式化失败:', e)
        }
        message.error(t('panels.paramsPanel.scriptManagement.fail'))
        return
      }
      // 固化：删除脚本内容、仅保留函数基本结构（函数名），保留组件数据
      // （glyph 组件内嵌的 value.script 是字形自身脚本，渲染必需，不能动）
      ch.script = defaultCharacterScriptTemplate(ch.uuid)
      ch.glyph_script = undefined
      ch.previewRef = undefined
      ch.contourRef = undefined
      characterStore.updateCharacterListFromEditFile()
      const file = projectStore.selectedFile
      if (file) projectStore.markFileUnsaved(file.uuid)
      message.success(t('panels.paramsPanel.scriptManagement.success'))
      const ctx = getEditCanvasContext()
      ctx?.onRender()
    },
  })
}
const handleFormatScript = createDebouncedHandler(_handleFormatScript, 'CharacterParamsPanel.formatScript')
</script>

<template>
  <div class="character-params-panel">
    <div class="section-title">{{ t('panels.paramsPanel.characterParams.title') }}</div>
    <n-form v-if="hasParams" label-placement="left" size="small">
      <n-form-item
        v-for="param in params"
        :key="param.uuid || param.name"
        :label="param.name"
      >
        <!-- Number -->
        <div v-if="param.type === ParameterType.Number" style="width: 100%;">
          <n-input-number
            :value="Number(param.value)"
            :min="Number(param.min ?? 0)"
            :max="Number(param.max === 0 ? 0 : (param.max ?? 1000))"
            :step="getParamStep(param)"
            @update:value="(v: number | null) => handleParamChange(param, v)"
          />
          <n-slider
            style="margin-top: 6px;"
            :value="Number(param.value)"
            :min="Number(param.min ?? 0)"
            :max="Number(param.max === 0 ? 0 : (param.max ?? 1000))"
            :step="getParamStep(param)"
            @update:value="(v: number) => handleParamChange(param, v)"
          />
        </div>
        <!-- Enum -->
        <div v-else-if="param.type === ParameterType.Enum" style="width: 100%;">
          <n-select
            :value="Number(param.value)"
            :options="param.options || []"
            @update:value="(v: number) => handleParamChange(param, v)"
          />
        </div>
        <!-- Constant -->
        <div v-else-if="param.type === ParameterType.Constant" style="width: 100%;">
          <n-select
            :value="Number(param.value)"
            :options="getConstantOptions(param)"
            disabled
          />
        </div>
      </n-form-item>
    </n-form>
    <div v-else class="character-params-empty">
      {{ t('panels.paramsPanel.characterParams.noParams') }}
    </div>

    <!-- 脚本管理：执行一次脚本并删除脚本（固化组件数据），不格式化组件 -->
    <template v-if="!!editingCharacter?.script">
      <n-divider style="margin: 14px 0 8px;" />
      <div class="section-title">{{ t('panels.paramsPanel.scriptManagement.title') }}</div>
      <n-tooltip trigger="hover" placement="top-start">
        <template #trigger>
          <span class="format-script-btn">
            <n-button
              block
              type="primary"
              ghost
              size="small"
              @click="handleFormatScript"
              @pointerup="handleFormatScript"
            >
              {{ t('panels.paramsPanel.scriptManagement.format') }}
            </n-button>
          </span>
        </template>
        {{ t('panels.paramsPanel.scriptManagement.tooltip') }}
      </n-tooltip>
    </template>
  </div>
</template>

<style scoped>
.character-params-panel {
  padding: 8px 12px;
}
.section-title {
  font-weight: 600;
  font-size: 14px;
  margin-bottom: 4px;
}
.character-params-empty {
  padding: 24px 12px;
  color: #999;
  text-align: center;
  font-size: 13px;
}
.format-script-btn {
  display: block;
  width: 100%;
  margin-top: 8px;
}
</style>
