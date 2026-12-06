import { describe, it, expect } from 'vitest'
import { EditorState } from '@codemirror/state'
import { javascript } from '@codemirror/lang-javascript'
import { insertNewlineAndIndent } from '@codemirror/commands'
import { indentUnit, indentOnInput } from '@codemirror/language'
import { computeNewlineInsert, indentScriptBody, normalizeFlatScriptIndent } from '@/features/programming/glyphProgrammingUtils'

const EDITOR_EXTENSIONS = [javascript(), indentUnit.of('    '), indentOnInput()]

/** 用真实的 insertNewlineAndIndent（CM keymap Enter 路径）模拟回车，返回新文档 */
function runKeymapEnter(doc: string, pos: number): string {
  const state = EditorState.create({
    doc,
    extensions: EDITOR_EXTENSIONS,
    selection: { anchor: pos },
  })
  let result = doc
  insertNewlineAndIndent({ state, dispatch: (tr) => { result = tr.state.doc.toString() } })
  return result
}

/** 用我们的兜底逻辑模拟回车 */
function runFallbackEnter(doc: string, pos: number): string {
  const state = EditorState.create({
    doc,
    extensions: EDITOR_EXTENSIONS,
    selection: { anchor: pos },
  })
  const { insert, cursor } = computeNewlineInsert(state, pos, pos)
  const next = state.update({ changes: { from: pos, to: pos, insert }, selection: { anchor: cursor } })
  return next.state.doc.toString()
}

/** 回车后光标所在的那一行（新行） */
function newLineAfterEnter(out: string, pos: number): string {
  return out.slice(pos + 1).split('\n')[0] ?? ''
}

function show(s: string) {
  return JSON.stringify(s)
}

describe('脚本编辑器回车缩进 - 真实 keymap 命令 vs 兜底逻辑（indentUnit=4空格）', () => {
  // 用户场景：默认脚本模板（函数体第一行是 tab 缩进），光标在行尾按回车
  const template = `function script_abc (glyph, constants, FP) {\n\t//Todo something\n}`

  it('keymap 路径：「{」行尾回车 → 新行 4 空格', () => {
    const pos = template.indexOf('{') + 1
    const out = runKeymapEnter(template, pos)
    console.log('[keymap] 括号行尾回车 =>', show(out))
    expect(newLineAfterEnter(out, pos)).toBe('    ')
  })

  it('keymap 路径：tab 缩进普通行行尾回车 → 新行有缩进（语言服务计算）', () => {
    const pos = template.indexOf('//Todo something') + '//Todo something'.length
    const out = runKeymapEnter(template, pos)
    console.log('[keymap] tab行行尾回车 =>', show(out))
    const nl = newLineAfterEnter(out, pos)
    console.log('[keymap] 新行 =', show(nl))
    expect(nl.length).toBeGreaterThan(0)
  })

  it('keymap 路径：4 空格缩进普通行行尾回车 → 新行 4 空格', () => {
    const doc = `function f() {\n    const a = 1\n}`
    const pos = doc.indexOf('const a = 1') + 'const a = 1'.length
    const out = runKeymapEnter(doc, pos)
    console.log('[keymap] 空格行行尾回车 =>', show(out))
    expect(newLineAfterEnter(out, pos)).toBe('    ')
  })

  it('keymap 路径：未闭合花括号的中间状态 → 新行有缩进', () => {
    const doc = `function f() {\n    const a = 1`
    const pos = doc.length
    const out = runKeymapEnter(doc, pos)
    console.log('[keymap] 未闭合花括号 行尾回车 =>', show(out))
    expect(newLineAfterEnter(out, pos)).toBe('    ')
  })

  it('兜底逻辑：「{」行尾回车 → 新行 4 空格（indentUnit facet）', () => {
    const pos = template.indexOf('{') + 1
    const out = runFallbackEnter(template, pos)
    console.log('[fallback] 括号行尾回车 =>', show(out))
    expect(newLineAfterEnter(out, pos)).toBe('    ')
  })

  it('兜底逻辑：tab 行行尾回车 → 继承 tab', () => {
    const pos = template.indexOf('//Todo something') + '//Todo something'.length
    const out = runFallbackEnter(template, pos)
    console.log('[fallback] tab行行尾回车 =>', show(out))
    expect(newLineAfterEnter(out, pos)).toBe('\t')
  })

  it('兜底逻辑：4 空格行行尾回车 → 继承 4 空格', () => {
    const doc = `function f() {\n    const a = 1\n}`
    const pos = doc.indexOf('const a = 1') + 'const a = 1'.length
    const out = runFallbackEnter(doc, pos)
    expect(newLineAfterEnter(out, pos)).toBe('    ')
  })

  it('兜底逻辑：行中间回车（拆行，新行=缩进+拆分剩余内容）', () => {
    const doc = `function f() {\n    const a = 1 + 2\n}`
    const pos = doc.indexOf('1 +') + '1 +'.length
    const out = runFallbackEnter(doc, pos)
    console.log('[fallback] 行中间回车 =>', show(out))
    expect(newLineAfterEnter(out, pos).startsWith('    ')).toBe(true)
  })

  it('indentScriptBody：模板脚本正文每行加一级 tab 缩进（模板菜单导入的缩进修复）', () => {
    const body = `const ox = 500\nconst params = {\n  horizontalSpan: glyph.getParam('水平延伸'),\n}\n\nreturn ox`
    const out = indentScriptBody(body)
    console.log('[wrap] indentScriptBody =>', show(out))
    expect(out).toBe(
      `\tconst ox = 500\n\tconst params = {\n\t  horizontalSpan: glyph.getParam('水平延伸'),\n\t}\n\n\treturn ox`,
    )
  })

  it('normalizeFlatScriptIndent：扁平字符脚本（旧包裹缺陷）→ 统一重缩进', () => {
    const flat = `function script_abc (character, constants, FP) {\n\tconst ox = 500\nconst params = {\n  w1: 360,\n}\ncharacter.addGlyphComponent({ glyphName: '耳环' })\n}`
    const out = normalizeFlatScriptIndent(flat)
    console.log('[normalize] flat char script =>', show(out))
    expect(out).toBe(
      `function script_abc (character, constants, FP) {\n\tconst ox = 500\n\tconst params = {\n\t  w1: 360,\n\t}\n\tcharacter.addGlyphComponent({ glyphName: '耳环' })\n}`,
    )
  })

  it('normalizeFlatScriptIndent：正常缩进的脚本原样返回', () => {
    const ok = `function script_abc (glyph, constants, FP) {\n\tconst ox = 500\n\tconst params = {\n\t  w1: 360,\n\t}\n\treturn ox\n}`
    expect(normalizeFlatScriptIndent(ok)).toBe(ok)
  })

  it('normalizeFlatScriptIndent：默认模板脚本原样返回', () => {
    const tpl = `function script_abc (glyph, constants, FP) {\n\t//Todo something\n}`
    expect(normalizeFlatScriptIndent(tpl)).toBe(tpl)
  })

  it('normalizeFlatScriptIndent：非 script_ 函数不处理', () => {
    const other = `function f() {\n\tconst a = 1\nconst b = 2\n}`
    expect(normalizeFlatScriptIndent(other)).toBe(other)
  })
})
