/**
 * 默认模板 ASCII 迁移：将 字玩内置模板.json 中字母/数字/符号字符的
 * 思源黑体钢笔轮廓组件替换为「字玩内置模板」字形引用（与模板菜单导入
 * 字母/数字/符号模板一致：默认参数 + 默认位置，script_reference 引用字形库）。
 *
 * 用法（fontplayer_refactor 根目录）：
 *   npx tsx scripts/migrate-default-template-ascii.mts
 *   npm run pack:template
 *
 * FONTPLAYER_TEMPLATE_SOURCE — 覆盖输入 JSON 路径
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { capitalLetters } from '@/templates/capital_letters'
import { lowercaseLetters } from '@/templates/lowercase_letters'
import { digits } from '@/templates/digits'
import { symbols_en, symbols_zh } from '@/templates/symbols'
import { ParameterType } from '@/core/types'
import { genUUID } from '@/utils/uuid'

const __dirname = dirname(fileURLToPath(import.meta.url))
const repoRoot = join(__dirname, '..')
const defaultInput = join(repoRoot, '..', 'data_processing_scripts', 'data', '字玩内置模板.json')
const inputPath = process.env.FONTPLAYER_TEMPLATE_SOURCE || defaultInput
const publicTemplates = join(repoRoot, 'public', 'templates')

const STYLE_CAPITAL = '字玩大写字母模板'
const STYLE_LOWERCASE = '字玩小写字母模板'
const STYLE_DIGIT = '字玩数字模板'
const STYLE_SYMBOL = '字玩符号模板'

type TemplateDef = {
  name: string
  script_file_name?: string
  params: Array<{ name: string; default?: number; value?: number; min?: number; max?: number; type?: number; options?: any[] }>
  globalParams?: Array<{ name: string; default?: number; value?: number; min?: number; max?: number; type?: number; options?: any[] }>
}

interface GlyphEntry {
  uuid: string
  name: string
  style: string
  parameters: any[]
  script: string
}

function indentScriptBody(body: string): string {
  return body
    .split('\n')
    .map((line) => (line.length > 0 ? '\t' + line : line))
    .join('\n')
}

/** 与 templatesHandlers.buildLetterOrDigitParams 一致 */
function buildLetterOrDigitParams(def: TemplateDef): any[] {
  const parameters: any[] = []
  for (const param of def.params) {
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
  if (def.globalParams) {
    for (const param of def.globalParams) {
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

/** 与模板菜单 importTemplateSymbols 一致：符号额外追加运笔样式/运笔压力速率 */
function appendSymbolExtraParams(parameters: any[], maxRate: number): void {
  parameters.push(
    {
      uuid: genUUID(),
      name: '运笔样式',
      type: ParameterType.Enum,
      value: 0,
      options: [
        { value: 0, label: '默认' },
        { value: 1, label: '样式1' },
      ],
    },
    { uuid: genUUID(), name: '运笔压力速率', type: ParameterType.Number, value: 1.0, min: 0, max: maxRate },
  )
}

function readScriptBody(relative: string): string | null {
  const p = join(publicTemplates, relative)
  if (!existsSync(p)) {
    console.error(`[migrate-ascii] 脚本不存在: ${relative}`)
    return null
  }
  return readFileSync(p, 'utf-8')
}

/** 构建单个字形库条目（与模板菜单导入 createBaseGlyph 一致） */
function buildGlyphDef(def: TemplateDef, style: string, scriptPath: string, symbolMaxRate?: number): GlyphEntry | null {
  const body = readScriptBody(scriptPath)
  if (body === null) return null
  const uuid = genUUID()
  const parameters = buildLetterOrDigitParams(def)
  if (symbolMaxRate !== undefined) appendSymbolExtraParams(parameters, symbolMaxRate)
  const script = `function script_${uuid.replaceAll('-', '_')} (glyph, constants, FP) {\n${indentScriptBody(body)}\n}`
  return { uuid, name: def.name, style, parameters, script }
}

function main(): void {
  const project = JSON.parse(readFileSync(inputPath, 'utf-8'))
  const characterList = project?.file?.characterList as any[] | undefined
  if (!Array.isArray(characterList)) {
    console.error('[migrate-ascii] characterList 不存在')
    process.exit(1)
  }
  const existingGlyphs = (project.glyphs as any[]) ?? []

  const byChar = new Map<string, GlyphEntry>()
  const newGlyphs: GlyphEntry[] = []
  const skippedScripts: string[] = []

  // 大写字母：模板 name 为小写，字符键用大写
  for (const def of capitalLetters as TemplateDef[]) {
    const entry = buildGlyphDef(def, STYLE_CAPITAL, `capital_letters/${def.name}.js`)
    if (entry) {
      byChar.set(def.name.toUpperCase(), entry)
      newGlyphs.push(entry)
    } else skippedScripts.push(`capital_letters/${def.name}.js`)
  }
  for (const def of lowercaseLetters as TemplateDef[]) {
    const entry = buildGlyphDef(def, STYLE_LOWERCASE, `lowercase_letters/${def.name}.js`)
    if (entry) {
      byChar.set(def.name, entry)
      newGlyphs.push(entry)
    } else skippedScripts.push(`lowercase_letters/${def.name}.js`)
  }
  for (const def of digits as TemplateDef[]) {
    const entry = buildGlyphDef(def, STYLE_DIGIT, `digits/${def.name}.js`)
    if (entry) {
      byChar.set(def.name, entry)
      newGlyphs.push(entry)
    } else skippedScripts.push(`digits/${def.name}.js`)
  }
  for (const def of symbols_en as TemplateDef[]) {
    const file = def.script_file_name ?? `${def.name}.js`
    const entry = buildGlyphDef(def, STYLE_SYMBOL, `symbols_en/${file}`, 2)
    if (entry) {
      byChar.set(def.name, entry)
      newGlyphs.push(entry)
    } else skippedScripts.push(`symbols_en/${file}`)
  }
  for (const def of symbols_zh as TemplateDef[]) {
    const file = def.script_file_name ?? `${def.name}.js`
    const entry = buildGlyphDef(def, STYLE_SYMBOL, `symbols_zh/${file}`, 10)
    if (entry) {
      byChar.set(def.name, entry)
      newGlyphs.push(entry)
    } else skippedScripts.push(`symbols_zh/${file}`)
  }

  console.log(`[migrate-ascii] 字形库条目: ${newGlyphs.length} (${byChar.size} 个字符映射)`)

  // 字形库去重：先移除旧迁移产生的同风格字形，再追加（幂等重跑）
  const styles = new Set([STYLE_CAPITAL, STYLE_LOWERCASE, STYLE_DIGIT, STYLE_SYMBOL])
  const kept = existingGlyphs.filter((g: any) => !styles.has(g?.style))
  project.glyphs = [...kept, ...newGlyphs]
  console.log(`[migrate-ascii] glyphs: ${existingGlyphs.length} -> ${project.glyphs.length}`)

  // 替换字符组件
  let replaced = 0
  const replacedByStyle = new Map<string, number>()
  const unmatched: string[] = []
  for (const char of characterList) {
    const text = char?.character?.text
    if (typeof text !== 'string' || text.length !== 1) continue
    const entry = byChar.get(text)
    if (!entry) continue

    const compUuid = genUUID()
    char.components = [
      {
        uuid: compUuid,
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
        value: {
          uuid: entry.uuid,
          name: entry.name,
          type: 'system',
          style: entry.style,
          script_reference: entry.uuid,
          parameters: JSON.parse(JSON.stringify(entry.parameters)),
          components: [],
          groups: [],
          orderedList: [],
          selectedComponentsUUIDs: [],
          view: { zoom: 100, translateX: 0, translateY: 0 },
        },
      },
    ]
    char.orderedList = [{ type: 'component', uuid: compUuid }]
    if (char.script) delete char.script
    replaced++
    replacedByStyle.set(entry.style, (replacedByStyle.get(entry.style) ?? 0) + 1)
  }

  console.log(`[migrate-ascii] 替换字符: ${replaced}`)
  for (const [style, n] of replacedByStyle) console.log(`   ${style}: ${n}`)

  // 列出单字符但无模板映射的字符（保持原思源黑体轮廓）
  const noTemplateChars = new Set<string>()
  for (const char of characterList) {
    const text = char?.character?.text
    if (typeof text !== 'string' || text.length !== 1) continue
    if (byChar.has(text)) continue
    noTemplateChars.add(text)
  }
  if (noTemplateChars.size > 0) {
    console.log(`[migrate-ascii] 无模板保持原样的单字符 (${noTemplateChars.size}):`, [...noTemplateChars].join(' '))
  }
  if (skippedScripts.length > 0) {
    console.log(`[migrate-ascii] 脚本缺失跳过: ${skippedScripts.length}`)
    for (const s of skippedScripts) console.log(`   ${s}`)
  }

  writeFileSync(inputPath, JSON.stringify(project), 'utf-8')
  console.log(`[migrate-ascii] 已写回: ${inputPath}`)
}

main()
