// 侧栏菜单自适应尺寸计算：纯函数单测
import { describe, it, expect } from 'vitest'
import { computeSidebarFit, SIDEBAR_ITEM_MAX, SIDEBAR_ITEM_MIN } from '@/features/editor/menus/sidebarFit'

const itemsOf = (f: ReturnType<typeof computeSidebarFit>) => (f.collapsed ? 8 : 11)

describe('computeSidebarFit', () => {
  it('大屏（可用高度充足）保持 60px 原始尺寸', () => {
    const f = computeSidebarFit(900)
    expect(f.collapsed).toBe(false)
    expect(f.itemHeight).toBe(SIDEBAR_ITEM_MAX)
    expect(f.gap).toBe(10)
    expect(f.iconSize).toBe(20)
    expect(f.labelSize).toBe(12)
    expect(f.radius).toBe(14)
  })

  it('1366×768 Tauri 最大化（可用约 665px）压缩后恰好放下全部 11 项', () => {
    const f = computeSidebarFit(665)
    expect(f.collapsed).toBe(false)
    expect(f.itemHeight).toBeGreaterThanOrEqual(SIDEBAR_ITEM_MIN)
    expect(11 * (f.itemHeight + f.gap)).toBeLessThanOrEqual(665)
  })

  it('不变量：任何可用高度下所有可见项都放得下（≥336px 区间）', () => {
    for (let avail = 336; avail <= 1200; avail += 13) {
      const f = computeSidebarFit(avail)
      const n = itemsOf(f)
      expect(n * (f.itemHeight + f.gap), `avail=${avail}`).toBeLessThanOrEqual(avail)
      expect(f.itemHeight).toBeLessThanOrEqual(SIDEBAR_ITEM_MAX)
    }
  })

  it('可用高度低于全量下限（<462px）时折叠为「更多」8 项模式', () => {
    const f = computeSidebarFit(461)
    expect(f.collapsed).toBe(true)
    expect(f.itemHeight).toBeGreaterThanOrEqual(SIDEBAR_ITEM_MIN)
    expect(8 * (f.itemHeight + f.gap)).toBeLessThanOrEqual(461)
  })

  it('极端小高度钳制在 36px 下限（超出部分由 overflow:hidden 隐藏）', () => {
    const f = computeSidebarFit(200)
    expect(f.collapsed).toBe(true)
    expect(f.itemHeight).toBe(SIDEBAR_ITEM_MIN)
  })

  it('全量模式内尺寸随可用高度单调不减', () => {
    let prev = SIDEBAR_ITEM_MIN
    for (let avail = 462; avail <= 1200; avail += 17) {
      const f = computeSidebarFit(avail)
      expect(f.collapsed, `avail=${avail}`).toBe(false)
      expect(f.itemHeight).toBeGreaterThanOrEqual(prev)
      prev = f.itemHeight
    }
  })

  it('折叠模式内尺寸随可用高度单调不减', () => {
    let prev = SIDEBAR_ITEM_MIN
    for (let avail = 336; avail <= 461; avail += 7) {
      const f = computeSidebarFit(avail)
      expect(f.collapsed, `avail=${avail}`).toBe(true)
      expect(f.itemHeight).toBeGreaterThanOrEqual(prev)
      prev = f.itemHeight
    }
  })

  it('图标/字号/圆角随高度缩放且不低于可读下限', () => {
    const f = computeSidebarFit(400)
    expect(f.iconSize).toBeGreaterThanOrEqual(12)
    expect(f.labelSize).toBeGreaterThanOrEqual(10)
    expect(f.radius).toBeGreaterThanOrEqual(8)
    expect(f.iconSize).toBeLessThanOrEqual(20)
    expect(f.labelSize).toBeLessThanOrEqual(12)
  })

  it('生产环境（10 项，无「测试」项）按实际数量计算缩放', () => {
    // 10 项 + 折叠后 7 主项 + 「更多」= 8 项
    const f = computeSidebarFit(665, 10, 8)
    expect(f.collapsed).toBe(false)
    expect(f.itemHeight).toBe(57)
    expect(10 * (f.itemHeight + f.gap)).toBeLessThanOrEqual(665)

    // 生产环境折叠阈值 ≈ 420px（10×42），低于 DEV 的 462px（11×42）
    const c = computeSidebarFit(400, 10, 8)
    expect(c.collapsed).toBe(true)
    expect(8 * (c.itemHeight + c.gap)).toBeLessThanOrEqual(400)
  })
})
