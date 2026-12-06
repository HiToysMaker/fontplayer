/**
 * 模板菜单处理逻辑
 * 参考原工程 templatesHandlers，适配重构工程的 Store 与字形数据结构。
 * 不实现：导入模板、测试模板1(朴韵简隶)、字玩腾云体(test4)。
 */

import { useProjectStore } from '@/stores/project'
import { useEditorStore } from '@/stores/editor'
import type { ICustomGlyph, IGlyphComponent, IParameter, ICharacterFileLite, ICharacterFileMetadata, ICharacterInfo } from '@/core/types'
import { CustomGlyph } from '@/core/instance/CustomGlyph'
import { instanceManager } from '@/core/instance/InstanceManager'
import { PictureImportPipelineService } from '@/features/editor/services/PictureImportPipelineService'
import { indentScriptBody } from '@/features/programming/glyphProgrammingUtils'
import { i18n } from '@/i18n'
import { withWebBusy } from '@/features/editor/services/webBusy'

// 模板导入进程级互斥：web 慢网络下导入需要数秒，加载期间重复点击菜单会并行执行
// 同一导入，产生重复数据。导入进行中后续点击直接忽略（桌面端本地加载瞬间完成，无感知）
let templateImportRunning = false

/** 是否有模板导入正在进行（供外层菜单在调用前判断本次调用是否会被忽略，避免误弹成功提示） */
export function isTemplateImportRunning(): boolean {
  return templateImportRunning
}
async function runTemplateImport(fn: () => Promise<void>): Promise<void> {
  if (templateImportRunning) return
  templateImportRunning = true
  try {
    await fn()
  } finally {
    templateImportRunning = false
  }
}
import { assetUrl } from '@/utils/assetUrl'
import { strokeFnMap } from '@/templates/strokeFnMap'
import { ParameterType, EditStatus } from '@/core/types'
import { characterDataManager } from '@/core/storage/CharacterDataManager'
import { glyphSkeletonBindFromRefGlyph, skeletonToBones } from '@/features/glyphSkeletonBind'
import { measurePenComponentsWeight, syncWeightParamToMeasured } from '@/features/glyphWeight'
import { bindSkeletonForVariables } from '@/features/skeletonVariableBind'
import { executeGlyphScript, executeCharacterScript } from '@/core/script/ScriptExecutor'
import { getBound } from '@/core/utils/math'
import { genUUID } from '@/utils/uuid'
import { hei_strokes, kai_strokes, li_strokes } from '@/templates/strokes_1'
import { lowercaseLetters } from '@/templates/lowercase_letters'
import { capitalLetters } from '@/templates/capital_letters'
import { digits } from '@/templates/digits'
import { symbols_en, symbols_zh } from '@/templates/symbols'
import { strokes } from '@/templates/private/v1/strokes'
import { paramsFromStroke, buildShiYanStrokeParameters } from '@/templates/private/v1/strokeParamBuilder'
import { applyRestrictRuleMinMaxToGlyph } from '@/templates/config/restrict'
import { ensureStrokeParamCompatibility } from '@/features/strokeStyleReplace'

function getScriptUrl(path: string): string {
  // 追加时间戳戳穿 HTTP 缓存：WKWebView 对 no-cache 的遵从不可靠，
  // 曾导致「改了脚本但模板导入仍是旧内容」的随机缓存问题
  // assetUrl：web 子路径部署（如 /online-demo/）时自动带 base 前缀
  const url = assetUrl(path)
  return `${url}${url.includes('?') ? '&' : '?'}v=${Date.now()}`
}

export function ensureStrokeGlyphs(file: any) {
  if (!file.stroke_glyphs) file.stroke_glyphs = []
}
function ensureGlyphs(file: any) {
  if (!file.glyphs) file.glyphs = []
}
function ensureCompGlyphs(file: any) {
  if (!file.comp_glyphs) file.comp_glyphs = []
}

export function createBaseGlyph(name: string, style: string, script: string, parameters: IParameter[]): ICustomGlyph {
  return {
    uuid: genUUID(),
    name,
    type: 'system',
    components: [],
    groups: [],
    orderedList: [],
    selectedComponentsUUIDs: [],
    view: { zoom: 100, translateX: 0, translateY: 0 },
    parameters,
    joints: [],
    script,
    style,
  }
}

function buildCharacterInfo(width: number): ICharacterInfo {
  const size = width || 1000
  const centerSquareSize = size / 3
  return {
    gridSettings: {
      dx: 0,
      dy: 0,
      centerSquareSize,
      size,
      default: true,
      initialGrid: {
        dx: 0, dy: 0, dx1: 0, dx2: 0, dx3: 0, dx4: 0,
        dy1: 0, dy2: 0, dy3: 0, dy4: 0,
        ox: 500, oy: 500, width: 1000, height: 1000, centerSquareScale: 1,
      },
      currentGrid: {
        dx: 0, dy: 0, dx1: 0, dx2: 0, dx3: 0, dx4: 0,
        dy1: 0, dy2: 0, dy3: 0, dy4: 0,
        ox: 500, oy: 500, width: 1000, height: 1000, centerSquareScale: 1,
      },
    },
    useSkeletonGrid: false,
    layout: '',
    layoutTree: [],
  }
}

function toIconUnicodeString(index: number): string {
  const base = 0xf000
  const code = base + index
  return 'U+' + code.toString(16).toUpperCase()
}

function addRefPositionParam(parameters: IParameter[]) {
  parameters.push({
    uuid: genUUID(),
    name: '参考位置',
    type: ParameterType.Enum,
    value: 0,
    options: [
      { value: 0, label: '默认' },
      { value: 1, label: '右侧（上侧）' },
      { value: 2, label: '左侧（下侧）' },
    ],
  })
}
function addHeiStrokeExtraParams(parameters: IParameter[]) {
  addRefPositionParam(parameters)
  parameters.push(
    { uuid: genUUID(), name: '起笔风格', type: ParameterType.Enum, value: 2, options: [{ value: 0, label: '无起笔样式' }, { value: 1, label: '凸笔起笔' }, { value: 2, label: '凸笔圆角起笔' }] },
    { uuid: genUUID(), name: '起笔数值', type: ParameterType.Number, value: 1, min: 0, max: 2 },
    { uuid: genUUID(), name: '转角风格', type: ParameterType.Enum, value: 1, options: [{ value: 0, label: '默认转角样式' }, { value: 1, label: '转角圆滑凸起' }] },
    { uuid: genUUID(), name: '转角数值', type: ParameterType.Number, value: 1, min: 1, max: 2 },
    { uuid: genUUID(), name: '字重变化', type: ParameterType.Number, value: 0, min: 0, max: 2 },
    { uuid: genUUID(), name: '弯曲程度', type: ParameterType.Number, value: 1, min: 0, max: 2 },
  )
}
function strokesPublicBaseUrl(): string {
  const base = import.meta.env.BASE_URL || '/'
  return base.endsWith('/') ? base : `${base}/`
}

function loadImageFromUrl(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error(`图片加载失败: ${url}`))
    img.src = url
  })
}

export function appendPenComponentsToGlyph(glyph: ICustomGlyph, components: IGlyphComponent[]) {
  for (const c of components) {
    glyph.components.push(c)
    glyph.orderedList.push({ type: 'component', uuid: c.uuid })
  }
}

export function handDrawnTemplateParameters(stroke: (typeof hei_strokes)[number]): IParameter[] {
  const parameters = paramsFromStroke(stroke)
  addRefPositionParam(parameters)
  parameters.push({
    uuid: genUUID(),
    name: '弯曲程度',
    type: ParameterType.Number,
    value: 1,
    min: 0,
    max: 2,
  })
  return parameters
}

function addKaiLiExtraParams(parameters: IParameter[], 字重Default: number) {
  addRefPositionParam(parameters)
  parameters.push(
    { uuid: genUUID(), name: '起笔风格', type: ParameterType.Enum, value: 1, options: [{ value: 0, label: '无起笔样式' }, { value: 1, label: '衬线起笔' }] },
    { uuid: genUUID(), name: '起笔数值', type: ParameterType.Number, value: 1, min: 1, max: 3 },
    { uuid: genUUID(), name: '收笔风格', type: ParameterType.Enum, value: 1, options: [{ value: 0, label: '无收笔样式' }, { value: 1, label: '衬线收笔' }] },
    { uuid: genUUID(), name: '收笔数值', type: ParameterType.Number, value: 1, min: 1, max: 3 },
    { uuid: genUUID(), name: '转角风格', type: ParameterType.Enum, value: 1, options: [{ value: 0, label: '默认转角样式' }, { value: 1, label: '衬线转角' }] },
    { uuid: genUUID(), name: '转角数值', type: ParameterType.Number, value: 1, min: 1, max: 3 },
    { uuid: genUUID(), name: '字重变化', type: ParameterType.Number, value: 0, min: 0, max: 2 },
    { uuid: genUUID(), name: '弯曲程度', type: ParameterType.Number, value: 1, min: 0, max: 2 },
  )
  const 字重 = parameters.find(p => p.name === '字重')
  if (字重) 字重.value = 字重Default
}

export async function importTemplate2(): Promise<void>{
  return runTemplateImport(() => withWebBusy(async () => {

  const projectStore = useProjectStore()
  const editorStore = useEditorStore()
  const file = projectStore.selectedFile
  if (!file) return
  ensureStrokeGlyphs(file)
  for (let i = 0; i < hei_strokes.length; i++) {
    const stroke = hei_strokes[i]
    const { name, params } = stroke
    const uuid = genUUID()
    const parameters = paramsFromStroke(stroke)
    addHeiStrokeExtraParams(parameters)
    const res = await fetch(getScriptUrl(`/templates/templates2/${name}.js`), { cache: "no-store" })
    const stroke_script = await res.text()
    const glyph = createBaseGlyph(
      name,
      '字玩标准黑体',
      `function script_${uuid.replaceAll('-', '_')} (glyph, constants, FP) {\n${indentScriptBody(stroke_script)}\n}`,
      parameters,
    )
    glyph.uuid = uuid
    // 标准黑体笔画：延伸参数 min/max 修正为 restrict 规则约束值
    applyRestrictRuleMinMaxToGlyph(glyph)
    file.stroke_glyphs!.push(glyph)
  }
  projectStore.markFileUnsaved(file.uuid)
  editorStore.setEditStatus(EditStatus.StrokeGlyphList)

  }, i18n.global.t('menus.templates.test2')))
}

export async function importTemplate3(): Promise<void>{
  return runTemplateImport(() => withWebBusy(async () => {

  const projectStore = useProjectStore()
  const editorStore = useEditorStore()
  const file = projectStore.selectedFile
  if (!file) return
  ensureStrokeGlyphs(file)

  const entries: { glyph: ICustomGlyph; name: string }[] = []
  for (let i = 0; i < hei_strokes.length; i++) {
    const stroke = hei_strokes[i]
    const { name } = stroke
    const glyph = createBaseGlyph(name, '测试手绘风格', '', [])
    file.stroke_glyphs!.push(glyph)
    entries.push({ glyph, name })
  }

  const base = strokesPublicBaseUrl()
  const total = entries.length
  projectStore.loading = true
  projectStore.loadingTotal = Math.max(1, total)
  projectStore.loadingProgress = 0
  projectStore.loadingMessage = '正在导入测试手绘模板（识别轮廓与骨架绑定）…'

  try {
    for (let i = 0; i < entries.length; i++) {
      const { glyph, name } = entries[i]
      const url = `${base}strokes/${encodeURIComponent(name)}.png`
      const res = await fetch(url)
      if (!res.ok) {
        throw new Error(`无法加载笔画图: ${url} (${res.status})`)
      }
      const blob = await res.blob()
      const objectUrl = URL.createObjectURL(blob)
      try {
        const img = await loadImageFromUrl(objectUrl)
        const components = PictureImportPipelineService.traceHandDrawnImageToPenComponents(img)
        appendPenComponentsToGlyph(glyph, components)
      } finally {
        URL.revokeObjectURL(objectUrl)
      }

      const strokeDef = hei_strokes.find(s => s.name === name)
      if (strokeDef) {
        glyph.parameters = handDrawnTemplateParameters(strokeDef)
      }
      glyph.skeleton = {
        type: name,
        ox: 0,
        oy: 0,
        dynamicWeight: false,
      }

      const strokeFn = strokeFnMap[name as keyof typeof strokeFnMap]
      if (strokeFn) {
        const inst = instanceManager.acquireTemporaryInstance(
          glyph.uuid,
          () => new CustomGlyph(glyph),
          'glyph',
        ) as CustomGlyph
        try {
          strokeFn.instanceBasicGlyph(glyph, inst)
          strokeFn.bindSkeletonGlyph(glyph)
          strokeFn.updateSkeletonListenerAfterBind(inst)
        } finally {
          instanceManager.releaseTemporaryInstance(glyph.uuid)
        }
      } else {
        if (import.meta.env.DEV) { console.warn(`[importTemplate3] strokeFnMap 中无笔画类型: ${name}`) }
      }

      projectStore.loadingProgress = i + 1
    }
  } finally {
    projectStore.loading = false
    projectStore.loadingProgress = 0
    projectStore.loadingTotal = 0
    projectStore.loadingMessage = ''
  }

  projectStore.markFileUnsaved(file.uuid)
  editorStore.setEditStatus(EditStatus.StrokeGlyphList)

  }, i18n.global.t('menus.templates.test3')))
}

export async function importTemplate5(): Promise<void>{
  return runTemplateImport(() => withWebBusy(async () => {

  const projectStore = useProjectStore()
  const editorStore = useEditorStore()
  const file = projectStore.selectedFile
  if (!file) return
  ensureStrokeGlyphs(file)
  for (let i = 0; i < hei_strokes.length; i++) {
    const stroke = hei_strokes[i]
    const { name, params } = stroke
    const uuid = genUUID()
    const parameters = paramsFromStroke(stroke)
    parameters.push({ uuid: genUUID(), name: '竖横比', type: ParameterType.Number, value: 3, min: 1, max: 5 })
    addRefPositionParam(parameters)
    parameters.push(
      { uuid: genUUID(), name: '起笔风格', type: ParameterType.Enum, value: 1, options: [{ value: 0, label: '无起笔样式' }, { value: 1, label: '衬线起笔' }] },
      { uuid: genUUID(), name: '起笔数值', type: ParameterType.Number, value: 2, min: 1, max: 3 },
      { uuid: genUUID(), name: '收笔风格', type: ParameterType.Enum, value: 1, options: [{ value: 0, label: '无收笔样式' }, { value: 1, label: '衬线收笔' }] },
      { uuid: genUUID(), name: '收笔数值', type: ParameterType.Number, value: 2, min: 1, max: 3 },
      { uuid: genUUID(), name: '转角风格', type: ParameterType.Enum, value: 1, options: [{ value: 0, label: '默认转角样式' }, { value: 1, label: '衬线转角' }] },
      { uuid: genUUID(), name: '转角数值', type: ParameterType.Number, value: 2, min: 1, max: 3 },
      { uuid: genUUID(), name: '字重变化', type: ParameterType.Number, value: 0, min: 0, max: 2 },
      { uuid: genUUID(), name: '弯曲程度', type: ParameterType.Number, value: 1, min: 0, max: 2 },
    )
    const res = await fetch(getScriptUrl(`/templates/stroke_template_song/${name}.js`), { cache: "no-store" })
    const stroke_script = await res.text()
    const glyph = createBaseGlyph(
      name,
      '字玩标准宋体',
      `function script_${uuid.replaceAll('-', '_')} (glyph, constants, FP) {\n${indentScriptBody(stroke_script)}\n}`,
      parameters,
    )
    glyph.uuid = uuid
    // 兼容处理：宋体脚本读取的参数名与 strokes 数据存在别名（originParam「竖-长度」等、
    // 弯曲度→弯曲游标），补上别名参数，避免脚本 getParam 拿 undefined 产生 NaN 空笔画
    ensureStrokeParamCompatibility(glyph)
    // 标准宋体笔画：延伸参数 min/max 修正为 restrict 规则约束值
    applyRestrictRuleMinMaxToGlyph(glyph)
    file.stroke_glyphs!.push(glyph)
  }
  projectStore.markFileUnsaved(file.uuid)
  editorStore.setEditStatus(EditStatus.StrokeGlyphList)

  }, i18n.global.t('menus.templates.test5')))
}

export async function importTemplate6(): Promise<void>{
  return runTemplateImport(() => withWebBusy(async () => {

  const projectStore = useProjectStore()
  const editorStore = useEditorStore()
  const file = projectStore.selectedFile
  if (!file) return
  ensureStrokeGlyphs(file)
  for (let i = 0; i < kai_strokes.length; i++) {
    const stroke = kai_strokes[i]
    const { name, params } = stroke
    const uuid = genUUID()
    const parameters = paramsFromStroke(stroke)
    const 字重 = parameters.find(p => p.name === '字重')
    if (字重) 字重.value = 35
    addKaiLiExtraParams(parameters, 35)
    const res = await fetch(getScriptUrl(`/templates/stroke_template_fangsong/${name}.js`), { cache: "no-store" })
    const stroke_script = await res.text()
    const glyph = createBaseGlyph(
      name,
      '字玩标准仿宋',
      `function script_${uuid.replaceAll('-', '_')} (glyph, constants, FP) {\n${indentScriptBody(stroke_script)}\n}`,
      parameters,
    )
    glyph.uuid = uuid
    file.stroke_glyphs!.push(glyph)
  }
  projectStore.markFileUnsaved(file.uuid)
  editorStore.setEditStatus(EditStatus.StrokeGlyphList)

  }, i18n.global.t('menus.templates.test6')))
}

export async function importTemplate7(): Promise<void>{
  return runTemplateImport(() => withWebBusy(async () => {

  const projectStore = useProjectStore()
  const editorStore = useEditorStore()
  const file = projectStore.selectedFile
  if (!file) return
  ensureStrokeGlyphs(file)
  for (let i = 0; i < kai_strokes.length; i++) {
    const stroke = kai_strokes[i]
    const { name, params } = stroke
    const uuid = genUUID()
    const parameters = paramsFromStroke(stroke)
    const 字重 = parameters.find(p => p.name === '字重')
    if (字重) 字重.value = 60
    addKaiLiExtraParams(parameters, 60)
    const res = await fetch(getScriptUrl(`/templates/stroke_template_kai/${name}.js`), { cache: "no-store" })
    const stroke_script = await res.text()
    const glyph = createBaseGlyph(
      name,
      '字玩标准楷体',
      `function script_${uuid.replaceAll('-', '_')} (glyph, constants, FP) {\n${indentScriptBody(stroke_script)}\n}`,
      parameters,
    )
    glyph.uuid = uuid
    file.stroke_glyphs!.push(glyph)
  }
  projectStore.markFileUnsaved(file.uuid)
  editorStore.setEditStatus(EditStatus.StrokeGlyphList)

  }, i18n.global.t('menus.templates.test7')))
}

export async function importTemplate8(): Promise<void>{
  return runTemplateImport(() => withWebBusy(async () => {

  const projectStore = useProjectStore()
  const editorStore = useEditorStore()
  const file = projectStore.selectedFile
  if (!file) return
  ensureStrokeGlyphs(file)
  for (let i = 0; i < li_strokes.length; i++) {
    const stroke = li_strokes[i]
    const { name, params } = stroke
    const uuid = genUUID()
    const parameters = paramsFromStroke(stroke)
    const 字重 = parameters.find(p => p.name === '字重')
    if (字重) 字重.value = 35
    addKaiLiExtraParams(parameters, 35)
    const res = await fetch(getScriptUrl(`/templates/stroke_template_li/${name}.js`), { cache: "no-store" })
    const stroke_script = await res.text()
    const glyph = createBaseGlyph(
      name,
      '字玩标准隶书',
      `function script_${uuid.replaceAll('-', '_')} (glyph, constants, FP) {\n${indentScriptBody(stroke_script)}\n}`,
      parameters,
    )
    glyph.uuid = uuid
    file.stroke_glyphs!.push(glyph)
  }
  projectStore.markFileUnsaved(file.uuid)
  editorStore.setEditStatus(EditStatus.StrokeGlyphList)

  }, i18n.global.t('menus.templates.test8')))
}

export function buildLetterOrDigitParams(
  item: { params: Array<{ name: string; default?: number; value?: number; min?: number; max?: number; type?: number; options?: any }>; globalParams?: Array<{ name: string; default?: number; value?: number; min?: number; max?: number; type?: number; options?: any }> },
): IParameter[] {
  const parameters: IParameter[] = []
  for (const param of item.params) {
    const def = param.default ?? (param as any).value
    parameters.push({
      uuid: genUUID(),
      name: param.name,
      type: ParameterType.Number,
      value: def,
      min: param.min ?? 0,
      max: param.max ?? 1000,
    })
  }
  if (item.globalParams) {
    for (const param of item.globalParams) {
      const def = param.default ?? (param as any).value
      if ((param as any).type === ParameterType.Enum) {
        parameters.push({
          uuid: genUUID(),
          name: param.name,
          type: ParameterType.Enum,
          value: def,
          options: (param as any).options,
        })
      } else {
        parameters.push({
          uuid: genUUID(),
          name: param.name,
          type: (param as any).type ?? ParameterType.Number,
          value: def,
          min: param.min ?? 0,
          max: param.max ?? 1000,
        })
      }
    }
  }
  return parameters
}

export async function importTemplateDigits(): Promise<void>{
  return runTemplateImport(() => withWebBusy(async () => {

  const projectStore = useProjectStore()
  const editorStore = useEditorStore()
  const file = projectStore.selectedFile
  if (!file) return
  ensureGlyphs(file)
  for (let i = 0; i < digits.length; i++) {
    const digit = digits[i]
    const { name } = digit
    const uuid = genUUID()
    const parameters = buildLetterOrDigitParams(digit)
    const res = await fetch(getScriptUrl(`/templates/digits/${name}.js`), { cache: "no-store" })
    const letter_script = await res.text()
    const glyph = createBaseGlyph(
      name,
      '字玩数字模板',
      `function script_${uuid.replaceAll('-', '_')} (glyph, constants, FP) {\n${indentScriptBody(letter_script)}\n}`,
      parameters,
    )
    glyph.uuid = uuid
    file.glyphs!.push(glyph)
  }
  projectStore.markFileUnsaved(file.uuid)
  editorStore.setEditStatus(EditStatus.GlyphList)

  }, i18n.global.t('menus.templates.digits')))
}

export async function importTemplateLetters(): Promise<void>{
  return runTemplateImport(() => withWebBusy(async () => {

  const projectStore = useProjectStore()
  const editorStore = useEditorStore()
  const file = projectStore.selectedFile
  if (!file) return
  ensureGlyphs(file)
  for (let i = 0; i < lowercaseLetters.length; i++) {
    const letter = lowercaseLetters[i]
    const { name } = letter
    const uuid = genUUID()
    const parameters = buildLetterOrDigitParams(letter)
    const res = await fetch(getScriptUrl(`/templates/lowercase_letters/${name}.js`), { cache: "no-store" })
    const letter_script = await res.text()
    const glyph = createBaseGlyph(
      name,
      '字玩小写字母模板',
      `function script_${uuid.replaceAll('-', '_')} (glyph, constants, FP) {\n${indentScriptBody(letter_script)}\n}`,
      parameters,
    )
    glyph.uuid = uuid
    file.glyphs!.push(glyph)
  }
  for (let i = 0; i < capitalLetters.length; i++) {
    const letter = capitalLetters[i]
    const { name } = letter
    const uuid = genUUID()
    const parameters = buildLetterOrDigitParams(letter)
    const res = await fetch(getScriptUrl(`/templates/capital_letters/${name}.js`), { cache: "no-store" })
    const letter_script = await res.text()
    const glyph = createBaseGlyph(
      name,
      '字玩大写字母模板',
      `function script_${uuid.replaceAll('-', '_')} (glyph, constants, FP) {\n${indentScriptBody(letter_script)}\n}`,
      parameters,
    )
    glyph.uuid = uuid
    file.glyphs!.push(glyph)
  }
  projectStore.markFileUnsaved(file.uuid)
  editorStore.setEditStatus(EditStatus.GlyphList)

  }, i18n.global.t('menus.templates.letters')))
}

export async function importTemplateSymbols(): Promise<void>{
  return runTemplateImport(() => withWebBusy(async () => {

  const projectStore = useProjectStore()
  const editorStore = useEditorStore()
  const file = projectStore.selectedFile
  if (!file) return
  ensureGlyphs(file)
  for (let i = 0; i < symbols_en.length; i++) {
    const symbol = symbols_en[i]
    const uuid = genUUID()
    const parameters = buildLetterOrDigitParams(symbol)
    parameters.push(
      { uuid: genUUID(), name: '运笔样式', type: ParameterType.Enum, value: 0, options: [{ value: 0, label: '默认' }, { value: 1, label: '样式1' }] },
      { uuid: genUUID(), name: '运笔压力速率', type: ParameterType.Number, value: 1.0, min: 0, max: 2 },
    )
    const res = await fetch(getScriptUrl(`/templates/symbols_en/${symbol.script_file_name}`), { cache: "no-store" })
    const letter_script = await res.text()
    const glyph = createBaseGlyph(
      symbol.name,
      '字玩符号模板',
      `function script_${uuid.replaceAll('-', '_')} (glyph, constants, FP) {\n${indentScriptBody(letter_script)}\n}`,
      parameters,
    )
    glyph.uuid = uuid
    file.glyphs!.push(glyph)
  }
  for (let i = 0; i < symbols_zh.length; i++) {
    const symbol = symbols_zh[i]
    const uuid = genUUID()
    const parameters = buildLetterOrDigitParams(symbol)
    parameters.push(
      { uuid: genUUID(), name: '运笔样式', type: ParameterType.Enum, value: 0, options: [{ value: 0, label: '默认' }, { value: 1, label: '样式1' }] },
      { uuid: genUUID(), name: '运笔压力速率', type: ParameterType.Number, value: 1.0, min: 0, max: 10 },
    )
    const res = await fetch(getScriptUrl(`/templates/symbols_zh/${symbol.script_file_name}`), { cache: "no-store" })
    const letter_script = await res.text()
    const glyph = createBaseGlyph(
      symbol.name,
      '字玩符号模板',
      `function script_${uuid.replaceAll('-', '_')} (glyph, constants, FP) {\n${indentScriptBody(letter_script)}\n}`,
      parameters,
    )
    glyph.uuid = uuid
    file.glyphs!.push(glyph)
  }
  projectStore.markFileUnsaved(file.uuid)
  editorStore.setEditStatus(EditStatus.GlyphList)

  }, i18n.global.t('menus.templates.symbols')))
}

export async function importTemplateTest(): Promise<void>{
  return runTemplateImport(() => withWebBusy(async () => {

  const projectStore = useProjectStore()
  const editorStore = useEditorStore()
  const file = projectStore.selectedFile
  if (!file) return
  ensureStrokeGlyphs(file)
  for (let i = 0; i < strokes.length; i++) {
    const stroke = strokes[i]
    const { name } = stroke
    const uuid = genUUID()

    // 基础参数 + 通用参数 + 按笔画类型规则（统一封装在 private/v1/strokeParamBuilder）
    const parameters = buildShiYanStrokeParameters(stroke)

    const res = await fetch(getScriptUrl(`/templates/private/v1/${name}.js`), { cache: "no-store" })
    const stroke_script = await res.text()
    const glyph = createBaseGlyph(
      name,
      '测试笔画模板',
      `function script_${uuid.replaceAll('-', '_')} (glyph, constants, FP) {\n${indentScriptBody(stroke_script)}\n}`,
      parameters,
    )
    glyph.uuid = uuid
    file.stroke_glyphs!.push(glyph)
  }
  // ===== 识别 shapes 图片，生成"测试笔画模板1"字形骨架绑定 =====
  const hasShiYan = file.stroke_glyphs!.some((g: any) => g.style === '字玩实验黑体')
  const refStyleTag = hasShiYan ? '字玩实验黑体' : '测试笔画模板'
  if (hasShiYan) {
    file.stroke_glyphs = file.stroke_glyphs!.filter((g: any) => g.style !== '测试笔画模板')
  }

  const shapeNames = strokes.map((s: any) => s.name)
  const shapeTotal = shapeNames.length
  projectStore.loading = true
  projectStore.loadingTotal = Math.max(1, shapeTotal)
  projectStore.loadingProgress = 0
  projectStore.loadingMessage = '正在识别笔画图形并绑定骨架…'

  try {
    for (let i = 0; i < shapeNames.length; i++) {
      const name = shapeNames[i]
      const shapeUrl = getScriptUrl(`/templates/private/v1/shapes/${encodeURIComponent(name)}.png`)
      let img: HTMLImageElement
      try {
        const shapeRes = await fetch(shapeUrl)
        if (!shapeRes.ok) { projectStore.loadingProgress = i + 1; continue }
        const blob = await shapeRes.blob()
        const objectUrl = URL.createObjectURL(blob)
        try { img = await loadImageFromUrl(objectUrl) }
        finally { URL.revokeObjectURL(objectUrl) }
      } catch { projectStore.loadingProgress = i + 1; continue }

      let allComponents: IGlyphComponent[]
      try {
        allComponents = PictureImportPipelineService.traceHandDrawnImageToPenComponents(img, {
          maxError: 5,        // 贝塞尔拟合误差，越小越平滑（UI 中对应"平滑"滑块）
          dropThreshold: 4,   // 过滤点数过少的轮廓
          minPolylineLength: 200, // 最小轮廓折线总长
        })
      }
      catch { projectStore.loadingProgress = i + 1; continue }
      if (!allComponents.length) { projectStore.loadingProgress = i + 1; continue }

      let mainComp = allComponents[0]
      let maxArea = 0
      for (const c of allComponents) {
        if (c.type !== 'pen') continue
        const pts = (c.value as any)?.points
        if (!pts?.length) continue
        const b = getBound(pts)
        const area = b.w * b.h
        if (area > maxArea) { maxArea = area; mainComp = c }
      }

      const newUuid = genUUID()
      const refGlyph = file.stroke_glyphs!.find((g: any) => g.style === refStyleTag && g.name === name)
      if (!refGlyph) { projectStore.loadingProgress = i + 1; continue }

      const newParams: IParameter[] = JSON.parse(JSON.stringify(refGlyph.parameters || []))
      const refScript = refGlyph.script || ''
      const adaptedScript = refScript.replace(
        new RegExp(`script_${refGlyph.uuid.replaceAll('-', '_')}`, 'g'),
        `script_${newUuid.replaceAll('-', '_')}`
      )

      const newGlyph: ICustomGlyph = {
        uuid: newUuid, name, type: 'system',
        components: [{ ...mainComp } as any],
        groups: [], orderedList: [{ type: 'component', uuid: mainComp.uuid }],
        selectedComponentsUUIDs: [],
        view: { zoom: 100, translateX: 0, translateY: 0 },
        parameters: newParams, joints: [], script: '',
        style: '测试笔画模板1',
        skeleton: {
          type: 'glyphSkeleton', ox: 0, oy: 0,
          referenceGlyphUUID: refGlyph.uuid,
          referenceGlyphData: {
            name: refGlyph.name,
            parameters: JSON.parse(JSON.stringify(newParams)),
            script: refScript, adaptedScript,
          },
          boneSegmentsPerRefLine: 5,
        },
      }

      const savedScript = newGlyph.script
      newGlyph.script = adaptedScript
      newGlyph.script_reference = undefined
      try { executeGlyphScript(newGlyph, newUuid, { ignoreTempDataGuard: true }) }
      finally { newGlyph.script = savedScript }

      const inst = instanceManager.acquireTemporaryInstance(
        newUuid, () => new CustomGlyph(newGlyph), 'glyph',
      ) as unknown as CustomGlyph
      try {
        inst._components = []
        const bindRefData = (newGlyph.skeleton as any).referenceGlyphData
        if (bindRefData) { glyphSkeletonBindFromRefGlyph(inst as any, bindRefData, 5) }
      } finally { instanceManager.releaseTemporaryInstance(newUuid) }

      file.stroke_glyphs!.push(newGlyph)
      projectStore.loadingProgress = i + 1
    }
  } finally {
    projectStore.loading = false
    projectStore.loadingProgress = 0
    projectStore.loadingTotal = 0
    projectStore.loadingMessage = ''
  }

  projectStore.markFileUnsaved(file.uuid)
  editorStore.setEditStatus(EditStatus.StrokeGlyphList)

  }, i18n.global.t('menus.templates.test')))
}

export async function importTemplateIcons(): Promise<void>{
  return runTemplateImport(() => withWebBusy(async () => {

  const projectStore = useProjectStore()
  const editorStore = useEditorStore()
  const file = projectStore.selectedFile
  if (!file) return
  ensureCompGlyphs(file)

  // 硬编码的已有图标名称
  const hardcodedIconNames = ['脸型', '发型1', '胸像', '头帘1', '花瓣1', '可变换脸型']

  // 从 src/templates/private/icons_v1/ 动态发现 v1 图标参数文件
  const v1IconModules = import.meta.glob<{
    params: Record<string, { name: string; default: number; min?: number; max?: number }>
  }>('/src/templates/private/icons_v1/*.ts')
  const v1IconNames = Object.keys(v1IconModules).map((path) => {
    const fileName = path.split('/').pop()!
    return fileName.replace(/\.ts$/, '')
  })

  if (import.meta.env.DEV) {
    console.log(
      `[importTemplateIcons] Discovered ${v1IconNames.length} v1 icon(s):`,
      v1IconNames,
    )
  }

  // 合并所有图标名称
  const iconNames = [...hardcodedIconNames, ...v1IconNames]

  for (const name of iconNames) {
    const uuid = genUUID()
    const isV1 = v1IconNames.includes(name)

    // 获取参数定义（v1 用 glob 导入，已有图标用动态 import）
    let rawParams: Record<string, { name: string; default: number; min?: number; max?: number }>
    if (isV1) {
      const modulePath = Object.keys(v1IconModules).find((p) => p.endsWith(`/${name}.ts`))
      if (!modulePath) {
        if (import.meta.env.DEV) {
          console.warn(`[importTemplateIcons] v1 module not found for: ${name}`)
        }
        continue
      }
      const paramsModule = await v1IconModules[modulePath]()
      rawParams = paramsModule.params || {}
    } else {
      const paramsModule = await import(`@/templates/private/icons/${name}.ts`)
      rawParams = paramsModule.params || {}
    }

    const parameters: IParameter[] = Object.values(rawParams).map((p) => ({
      uuid: genUUID(),
      name: p.name,
      type: ParameterType.Number,
      value: p.default,
      min: p.min ?? 0,
      max: p.max === 0 ? 0 : (p.max ?? 1000),
    }))

    // 从 public/templates/private/icons/ 获取脚本
    const scriptPath = getScriptUrl(`/templates/private/icons/${name}.js`)
    const res = await fetch(scriptPath)
    if (!res.ok) {
      if (import.meta.env.DEV) {
        console.warn(`[importTemplateIcons] Script not found (${res.status}): ${scriptPath}`)
      }
      continue
    }
    const scriptBody = await res.text()

    const glyph = createBaseGlyph(
      name,
      '图标模板',
      `function script_${uuid.replaceAll('-', '_')} (glyph, constants, FP) {\n${indentScriptBody(scriptBody)}\n}`,
      parameters,
    )
    glyph.uuid = uuid
    file.comp_glyphs!.push(glyph)
  }

  // --- 从 icons_v1/chars/ 动态遍历，自动创建图标字符 ---
  const charsModules = import.meta.glob<{
    params: Record<string, { name: string; default: number; min?: number; max?: number }>
  }>('/src/templates/private/icons_v1/chars/*.ts')

  const charNames = Object.keys(charsModules).map((path) => {
    const fileName = path.split('/').pop()!
    return fileName.replace(/\.ts$/, '')
  })

  if (import.meta.env.DEV) {
    console.log(
      `[importTemplateIcons] Discovered ${charNames.length} char(s):`,
      charNames,
    )
  }

  for (const name of charNames) {
    const modulePath = Object.keys(charsModules).find((p) => p.endsWith(`/${name}.ts`))
    if (!modulePath) {
      if (import.meta.env.DEV) {
        console.warn(`[importTemplateIcons] char module not found for: ${name}`)
      }
      continue
    }

    const paramsModule = await charsModules[modulePath]()
    const rawParams = paramsModule.params || {}

    const parameters: IParameter[] = Object.values(rawParams).map((p) => ({
      uuid: genUUID(),
      name: p.name,
      type: ParameterType.Number,
      value: p.default,
      min: p.min ?? 0,
      max: p.max === 0 ? 0 : (p.max ?? 1000),
    }))

    // 从 public/templates/private/icons/ 获取字符脚本
    const scriptPath = getScriptUrl(`/templates/private/icons/${name}.js`)
    const res = await fetch(scriptPath)
    if (!res.ok) {
      if (import.meta.env.DEV) {
        console.warn(`[importTemplateIcons] Char script not found (${res.status}): ${scriptPath}`)
      }
      continue
    }
    const scriptBody = await res.text()

    const iconIndex = file.iconsCount || 0
    const characterUUID = genUUID()
    const fileUUID = genUUID()

    const characterLite: ICharacterFileLite = {
      uuid: fileUUID,
      type: 'icon',
      character: {
        uuid: characterUUID,
        text: name,
        unicode: toIconUnicodeString(iconIndex),
      },
      components: [],
      groups: [],
      orderedList: [],
      view: { zoom: 100, translateX: 0, translateY: 0 },
      info: buildCharacterInfo(file.width),
      selectedComponentsTree: [],
      selectedComponentsUUIDs: [],
      script: `function script_${fileUUID.replaceAll('-', '_')}(character, constants, FP) {\n${indentScriptBody(scriptBody)}\n}`,
      parameters,
    }

    const metadata: ICharacterFileMetadata = {
      uuid: characterLite.uuid,
      type: characterLite.type,
      character: characterLite.character,
    }

    // 执行字符脚本以填充 components（预览需要脚本生成的组件）
    if (import.meta.env.DEV) {
      console.log(
        `[importTemplateIcons] Before script exec for "${name}": ` +
        `hasScript=${!!characterLite.script}, ` +
        `scriptLen=${characterLite.script?.length || 0}, ` +
        `scriptStart=${characterLite.script?.substring(0, 120) || '(none)'}, ` +
        `paramsCount=${characterLite.parameters?.length || 0}, ` +
        `charUUID=${characterLite.uuid?.slice(0, 8)}`
      )
    }
    try {
      executeCharacterScript(characterLite)
      if (import.meta.env.DEV) {
        console.log(
          `[importTemplateIcons] Script executed for "${name}": ` +
          `components=${characterLite.components.length}, ` +
          `orderedList=${characterLite.orderedList?.length || 0}, ` +
          `comp names: [${characterLite.components.map((c: any) => `${c.name}(${c.value?.name || c.value?.type || '?'})`).join(', ')}]`
        )
      }
    } catch (e) {
      if (import.meta.env.DEV) {
        console.warn(`[importTemplateIcons] Character script execution FAILED for "${name}":`, e)
      }
    }

    // 先存储到 IndexedDB，再添加到 characterList
    // 必须保证此顺序：若先 push 到 characterList，Vue 响应式更新时 VirtualCharacterList
    // 的 updateVisibleItems() 会从 IndexedDB 加载字符数据，但此时数据尚未写入，
    // loadFullCharacter 返回 null 后 fallback 为 components: [] 的空对象，导致列表预览空白
    await characterDataManager.storeCharacters(file.uuid, [characterLite])

    if (import.meta.env.DEV) {
      // 验证存储后能否正确读回
      const verifyLoad = await characterDataManager.loadCharacter(file.uuid, characterLite.uuid)
      console.log(
        `[importTemplateIcons] Stored & verified "${name}": ` +
        `stored_components=${characterLite.components.length}, ` +
        `loaded_components=${verifyLoad?.components?.length || 0}`
      )
    }

    // 替换数组引用：字符列表 computed 按引用变化响应（原地 push 不会触发列表刷新）
    file.characterList = [...file.characterList, metadata]
    file.iconsCount = (file.iconsCount || 0) + 1
  }

  projectStore.markFileUnsaved(file.uuid)

  // 导入图标模板后，若有创建字符则切换到字符列表视图展示导入结果
  if (charNames.length > 0) {
    editorStore.setEditStatus(EditStatus.CharacterList)
  } else {
    editorStore.setEditStatus(EditStatus.CompGlyphList)
  }

  }, i18n.global.t('menus.templates.icons')))
}

/**
 * 模板包为瘦身剥离了骨架运行时绑定数据 (skeletonBindData); 导入后现场重建绑定,
 * 否则 applySkeletonTransformation 无绑定数据直接跳过 → 改骨架参数轮廓不跟随。
 */
export function rebuildSkeletonBindForImportedGlyph(g: ICustomGlyph): void {
  const strokeFn = (strokeFnMap as any)[g.name]
  if (!strokeFn || !g.skeleton) return
  const inst = instanceManager.acquireTemporaryInstance(
    g.uuid,
    () => new CustomGlyph(g),
    'glyph',
  ) as any
  try {
    strokeFn.instanceBasicGlyph(g, inst)
    const penComponents = (g.components || []).filter((c: any) => c.type === 'pen')
    const measured = measurePenComponentsWeight(penComponents, skeletonToBones(inst.getSkeleton()))
    if (measured > 0) {
      const wp = (g.parameters as any[] | undefined)?.find((x: any) => x?.name === '字重')
      if (wp) syncWeightParamToMeasured(wp, measured)
      g.skeleton.originWeight = measured
      strokeFn.instanceBasicGlyph(g, inst)
    }
    strokeFn.bindSkeletonGlyph(g)
    bindSkeletonForVariables(g)
    const postMeasured = measurePenComponentsWeight(
      penComponents,
      g.skeleton.skeletonBindData?.bones || [],
    )
    if (postMeasured > 0) {
      g.skeleton.originWeight = postMeasured
      const wp = (g.parameters as any[] | undefined)?.find((x: any) => x?.name === '字重')
      if (wp) syncWeightParamToMeasured(wp, postMeasured)
    }
    g.skeleton.onSkeletonBind = false
  } finally {
    instanceManager.releaseTemporaryInstance(g.uuid)
  }
}

/**
 * 字玩手绘模板（笔画）: 从 public/templates/hand_drawn_strokes.json 加载
 * v7 打包的全部手绘笔画字形 (含样式变量/骨架绑定/字重100/字玩风格 tag)。
 * 同名笔画先移除再写入 (幂等重导)。
 */
export async function importTemplateHandDrawn(): Promise<void>{
  return runTemplateImport(() => withWebBusy(async () => {

  const projectStore = useProjectStore()
  const editorStore = useEditorStore()
  const file = projectStore.selectedFile
  if (!file) return
  ensureStrokeGlyphs(file)

  projectStore.loading = true
  projectStore.loadingMessage = '正在加载字玩手绘模板（笔画）…'
  try {
    const base = strokesPublicBaseUrl()
    const res = await fetch(`${base}templates/hand_drawn_strokes.json`, { cache: 'no-store' })
    if (!res.ok) {
      throw new Error(`无法加载手绘模板数据: ${res.status}`)
    }
    const data = await res.json()
    const glyphs: ICustomGlyph[] = Array.isArray(data?.stroke_glyphs) ? data.stroke_glyphs : []
    if (glyphs.length === 0) {
      throw new Error('手绘模板数据为空')
    }
    projectStore.loadingTotal = Math.max(1, glyphs.length)
    let idx = 0
    for (const g of glyphs) {
      // 仅替换同名**同风格**的字形 (重复导入同一模板 = 刷新);
      // 不同风格的同名笔画 (字玩标准黑体/手绘模板1/手绘模板2) 共存, 不得互相覆盖
      const existingIdx = (file.stroke_glyphs as ICustomGlyph[]).findIndex(
        (x) => x.name === g.name && (x.style ?? '') === (g.style ?? ''),
      )
      if (existingIdx !== -1) file.stroke_glyphs!.splice(existingIdx, 1)
      file.stroke_glyphs!.push(g)

      // 现场重建骨架绑定 (模板包已剥离运行时绑定数据)
      rebuildSkeletonBindForImportedGlyph(g)
      idx++
      projectStore.loadingProgress = idx
      if (idx % 8 === 7) {
        await new Promise((r) => setTimeout(r, 0))
      }
    }
    projectStore.markFileUnsaved(file.uuid)
    editorStore.setEditStatus(EditStatus.StrokeGlyphList)
  } finally {
    projectStore.loading = false
    projectStore.loadingMessage = ''
    projectStore.loadingTotal = 0
    projectStore.loadingProgress = 0
  }

  }, i18n.global.t('menus.templates.hand_drawn')))
}

export const templateHandlers: Record<string, () => Promise<void>> = {
  'template-2': importTemplate2,
  'template-3': importTemplate3,
  'template-5': importTemplate5,
  'template-6': importTemplate6,
  'template-7': importTemplate7,
  'template-8': importTemplate8,
  'template-hand-drawn': importTemplateHandDrawn,
  'template-digits': importTemplateDigits,
  'template-letters': importTemplateLetters,
  'template-symbols': importTemplateSymbols,
  'template-test': importTemplateTest,
  'template-icons': importTemplateIcons,
}
