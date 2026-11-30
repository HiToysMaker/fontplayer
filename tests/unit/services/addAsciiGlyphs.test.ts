import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  ensureAsciiGlyphsLoaded,
  introduceAsciiGlyphComponentForCharacter,
  type AsciiGlyphLookup,
} from '@/features/temporaryScripts/addAsciiGlyphs'
import type { ICustomGlyph, IComponent } from '@/core/types'

const fakeFetch = vi.fn(async (url: string) => {
  // 去掉 ?v= 时间戳查询后再检查；与真实 dev server 一致：.js.js 双后缀应 404
  const path = String(url).split('?')[0]!
  if (!path.endsWith('.js') || path.endsWith('.js.js')) {
    return { ok: false, status: 404, text: async () => '' } as unknown as Response
  }
  return { ok: true, status: 200, text: async () => 'const ox = 500\nconst oy = 500' } as unknown as Response
})

describe('addAsciiGlyphs', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', fakeFetch)
    fakeFetch.mockClear()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('加载全部 ASCII 字形定义并构建 char→字形 映射', async () => {
    const glyphs: ICustomGlyph[] = []
    const { glyphs: out, lookup } = await ensureAsciiGlyphsLoaded(glyphs)

    // 大写 26 + 小写 26 + 数字 10 + 英文符号 23 + 中文符号 23（与模板菜单符号模板一致）
    expect(out.length).toBeGreaterThanOrEqual(26 + 26 + 10 + 46)
    const byStyle = new Map<string, number>()
    for (const g of out) byStyle.set(g.style, (byStyle.get(g.style) ?? 0) + 1)
    expect(byStyle.get('字玩大写字母模板')).toBe(26)
    expect(byStyle.get('字玩小写字母模板')).toBe(26)
    expect(byStyle.get('字玩数字模板')).toBe(10)
    expect(byStyle.get('字玩符号模板')).toBe(46)

    expect(lookup.byChar.get('A')?.style).toBe('字玩大写字母模板')
    expect(lookup.byChar.get('A')?.name).toBe('a')
    expect(lookup.byChar.get('a')?.style).toBe('字玩小写字母模板')
    expect(lookup.byChar.get('0')?.style).toBe('字玩数字模板')
    expect(lookup.byChar.get('!')?.style).toBe('字玩符号模板')
    // 中文符号（全角标点）也随菜单全量加载
    expect(lookup.byChar.get('《')?.style).toBe('字玩符号模板')
    expect(lookup.byChar.get('，')?.style).toBe('字玩符号模板')
    // 符号默认参数与 importTemplateSymbols 一致
    const bang = out.find((g) => g.name === '!' && g.style === '字玩符号模板')
    expect(bang?.parameters?.some((p) => p.name === '运笔样式')).toBe(true)
    expect(bang?.parameters?.some((p) => p.name === '运笔压力速率')).toBe(true)
    // 每个字形都有内联脚本
    expect(out.every((g) => typeof g.script === 'string' && g.script.length > 0)).toBe(true)

    // URL 规则：特殊字符保持原样（与菜单 getScriptUrl 一致），仅裸 % 转义为 %25
    const urls = fakeFetch.mock.calls.map((c) => String(c[0]))
    expect(urls.find((u) => u.includes('0x2b'))).toContain('unicode_0x2b_+.js')
    expect(urls.find((u) => u.includes('0x2b'))).not.toContain('%2B')
    expect(urls.find((u) => u.includes('0x2c'))).toContain('unicode_0x2c_,.js')
    expect(urls.find((u) => u.includes('0x3a'))).toContain('unicode_0x3a_:.js')
    expect(urls.find((u) => u.includes('0x25'))).toContain('unicode_0x25_%25.js')
  })

  it('重复加载不复用创建（按 name+style 去重）', async () => {
    const glyphs: ICustomGlyph[] = []
    const first = await ensureAsciiGlyphsLoaded(glyphs)
    const before = first.glyphs.length
    const uuidsBefore = new Set(first.glyphs.map((g) => g.uuid))
    const second = await ensureAsciiGlyphsLoaded(first.glyphs)
    expect(second.glyphs.length).toBe(before)
    expect(second.glyphs.every((g) => uuidsBefore.has(g.uuid))).toBe(true)
    expect(second.lookup.byChar.get('A')?.uuid).toBe(first.lookup.byChar.get('A')?.uuid)
  })

  it('为单个字符引入默认参数组件（含中文符号），且不重复引入', () => {
    const entry = {
      uuid: 'glyph-A',
      name: 'a',
      style: '字玩大写字母模板',
      parameters: [{ uuid: 'p1', name: 'h1', type: 0, value: 750, min: 0, max: 1000 }],
    }
    const zhEntry = {
      uuid: 'glyph-zh',
      name: '《',
      style: '字玩符号模板',
      parameters: [{ uuid: 'p2', name: 'h1', type: 0, value: 500, min: 0, max: 1000 }],
    }
    const lookup: AsciiGlyphLookup = { byChar: new Map([['A', entry], ['《', zhEntry]]) }
    const components: IComponent[] = []

    expect(introduceAsciiGlyphComponentForCharacter(components, 'A', lookup)).toBe(true)
    expect(components.length).toBe(1)
    const comp = components[0] as any
    expect(comp.type).toBe('glyph')
    expect(comp.value?.script_reference).toBe('glyph-A')
    // value.uuid 必须与被引用定义 uuid 一致（ScriptExecutor 按 value.uuid 拼脚本函数名）
    expect(comp.value?.uuid).toBe('glyph-A')
    expect(comp.value?.parameters?.[0]?.value).toBe(750)
    expect(comp.ox).toBe(0)
    expect(comp.oy).toBe(0)

    // 二次引入被去重
    expect(introduceAsciiGlyphComponentForCharacter(components, 'A', lookup)).toBe(false)
    expect(components.length).toBe(1)

    // 中文符号（如《）只要有对应模板字形也应引入
    expect(introduceAsciiGlyphComponentForCharacter(components, '《', lookup)).toBe(true)
    expect(components.length).toBe(2)
    expect((components[1] as any).value?.script_reference).toBe('glyph-zh')

    // 无映射的字符不引入
    expect(introduceAsciiGlyphComponentForCharacter(components, '汉', lookup)).toBe(false)
    expect(introduceAsciiGlyphComponentForCharacter(components, 'AB', lookup)).toBe(false)
    expect(introduceAsciiGlyphComponentForCharacter(components, '@', lookup)).toBe(false)
    expect(components.length).toBe(2)
  })
})
