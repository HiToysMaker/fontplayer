import { describe, it, expect } from 'vitest'
import { parseHandDrawnTemplateFileName } from '@/features/editor/menus/testHandlers'

describe('parseHandDrawnTemplateFileName (笔画名_模板名_序号.ext)', () => {
  it('标准三件套解析', () => {
    expect(parseHandDrawnTemplateFileName('横_手绘风格_1.png')).toEqual({
      strokeName: '横',
      templateName: '手绘风格',
      seq: 1,
    })
  })

  it('模板名含下划线时合并为模板名', () => {
    expect(parseHandDrawnTemplateFileName('横_手绘_风格_2.jpg')).toEqual({
      strokeName: '横',
      templateName: '手绘_风格',
      seq: 2,
    })
  })

  it('多位数序号与大写扩展名', () => {
    expect(parseHandDrawnTemplateFileName('竖折折钩_模板A_12.PNG')).toEqual({
      strokeName: '竖折折钩',
      templateName: '模板A',
      seq: 12,
    })
  })

  it('序号非整数 → null', () => {
    expect(parseHandDrawnTemplateFileName('横_风格_x.png')).toBeNull()
    expect(parseHandDrawnTemplateFileName('横_风格_1.5.png')).toBeNull()
  })

  it('缺少段 → null', () => {
    expect(parseHandDrawnTemplateFileName('横_风格.png')).toBeNull()
    expect(parseHandDrawnTemplateFileName('横.png')).toBeNull()
  })

  it('笔画名或模板名为空 → null', () => {
    expect(parseHandDrawnTemplateFileName('_风格_1.png')).toBeNull()
    expect(parseHandDrawnTemplateFileName('横__1.png')).toBeNull()
  })
})
