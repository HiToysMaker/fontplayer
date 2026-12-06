import { describe, it, expect } from 'vitest'
import { EditorView, basicSetup } from 'codemirror'
import { javascript } from '@codemirror/lang-javascript'
import { oneDark } from '@codemirror/theme-one-dark'
import { codeEditorTheme } from '@/features/programming/glyphProgrammingUtils'

function setup() {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const view = new EditorView({
    doc: 'function f() {\n  const a = 1\n}',
    // 与编辑器实际配置一致：我方主题在 oneDark 之前（CM 倒序挂载 → 我方规则在样式表靠后 → 胜出）
    extensions: [basicSetup, javascript(), codeEditorTheme(), oneDark],
    parent: host,
  })
  return { host, view }
}

function selectionRuleOrder(): Array<{ selector: string; color: string }> {
  const rules: Array<{ selector: string; color: string }> = []
  for (const style of Array.from(document.querySelectorAll('style'))) {
    const css = style.textContent || ''
    const re = /([^{}]*selectionBackground[^{}]*)\{([^{}]*)\}/g
    let m: RegExpExecArray | null
    while ((m = re.exec(css))) {
      const selector = m[1].trim()
      const color = (m[2].match(/background(?:-color)?:\s*([^;]+)/) || [])[1]?.trim() || ''
      rules.push({ selector, color })
    }
  }
  return rules
}

describe('脚本编辑器选中色 - 实际生成的 CSS 与 DOM', () => {
  it('我方选中色规则带 !important 且为淡蓝高亮（不依赖挂载顺序）', () => {
    setup()
    const rules = selectionRuleOrder()
    rules.forEach((r, i) => console.log(`[style] #${i}:`, r.selector, '=>', r.color))
    const mine = rules.find((r) => r.color.includes('158, 184, 235, 0.55'))
    console.log('[style] 我方规则:', mine)
    expect(mine).toBeTruthy()
    expect(mine!.color).toContain('!important')
  })

  it('编辑器元素上同时挂载了两个主题类', () => {
    const { view } = setup()
    console.log('[style] editor 类名:', view.dom.className)
    expect(view.dom.className.split(' ').length).toBeGreaterThan(3)
  })
})
