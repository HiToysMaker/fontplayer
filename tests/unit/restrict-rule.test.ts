import { describe, it, expect } from 'vitest'
import { getRestrictRuleMinMax, DEFAULT_TEMPLATE_PROJECT_TAG } from '@/templates/config/restrict'

describe('getRestrictRuleMinMax', () => {
  it('默认模板工程命中规则时返回规则 min/max', () => {
    const r = getRestrictRuleMinMax(DEFAULT_TEMPLATE_PROJECT_TAG, '横', '竖直延伸')
    expect(r).toEqual({ min: -150, max: 150 })
  })

  it('非默认模板工程始终返回 null（使用原始数据）', () => {
    expect(getRestrictRuleMinMax(undefined, '横', '竖直延伸')).toBeNull()
    expect(getRestrictRuleMinMax('', '横', '竖直延伸')).toBeNull()
    expect(getRestrictRuleMinMax('字玩标准黑体', '横', '竖直延伸')).toBeNull()
    expect(getRestrictRuleMinMax('AI功能测试', '横', '竖直延伸')).toBeNull()
  })

  it('字形名或参数名未命中规则时返回 null', () => {
    // 横 规则只约束 竖直延伸，不约束 水平延伸
    expect(getRestrictRuleMinMax(DEFAULT_TEMPLATE_PROJECT_TAG, '横', '水平延伸')).toBeNull()
    // 未知字形
    expect(getRestrictRuleMinMax(DEFAULT_TEMPLATE_PROJECT_TAG, '撇', '竖直延伸')).toBeNull()
    // 模板菜单导入的字玩标准黑体笔画参数（起笔数值等）不命中
    expect(getRestrictRuleMinMax(DEFAULT_TEMPLATE_PROJECT_TAG, '横', '起笔数值')).toBeNull()
    expect(getRestrictRuleMinMax(DEFAULT_TEMPLATE_PROJECT_TAG, '', '竖直延伸')).toBeNull()
    expect(getRestrictRuleMinMax(DEFAULT_TEMPLATE_PROJECT_TAG, '横', '')).toBeNull()
  })

  it('带前缀参数的规则（如 横折钩-折-水平延伸）可命中', () => {
    expect(getRestrictRuleMinMax(DEFAULT_TEMPLATE_PROJECT_TAG, '横折钩', '横-竖直延伸')).toEqual({ min: -150, max: 150 })
    expect(getRestrictRuleMinMax(DEFAULT_TEMPLATE_PROJECT_TAG, '横折钩', '折-水平延伸')).toEqual({ min: -150, max: 150 })
  })
})
