import { describe, it, expect } from 'vitest'
import {
  getRestrictRuleMinMax,
  isRestrictScope,
  applyRestrictRuleMinMaxToGlyph,
  applyRestrictOverrideToComponentTree,
  DEFAULT_TEMPLATE_PROJECT_TAG,
} from '@/templates/config/restrict'

describe('getRestrictRuleMinMax', () => {
  it('默认模板工程命中规则时返回规则 min/max', () => {
    const r = getRestrictRuleMinMax(DEFAULT_TEMPLATE_PROJECT_TAG, undefined, '横', '竖直延伸')
    expect(r).toEqual({ min: -150, max: 150 })
  })

  it('标准黑体/标准宋体模板笔画（任意工程）命中规则', () => {
    expect(getRestrictRuleMinMax(undefined, '字玩标准黑体', '横', '竖直延伸')).toEqual({ min: -150, max: 150 })
    expect(getRestrictRuleMinMax('', '字玩标准宋体', '横', '竖直延伸')).toEqual({ min: -150, max: 150 })
    expect(getRestrictRuleMinMax(undefined, '字玩标准黑体', '横折钩', '折-水平延伸')).toEqual({ min: -150, max: 150 })
  })

  it('非约束作用域始终返回 null（使用原始数据）', () => {
    expect(getRestrictRuleMinMax(undefined, undefined, '横', '竖直延伸')).toBeNull()
    expect(getRestrictRuleMinMax('', '', '横', '竖直延伸')).toBeNull()
    expect(getRestrictRuleMinMax('AI功能测试', '测试手绘风格', '横', '竖直延伸')).toBeNull()
    expect(getRestrictRuleMinMax('字玩标准黑体', '手绘模板1', '横', '竖直延伸')).toBeNull()
  })

  it('字形名或参数名未命中规则时返回 null', () => {
    // 横 规则只约束 竖直延伸，不约束 水平延伸
    expect(getRestrictRuleMinMax(DEFAULT_TEMPLATE_PROJECT_TAG, undefined, '横', '水平延伸')).toBeNull()
    // 未知字形
    expect(getRestrictRuleMinMax(DEFAULT_TEMPLATE_PROJECT_TAG, undefined, '撇', '竖直延伸')).toBeNull()
    // 不命中规则的参数（起笔数值等）
    expect(getRestrictRuleMinMax(undefined, '字玩标准黑体', '横', '起笔数值')).toBeNull()
    expect(getRestrictRuleMinMax(DEFAULT_TEMPLATE_PROJECT_TAG, undefined, '', '竖直延伸')).toBeNull()
    expect(getRestrictRuleMinMax(DEFAULT_TEMPLATE_PROJECT_TAG, undefined, '横', '')).toBeNull()
  })
})

describe('isRestrictScope', () => {
  it('默认模板工程或约束模板风格返回 true', () => {
    expect(isRestrictScope(DEFAULT_TEMPLATE_PROJECT_TAG, undefined)).toBe(true)
    expect(isRestrictScope(undefined, '字玩标准黑体')).toBe(true)
    expect(isRestrictScope('', '字玩标准宋体')).toBe(true)
  })

  it('其他工程/风格返回 false', () => {
    expect(isRestrictScope(undefined, undefined)).toBe(false)
    expect(isRestrictScope('AI功能测试', '手绘模板1')).toBe(false)
    expect(isRestrictScope(undefined, '字玩实验黑体')).toBe(false)
  })
})

describe('applyRestrictRuleMinMaxToGlyph', () => {
  it('命中规则的字形参数 min/max 被修正为规则值', () => {
    const glyph = {
      name: '横',
      style: '字玩标准黑体',
      parameters: [
        { uuid: 'p1', name: '水平延伸', value: 500, min: 50, max: 1000 },
        { uuid: 'p2', name: '竖直延伸', value: 0, min: 0, max: 0 },
      ],
    }
    applyRestrictRuleMinMaxToGlyph(glyph)
    expect(glyph.parameters[0]).toMatchObject({ min: 50, max: 1000 })
    expect(glyph.parameters[1]).toMatchObject({ min: -150, max: 150 })
  })

  it('命中规则的字形参数烤入约束默认值（仅首次）', () => {
    const glyph = {
      name: '横',
      parameters: [{ uuid: 'p1', name: '竖直延伸', value: 0, min: 0, max: 0 }],
    }
    applyRestrictRuleMinMaxToGlyph(glyph)
    expect(glyph.parameters[0].default).toBe(0)
    // 用户编辑后再次应用（如重新加载）不覆盖已烤入的默认值
    glyph.parameters[0].value = 100
    applyRestrictRuleMinMaxToGlyph(glyph)
    expect(glyph.parameters[0].default).toBe(0)
    expect(glyph.parameters[0].value).toBe(100)
  })

  it('未命中规则的字形不做修改', () => {
    const glyph = {
      name: '未知字形',
      parameters: [{ uuid: 'p1', name: '竖直延伸', value: 0, min: 0, max: 0 }],
    }
    applyRestrictRuleMinMaxToGlyph(glyph)
    expect(glyph.parameters[0]).toMatchObject({ min: 0, max: 0 })
    expect(glyph.parameters[0].default).toBeUndefined()
  })
})

describe('applyRestrictOverrideToComponentTree', () => {
  it('约束模板风格的字形组件被修正 min/max 并烤入默认值，递归子字形', () => {
    const components = [
      {
        type: 'glyph',
        value: {
          name: '横',
          style: '字玩标准黑体',
          parameters: [{ uuid: 'p1', name: '竖直延伸', value: 0, min: 0, max: 0 }],
          components: [
            {
              type: 'glyph',
              value: {
                name: '竖',
                style: '字玩标准宋体',
                parameters: [{ uuid: 'p2', name: '水平延伸', value: 30, min: 0, max: 0 }],
                components: [],
              },
            },
          ],
        },
      },
      { type: 'pen', value: {} },
    ]
    applyRestrictOverrideToComponentTree(components)
    const heng = components[0].value as any
    expect(heng.parameters[0]).toMatchObject({ min: -150, max: 150, default: 0 })
    const shu = heng.components[0].value as any
    expect(shu.parameters[0]).toMatchObject({ min: -150, max: 150, default: 30 })
  })

  it('非约束模板风格的字形组件不做修改', () => {
    const components = [
      {
        type: 'glyph',
        value: {
          name: '横',
          style: '手绘模板1',
          parameters: [{ uuid: 'p1', name: '竖直延伸', value: 0, min: 0, max: 0 }],
          components: [],
        },
      },
    ]
    applyRestrictOverrideToComponentTree(components)
    expect((components[0].value as any).parameters[0]).toMatchObject({ min: 0, max: 0 })
    expect((components[0].value as any).parameters[0].default).toBeUndefined()
  })
})
