/**
 * 临时代码：打开 tag 为"字玩实验黑体"的工程时：
 * 1. 将全部 ASCII 字形（大写/小写字母、数字、英文符号）加载进字形列表（默认参数 + 对应模板脚本）
 * 2. 为工程内每个文本为单个 ASCII 字符的字符，引入一个引用对应 ASCII 字形、使用默认参数的 glyph 组件
 * 仅 dev 模式生效；后续需整段移除。
 */
import type { IComponent, ICustomGlyph, IParameter } from '@/core/types'
import { ParameterType } from '@/core/types'
import { genUUID } from '@/utils/uuid'
import { capitalLetters } from '@/templates/capital_letters'
import { lowercaseLetters } from '@/templates/lowercase_letters'
import { digits } from '@/templates/digits'
import { symbols_en, symbols_zh } from '@/templates/symbols'
import { createBaseGlyph, buildLetterOrDigitParams } from '@/features/editor/menus/templatesHandlers'
import { indentScriptBody } from '@/features/programming/glyphProgrammingUtils'

const STYLE_CAPITAL = '字玩大写字母模板'
const STYLE_LOWERCASE = '字玩小写字母模板'
const STYLE_DIGIT = '字玩数字模板'
const STYLE_SYMBOL = '字玩符号模板'

export interface AsciiGlyphEntry {
  uuid: string
  name: string
  style: string
  parameters: IParameter[]
}

/** ASCII 字符 → 对应字形定义（键为字符文本，如 'A' / 'a' / '0' / '!'） */
export interface AsciiGlyphLookup {
  byChar: Map<string, AsciiGlyphEntry>
}

function scriptUrl(relative: string): string {
  const base = import.meta.env.BASE_URL || '/'
  const nb = base.endsWith('/') ? base : `${base}/`
  // 与模板菜单 getScriptUrl 一致：脚本文件名保持原样（+ , : ; = $ " ' 中文等特殊字符
  // vite 均能按原文正常服务；encodeURIComponent 编码后（%2B 等）反而会命中 SPA 回退页，
  // 得到 HTML 而非脚本 → SyntaxError: Unexpected token '<'）。
  // 唯一例外：裸 %（unicode_0x25_%.js）会让 vite 中间件 decodeURI 抛 "URI malformed"，需转义为 %25。
  const safe = relative.split('/').map((seg) => seg.replace(/%/g, '%25')).join('/')
  return `${nb}templates/${safe}`
}

async function fetchScriptBody(url: string): Promise<string | null> {
  if (typeof fetch !== 'function') {
    if (import.meta.env.DEV) { console.warn('[addAsciiGlyphs] fetch unavailable, skip:', url) }
    return null
  }
  try {
    const res = await fetch(url, { cache: 'no-store' })
    if (!res.ok) {
      if (import.meta.env.DEV) { console.warn('[addAsciiGlyphs] script not found:', res.status, url) }
      return null
    }
    return await res.text()
  } catch (e) {
    if (import.meta.env.DEV) { console.warn('[addAsciiGlyphs] fetch failed:', url, e) }
    return null
  }
}

type AsciiTemplateDef = {
  name: string
  script_file_name?: string
  params: Array<{ name: string; default?: number; value?: number; min?: number; max?: number; type?: number; options?: any }>
  globalParams?: Array<{ name: string; default?: number; value?: number; min?: number; max?: number; type?: number; options?: any }>
}

/**
 * 确保某个 ASCII 字形定义存在（按 name + style 去重）：
 * - 已存在则复用其 uuid 与参数；
 * - 不存在则拉取模板脚本、以默认参数创建并追加到字形列表。
 * 脚本拉取失败时返回 null（该字符不引入组件）。
 */
async function ensureAsciiGlyphDef(
  glyphs: ICustomGlyph[],
  def: AsciiTemplateDef,
  style: string,
  url: string,
): Promise<AsciiGlyphEntry | null> {
  const existing = glyphs.find((g) => g.name === def.name && g.style === style)
  if (existing) {
    const parameters = Array.isArray(existing.parameters) ? (existing.parameters as IParameter[]) : []
    return { uuid: existing.uuid, name: def.name, style, parameters }
  }

  const body = await fetchScriptBody(url)
  if (!body) return null

  const uuid = genUUID()
  const parameters = buildLetterOrDigitParams(def as any)
  if (style === STYLE_SYMBOL) {
    // 与 importTemplateSymbols 的默认参数保持一致
    parameters.push(
      { uuid: genUUID(), name: '运笔样式', type: ParameterType.Enum, value: 0, options: [{ value: 0, label: '默认' }, { value: 1, label: '样式1' }] },
      { uuid: genUUID(), name: '运笔压力速率', type: ParameterType.Number, value: 1.0, min: 0, max: 2 },
    )
  }
  // 与 importTemplateSymbols 完全一致：脚本外壳带空格、参数与字形创建流程相同
  const script = `function script_${uuid.replaceAll('-', '_')} (glyph, constants, FP) {\n${indentScriptBody(body)}\n}`
  const glyph = createBaseGlyph(def.name, style, script, parameters)
  glyph.uuid = uuid
  glyphs.push(glyph)
  return { uuid, name: def.name, style, parameters }
}

/**
 * 加载全部 ASCII 字形定义（大写/小写字母、数字、英文符号）并构建 字符 → 字形 映射。
 * 就地修改传入的字形列表（不存在时创建）。
 */
export async function ensureAsciiGlyphsLoaded(
  glyphs: ICustomGlyph[] | undefined,
): Promise<{ glyphs: ICustomGlyph[]; lookup: AsciiGlyphLookup }> {
  if (!import.meta.env.DEV) return { glyphs: glyphs ?? [], lookup: { byChar: new Map() } }

  const list = Array.isArray(glyphs) ? glyphs : []
  const byChar = new Map<string, AsciiGlyphEntry>()

  // 大写字母：模板定义的 name 为小写，映射键用大写文本（如 'A' → 大写模板的 'a'）
  for (const def of capitalLetters as AsciiTemplateDef[]) {
    const entry = await ensureAsciiGlyphDef(list, def, STYLE_CAPITAL, scriptUrl(`capital_letters/${def.name}.js`))
    if (entry) byChar.set(def.name.toUpperCase(), entry)
  }
  for (const def of lowercaseLetters as AsciiTemplateDef[]) {
    const entry = await ensureAsciiGlyphDef(list, def, STYLE_LOWERCASE, scriptUrl(`lowercase_letters/${def.name}.js`))
    if (entry) byChar.set(def.name, entry)
  }
  for (const def of digits as AsciiTemplateDef[]) {
    const entry = await ensureAsciiGlyphDef(list, def, STYLE_DIGIT, scriptUrl(`digits/${def.name}.js`))
    if (entry) byChar.set(def.name, entry)
  }
  for (const def of symbols_en as AsciiTemplateDef[]) {
    // 注意：script_file_name 已含 .js 后缀（如 unicode_0x21_!.js），不能再拼一次
    const file = def.script_file_name ?? `${def.name}.js`
    const entry = await ensureAsciiGlyphDef(
      list,
      def,
      STYLE_SYMBOL,
      scriptUrl(`symbols_en/${file}`),
    )
    if (entry) byChar.set(def.name, entry)
  }
  // 与模板菜单「符号模板」一致：英文符号之外还需加载中文符号（全角标点等）
  for (const def of symbols_zh as AsciiTemplateDef[]) {
    // 注意：script_file_name 已含 .js 后缀，不能再拼一次
    const file = def.script_file_name ?? `${def.name}.js`
    const entry = await ensureAsciiGlyphDef(
      list,
      def,
      STYLE_SYMBOL,
      scriptUrl(`symbols_zh/${file}`),
    )
    if (entry) byChar.set(def.name, entry)
  }

  if (import.meta.env.DEV) {
    console.log(`[addAsciiGlyphs] ASCII 字形就绪：${byChar.size} 个字符映射（列表共 ${list.length} 个字形）`)
  }
  return { glyphs: list, lookup: { byChar } }
}

/**
 * 为文本为单个字符（字母/数字/中英文符号）且存在对应模板字形的字符，
 * 引入一个引用对应字形、使用默认参数的 glyph 组件。已存在同引用（或同名同风格）组件时不重复引入。
 */
export function introduceAsciiGlyphComponentForCharacter(
  components: IComponent[] | undefined,
  text: string | undefined,
  lookup: AsciiGlyphLookup | undefined,
): boolean {
  if (!import.meta.env.DEV) return false
  if (!lookup || !Array.isArray(components)) return false
  if (typeof text !== 'string' || text.length !== 1) return false

  const entry = lookup.byChar.get(text)
  if (!entry) return false

  const exists = components.some((c) => {
    if (!c || c.type !== 'glyph' || !c.value) return false
    const v = c.value as ICustomGlyph
    if (v.script_reference === entry.uuid) return true
    return v.name === entry.name && v.style === entry.style
  })
  if (exists) return false

  // 注意：value.uuid 必须与被引用字形定义的 uuid 一致（与笔画组件约定相同）——
  // ScriptExecutor 以 value.uuid 拼出 script_<valueUuid> 调用，而引用脚本内声明的是
  // script_<定义Uuid>，不一致会导致 ReferenceError、组件渲染为空。
  const value: ICustomGlyph = {
    uuid: entry.uuid,
    name: entry.name,
    type: 'system',
    style: entry.style,
    script_reference: entry.uuid,
    parameters: JSON.parse(JSON.stringify(entry.parameters)) as IParameter[],
    components: [],
    groups: [],
    orderedList: [],
    selectedComponentsUUIDs: [],
    view: { zoom: 100, translateX: 0, translateY: 0 },
  }
  components.push({
    uuid: genUUID(),
    type: 'glyph',
    name: entry.name,
    lock: false,
    visible: true,
    usedInCharacter: true,
    x: 0,
    y: 0,
    w: 0,
    h: 0,
    rotation: 0,
    flipX: false,
    flipY: false,
    ox: 0,
    oy: 0,
    value,
  } as unknown as IComponent)

  if (import.meta.env.DEV) {
    console.log(`[addAsciiGlyphs] 已为字符 "${text}" 引入 ASCII 字形组件 (${entry.style}/${entry.name})`)
  }
  return true
}
