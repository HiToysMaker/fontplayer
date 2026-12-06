import type { ICustomGlyph, IParameter } from '@/core/types'
import { EditorView } from 'codemirror'
import type { EditorState } from '@codemirror/state'
import { indentUnit } from '@codemirror/language'

/**
 * 代码编辑器选中底色：淡蓝高亮（pale），在黑色编辑底上清晰可辨为浅色区域，
 * 浅色语法文字仍保持可读。oneDark 默认 #3E4451 是深蓝灰，与黑底几乎重叠。
 * 注意：oneDark 的选中规则带 5 级类选择器（cm-focused > scroller > selectionLayer），
 * 覆盖时必须使用相同级别的选择器；另加 !important 不依赖主题挂载顺序。
 */
export function codeEditorTheme() {
  // 淡蓝高亮：想调整选中观感只改这里（越接近白=越淡，透明度越高越明显）
  const selection = 'rgba(158, 184, 235, 0.55)'
  return EditorView.theme({
    '&': { height: '100%' },
    '.cm-scroller': { overflow: 'auto' },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
      backgroundColor: selection + ' !important',
    },
  }, { dark: true })
}

/**
 * 回车缩进的 keydown 兜底：Tauri WKWebView 下 CodeMirror keymap 可能收不到 Enter 的
 * keydown（insertNewlineAndIndent 不执行）。编辑器外层 DOM 上的 keydown 监听是可靠到达的
 * （已有 Cmd+C/V 监听为证）。用 event.defaultPrevented 判断 keymap 是否已处理，避免双重缩进；
 * 三层兜底（keymap → keydown → inputHandler）互斥触发，任何环境都恰好处理一次。
 */
export function attachEnterKeydownFallback(editor: EditorView) {
  editor.dom.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return
    if (event.defaultPrevented) return
    const { from, to } = editor.state.selection.main
    const { insert, cursor } = computeNewlineInsert(editor.state, from, to)
    editor.dispatch({
      changes: { from, to, insert },
      selection: { anchor: cursor },
      userEvent: 'input.type',
      scrollIntoView: true,
    })
    event.preventDefault()
  })
}

/**
 * 计算回车时插入的文本（纯函数，便于单测）：
 * 新行继承上一行缩进；上一行以括号结尾时再进一级。
 * 缩进单位跟随上一行风格（tab 风格加 tab，空格风格加两空格）。
 */
export function computeNewlineInsert(state: EditorState, from: number, to: number) {
  const line = state.doc.lineAt(from)
  const textBefore = line.text.slice(0, from - line.from)
  const baseIndent = /^\s*/.exec(line.text)?.[0] ?? ''
  const extra = /[{\[(]\s*$/.test(textBefore) ? (baseIndent.includes('\t') ? '\t' : state.facet(indentUnit)) : ''
  const insert = '\n' + baseIndent + extra
  return { insert, cursor: from + insert.length }
}

/**
 * 回车缩进兜底：Tauri WKWebView 下 Enter 的 keydown 可能不经过 CodeMirror keymap
 * （insertNewlineAndIndent 不触发），浏览器直接插入裸换行导致新行无缩进。
 * 此 inputHandler 拦截裸 "\n"：新行继承上一行缩进；上一行以括号结尾时再进一级。
 * keymap 正常生效的环境（web）下 Enter 已被 preventDefault，不会走到这里，互不干扰。
 */
export function enterIndentHandler() {
  return EditorView.inputHandler.of((view, from, to, text) => {
    if (text !== '\n') return false
    const { insert, cursor } = computeNewlineInsert(view.state, from, to)
    view.dispatch({
      changes: { from, to, insert },
      selection: { anchor: cursor },
      userEvent: 'input.type',
      scrollIntoView: true,
    })
    return true
  })
}


export function getGlyphParametersArray(g: ICustomGlyph | null | undefined): IParameter[] {
  if (!g?.parameters) return []
  const p = g.parameters as unknown
  if (Array.isArray(p)) return p as IParameter[]
  if (
    p &&
    typeof p === 'object' &&
    Array.isArray((p as { parameters?: IParameter[] }).parameters)
  ) {
    return (p as { parameters: IParameter[] }).parameters
  }
  return []
}

/**
 * 脚本正文统一加一级缩进（tab），保留正文自身的相对缩进。
 * 用于把模板脚本包进 script_<uuid> 函数：直接 `${body}` 只缩进第一行，
 * 后续行会顶格（模板菜单导入脚本的历史缩进问题）。
 */
export function indentScriptBody(body: string): string {
  return body
    .split('\n')
    .map((line) => (line.length > 0 ? '\t' + line : line))
    .join('\n')
}

/**
 * 修正「扁平缺陷」脚本的缩进（历史数据兼容）：
 * 旧版模板菜单导入把正文直接内插，只有正文第一行带 tab、后续行全部顶格。
 * 检测该模式（函数头 + tab 首行 + 后续内容行全部顶格）后，用 indentScriptBody
 * 统一重缩进——只改变行首空白，不触碰代码内容；正常缩进的脚本原样返回。
 * 脚本编辑器加载时调用，用户一旦编辑并保存，缩进即固化回工程数据。
 */
export function normalizeFlatScriptIndent(script: string): string {
  // 贪婪匹配：正文可能含对象字面量（其闭合 } 也在行首），必须取到函数最后的 \n}
  const m = /^(function\s+script_\w+\s*\((?:glyph|character),\s*constants,\s*FP\)\s*\{\n)(\t[^\n]*\n)([\s\S]*)\n\}(\s*)$/.exec(script)
  if (!m) return script
  const restLines = m[3].split('\n')
  const contentLines = restLines.filter((l) => l.trim().length > 0)
  if (contentLines.length === 0) return script
  // 已正常缩进（正文所有内容行都以 tab 起始）→ 原样返回
  if (contentLines.every((l) => l.startsWith('\t'))) return script
  // 扁平缺陷：正文缺基础 tab（嵌套行只剩相对空格缩进），统一重缩进
  const body = m[2].replace(/^\t/, '') + m[3]
  return `${m[1]}${indentScriptBody(body)}\n}${m[4]}`
}

export function defaultGlyphScriptTemplate(uuid: string): string {
  return `function script_${uuid.replaceAll('-', '_')} (glyph, constants, FP) {\n\t//Todo something\n}`
}

export function defaultCharacterScriptTemplate(uuid: string): string {
  return `function script_${uuid.replaceAll('-', '_')} (character, constants, FP) {\n\t//Todo something\n}`
}

/**
 * 判断脚本是否为默认空模板（只有注释，无可执行语句）
 * 默认模板格式：function script_UUID(glyph|character, constants, FP) { ... }
 * 其中 UUID 将原 uuid 中的 '-' 替换为 '_'
 */
export function isDefaultScriptTemplate(script: string): boolean {
  if (!script || typeof script !== 'string') return false

  // 尝试匹配函数头：function script_<underscored_uuid>(<params>) { <body> }
  // UUID 由 Date.now()-Math.random().toString(36) 生成，经 replaceAll('-', '_') 后含 0-9 a-z _
  const match = script.match(
    /^function\s+script_\w+\([^)]*\)\s*\{([\s\S]*)\}\s*$/,
  )
  if (!match) return false

  const body = match[1].trim()

  // 空函数体
  if (body === '') return true

  // 仅包含 //Todo something 或 // Todo something 注释
  if (/^\/\/\s*Todo\s*something\s*$/i.test(body)) return true

  // 仅包含注释行和空白行
  const lines = body.split('\n')
  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed === '') continue
    if (/^\/\//.test(trimmed)) continue
    // 存在非注释代码
    return false
  }

  return true
}
