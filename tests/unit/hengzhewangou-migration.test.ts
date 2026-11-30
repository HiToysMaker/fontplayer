import { describe, it, expect } from 'vitest'
import {
  migrateHengZheWanGouParamsInGlyphDefinitions_private_v1,
  migrateHengZheWanGouParamsInCharacterComponents_private_v1,
} from '@/features/temporaryScripts/fileProcessing'
import { buildShiYanStrokeParameters } from '@/templates/private/v1/strokeParamBuilder'
import { strokes } from '@/templates/private/v1/strokes'
import type { ICustomGlyph, IComponent, IParameter } from '@/core/types'
import { ParameterType } from '@/core/types'

function makeOldHengZheWanGouGlyph(style = '字玩实验黑体'): ICustomGlyph {
  return {
    uuid: 'test-uuid',
    name: '横折弯钩',
    type: 'system',
    style,
    components: [],
    parameters: [
      { uuid: 'p1', name: '横-水平延伸', type: ParameterType.Number, value: 250, min: 0, max: 1000 },
      { uuid: 'p2', name: '折-水平延伸', type: ParameterType.Number, value: 300, min: 0, max: 1000 },
      { uuid: 'p3', name: '折-竖直延伸', type: ParameterType.Number, value: 380, min: 0, max: 1000 },
      { uuid: 'p4', name: '折-弯曲度', type: ParameterType.Number, value: 1.5, min: 1, max: 2 },
      { uuid: 'p5', name: '弯-长度', type: ParameterType.Number, value: 380, min: 0, max: 1000 },
      { uuid: 'p6', name: '钩-竖直延伸', type: ParameterType.Number, value: 130, min: 0, max: 300 },
      { uuid: 'p7', name: '字重', type: ParameterType.Number, value: 100, min: 0, max: 200 },
      { uuid: 'p8', name: '参考位置', type: ParameterType.Enum, value: 2, options: [{ value: 0, label: '默认' }, { value: 2, label: '左侧（下侧）' }] },
      { uuid: 'p9', name: '起笔风格', type: ParameterType.Enum, value: 3, options: [{ value: 0, label: '无起笔样式' }, { value: 3, label: '斜切-上' }] },
    ],
  }
}

describe('migrateHengZheWanGouParams_private_v1', () => {
  it('迁移字形列表中的横折弯钩：保留语义不变参数值，重置语义变化参数', () => {
    const glyph = makeOldHengZheWanGouGlyph()
    migrateHengZheWanGouParamsInGlyphDefinitions_private_v1([glyph])

    const params = glyph.parameters as IParameter[]
    const byName = (n: string) => params.find((p) => p.name === n)

    // 保留旧值
    expect(byName('横-水平延伸')?.value).toBe(250)
    expect(byName('参考位置')?.value).toBe(2)
    expect(byName('字重')?.value).toBe(100)
    // 重置为新默认值
    expect(byName('折-弯曲度')?.value).toBe(100)
    expect(byName('钩-竖直延伸')?.value).toBe(60)
    expect(byName('起笔风格')?.value).toBe(0)
    expect(byName('起笔风格')?.options?.map((o) => o.label)).toEqual(['无起笔样式'])
    // 新增参数
    expect(byName('横-竖直延伸')?.value).toBe(0)
    expect(byName('折-弯曲游标')?.value).toBe(0.5)
    expect(byName('钩-水平延伸')?.value).toBe(60)
  })

  it('不迁移非实验黑体风格的横折弯钩', () => {
    const glyph = makeOldHengZheWanGouGlyph('字玩标准黑体')
    const before = JSON.stringify(glyph.parameters)
    migrateHengZheWanGouParamsInGlyphDefinitions_private_v1([glyph])
    expect(JSON.stringify(glyph.parameters)).toBe(before)
  })

  it('递归迁移字符组件树中的横折弯钩组件', () => {
    const stroke = strokes.find((s) => s.name === '横折弯钩')!
    const canonical = buildShiYanStrokeParameters(stroke)
    const nested: ICustomGlyph = makeOldHengZheWanGouGlyph()
    const comp: IComponent = {
      type: 'glyph',
      value: {
        ...makeOldHengZheWanGouGlyph(),
        components: [{ type: 'glyph', value: nested } as unknown as IComponent],
      } as unknown as ICustomGlyph,
    } as unknown as IComponent

    migrateHengZheWanGouParamsInCharacterComponents_private_v1([comp])

    const topParams = (comp.value as unknown as ICustomGlyph).parameters as IParameter[]
    const nestedParams = nested.parameters as IParameter[]
    const expectMigrated = (list: IParameter[]) => {
      expect(list.find((p) => p.name === '折-弯曲度')?.value).toBe(100)
      expect(list.find((p) => p.name === '钩-竖直延伸')?.value).toBe(60)
      expect(list.find((p) => p.name === '起笔风格')?.options?.map((o) => o.label)).toEqual(['无起笔样式'])
      expect(list.find((p) => p.name === '钩-水平延伸')?.value).toBe(60)
    }
    expectMigrated(topParams)
    expectMigrated(nestedParams)
    // canonical 对比：迁移后参数列表与最新规则一致
    expect(topParams.map((p) => p.name).sort()).toEqual(canonical.map((p) => p.name).sort())
  })
})
