import { describe, it, expect, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { CustomGlyph } from '@/core/instance/CustomGlyph'
import { useProjectStore } from '@/stores/project'
import { paramRestrictEnabled } from '@/templates/config/restrict'
import type { ICustomGlyph, IFile } from '@/core/types'

function makeGlyph(style?: string, name = '横'): ICustomGlyph {
  return {
    uuid: 'g1',
    name,
    type: 'system',
    style,
    components: [],
    parameters: [
      { uuid: 'p1', name: '竖直延伸', type: 0, value: 0, min: 0, max: 0 },
      { uuid: 'p2', name: '水平延伸', type: 0, value: 500, min: 50, max: 1000 },
    ],
  } as ICustomGlyph
}

function makeFile(tag?: string): IFile {
  return {
    uuid: 'f1',
    name: 'test',
    width: 1000,
    height: 1000,
    saved: false,
    iconsCount: 0,
    characterList: [],
    tag,
  }
}

describe('CustomGlyph.getParamRange 约束作用域', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    useProjectStore().addFile(makeFile())
    useProjectStore().selectFile('f1')
    paramRestrictEnabled.value = false
  })

  it('约束关闭：命中规则参数返回规则范围 (骨架拖拽倾斜可用)', () => {
    const g = new CustomGlyph(makeGlyph('字玩标准黑体'))
    expect(g.getParamRange('竖直延伸')).toEqual({ min: -150, max: 150 })
    // 未命中规则的参数保持原始范围
    expect(g.getParamRange('水平延伸')).toEqual({ min: 50, max: 1000 })
  })

  it('约束开启：命中规则参数返回锁定范围 (min=max=锁定值，骨架拖拽不倾斜)', () => {
    paramRestrictEnabled.value = true
    const g = new CustomGlyph(makeGlyph('字玩标准黑体'))
    // 参数无烤入 default：锁定值为当前值 0
    expect(g.getParamRange('竖直延伸')).toEqual({ min: 0, max: 0 })
    // 未命中规则的参数不受影响
    expect(g.getParamRange('水平延伸')).toEqual({ min: 50, max: 1000 })
  })

  it('约束开启 + 烤入默认值：锁定值为默认值', () => {
    paramRestrictEnabled.value = true
    const glyph = makeGlyph('字玩标准黑体')
    ;(glyph.parameters as any[]).find((p: any) => p.name === '竖直延伸').default = 0
    ;(glyph.parameters as any[]).find((p: any) => p.name === '竖直延伸').value = 120
    const g = new CustomGlyph(glyph)
    expect(g.getParamRange('竖直延伸')).toEqual({ min: 0, max: 0 })
  })

  it('默认模板工程: 约束关闭时任意风格字形同样返回规则范围', () => {
    const tagged = makeFile('字玩默认模板工程')
    tagged.uuid = 'f2'
    useProjectStore().addFile(tagged)
    useProjectStore().selectFile('f2')

    const g = new CustomGlyph(makeGlyph('测试手绘风格'))
    expect(g.getParamRange('竖直延伸')).toEqual({ min: -150, max: 150 })
  })

  it('非约束作用域: 返回原始数据范围 (0/0 保持)', () => {
    const g = new CustomGlyph(makeGlyph('手绘模板1'))
    expect(g.getParamRange('竖直延伸')).toEqual({ min: 0, max: 0 })
  })
})
