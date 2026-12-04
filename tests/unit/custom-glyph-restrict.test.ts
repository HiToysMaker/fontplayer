import { describe, it, expect } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { CustomGlyph } from '@/core/instance/CustomGlyph'
import { useProjectStore } from '@/stores/project'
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
  it('标准黑体字形: 命中规则参数返回规则范围 (骨架拖拽倾斜可用)', () => {
    setActivePinia(createPinia())
    useProjectStore().addFile(makeFile())
    useProjectStore().selectFile('f1')

    const g = new CustomGlyph(makeGlyph('字玩标准黑体'))
    expect(g.getParamRange('竖直延伸')).toEqual({ min: -150, max: 150 })
    // 未命中规则的参数保持原始范围
    expect(g.getParamRange('水平延伸')).toEqual({ min: 50, max: 1000 })
  })

  it('默认模板工程: 任意风格字形同样返回规则范围', () => {
    setActivePinia(createPinia())
    useProjectStore().addFile(makeFile('字玩默认模板工程'))
    useProjectStore().selectFile('f1')

    const g = new CustomGlyph(makeGlyph('测试手绘风格'))
    expect(g.getParamRange('竖直延伸')).toEqual({ min: -150, max: 150 })
  })

  it('非约束作用域: 返回原始数据范围 (0/0 保持)', () => {
    setActivePinia(createPinia())
    useProjectStore().addFile(makeFile())
    useProjectStore().selectFile('f1')

    const g = new CustomGlyph(makeGlyph('手绘模板1'))
    expect(g.getParamRange('竖直延伸')).toEqual({ min: 0, max: 0 })
  })
})
