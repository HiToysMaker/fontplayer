/**
 * 验证 default-template.fpz 的 ASCII 迁移：
 * 字母/数字/符号字符的 glyph 组件能按 script_reference 解析到字形库并成功执行脚本生成组件。
 * （临时验证测试；重打包 fpz 后若数据变化可删除或调整）
 */
import { describe, it, expect, beforeAll } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { useProjectStore } from '@/stores/project'
import { executeGlyphScript } from '@/core/script/ScriptExecutor'
import { instanceManager } from '@/core/instance/InstanceManager'

const FPZ = resolve(__dirname, '../../../src-tauri/resources/default-template.fpz')

interface FpzChar {
  uuid: string
  character: { text?: string }
  components: any[]
}

function parseFpz(): { headerGlyphs: any[]; charsByUnicode: Map<number, FpzChar> } {
  const data = readFileSync(FPZ)
  const hdrLen = data.readUInt32LE(8)
  const header = JSON.parse(data.subarray(12, 12 + hdrLen).toString('utf-8'))
  const headerGlyphs = (header?.project?.glyphs as any[]) ?? []
  let o = 12 + hdrLen
  const tocCount = data.readUInt32LE(o)
  o += 4
  const toc: { uuid: string; unicode: number; payloadOffset: number; compressedLength: number }[] = []
  for (let i = 0; i < tocCount; i++) {
    const l = data.readUInt16LE(o)
    o += 2
    const uuid = data.subarray(o, o + l).toString('utf-8')
    o += l
    const unicode = data.readUInt32LE(o)
    o += 4
    const payloadOffset = Number(data.readBigUInt64LE(o))
    o += 8
    const compressedLength = data.readUInt32LE(o)
    o += 4
    toc.push({ uuid, unicode, payloadOffset, compressedLength })
  }
  const charsByUnicode = new Map<number, FpzChar>()
  for (const e of toc) {
    const chunk = data.subarray(e.payloadOffset + o, e.payloadOffset + o + e.compressedLength)
    const char = JSON.parse(gunzipSync(chunk).toString('utf-8')) as FpzChar
    charsByUnicode.set(e.unicode, char)
  }
  return { headerGlyphs, charsByUnicode }
}

describe('fpz ASCII 迁移验证', () => {
  let headerGlyphs: any[]
  let charsByUnicode: Map<number, FpzChar>

  beforeAll(() => {
    const parsed = parseFpz()
    headerGlyphs = parsed.headerGlyphs
    charsByUnicode = parsed.charsByUnicode
  })

  it('fpz 头包含字母/数字/符号字形库', () => {
    const styles = new Set(headerGlyphs.map((g: any) => g.style))
    expect(styles).toEqual(
      new Set(['字玩大写字母模板', '字玩小写字母模板', '字玩数字模板', '字玩符号模板']),
    )
  })

  it.each([
    [0x41, 'A', '字玩大写字母模板'],
    [0x61, 'a', '字玩小写字母模板'],
    [0x31, '1', '字玩数字模板'],
    [0x2c, ',', '字玩符号模板'],
    [0x3002, '。', '字玩符号模板'],
  ])('字符 %s (%s) 引用 %s 且脚本可解析执行', (unicode, text, style) => {
    const char = charsByUnicode.get(unicode)
    expect(char).toBeTruthy()
    expect(char!.character?.text).toBe(text)
    const comp = char!.components[0]
    expect(comp?.type).toBe('glyph')
    const value = comp.value
    expect(value?.style).toBe(style)
    expect(value?.script_reference).toBe(value?.uuid)
    const def = headerGlyphs.find((g: any) => g.uuid === value.script_reference)
    expect(def).toBeTruthy()
    expect(def.script).toContain(`function script_${def.uuid.replaceAll('-', '_')}`)

    // 与渲染路径一致：pinia 工程字形库 + executeGlyphScript 解析引用并执行
    setActivePinia(createPinia())
    const store = useProjectStore()
    store.addFile({ uuid: 'f1', name: 't', width: 1000, height: 1000, saved: false, iconsCount: 0, characterList: [], glyphs: headerGlyphs } as any)
    store.selectFile('f1')

    expect(() => executeGlyphScript(value, comp.uuid)).not.toThrow()
    const inst = instanceManager.getInstance(comp.uuid, () => ({}) as any, 'glyph') as any
    expect(inst).toBeTruthy()
    expect(Array.isArray(inst._components)).toBe(true)
    expect(inst._components.length).toBeGreaterThan(0)
    instanceManager.releaseTemporaryInstance(comp.uuid)
  })
})
