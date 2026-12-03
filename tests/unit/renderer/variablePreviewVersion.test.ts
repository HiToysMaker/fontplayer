import { describe, it, expect } from 'vitest'
import { getContentVersion } from '@/core/font/GlyphRenderer'

function makeGlyph(overrides: any = {}): any {
  return {
    uuid: 'g-v',
    name: '测试',
    components: [
      {
        uuid: 'p1',
        type: 'pen',
        value: { points: [{ x: 1, y: 2 }, { x: 3, y: 4 }, { x: 5, y: 6 }, { x: 7, y: 8 }] },
      },
    ],
    variables: [
      {
        uuid: 'v1',
        name: '样式',
        min: 0,
        max: 1,
        default: 0,
        value: 0,
        keyframes: [
          { uuid: 'k1', value: 0, layer: '图层_1' },
          { uuid: 'k2', value: 1, layer: '图层_2' },
        ],
      },
    ],
    layers: { 图层_1: ['p1'], 图层_2: [] },
    orderedList: [{ type: 'component', uuid: 'p1' }],
    ...overrides,
  }
}

describe('getContentVersion 可变参数感知 (预览缓存失效)', () => {
  it('变量值变化 → 版本变化; 其他不变 → 版本不变', () => {
    const g = makeGlyph()
    const v0 = getContentVersion(g as any)
    g.variables[0].value = 0.5
    const v1 = getContentVersion(g as any)
    expect(v1).not.toBe(v0)
    const v2 = getContentVersion(g as any)
    expect(v2).toBe(v1)
  })
})
