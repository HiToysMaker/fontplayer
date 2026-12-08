// fitCurve 对 maxErr 的敏感性验证：确认「调整精度无变化」是否源于几何形状（直线边多边形）
import { describe, it, expect } from 'vitest'
import { fitCurve } from '@/core/utils/fitCurve'

function chainOf(pts: { x: number; y: number }[], close: boolean) {
  return close ? [...pts, { ...pts[0] }] : pts
}

function summarize(beziers: any[]) {
  // 每段控制点与端点的最大偏移近似：c1 到 p0-p1 直线的距离
  const devs = beziers.map((b) => {
    const [p0, c1, , p1] = b
    const dx = p1.x - p0.x
    const dy = p1.y - p0.y
    const len = Math.hypot(dx, dy) || 1
    return Math.abs((c1.x - p0.x) * dy - (c1.y - p0.y) * dx) / len
  })
  return { segments: beziers.length, maxDev: Math.max(...devs) }
}

describe('fitCurve 对 maxErr 的敏感性', () => {
  it('矩形（直线边）：maxErr 1 与 10 输出不同（误差驱动分割生效）', () => {
    const rect = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }]
    const a = summarize(fitCurve(chainOf(rect, true), 1))
    const b = summarize(fitCurve(chainOf(rect, true), 10))
    console.log('[fit] 矩形 maxErr=1:', a, 'maxErr=10:', b)
    expect(a.segments).not.toBe(b.segments)
  })

  it('圆形 16 边形（有曲率）：maxErr 1 与 10 输出差异明显', () => {
    const pts = Array.from({ length: 16 }, (_, i) => {
      const t = (i / 16) * Math.PI * 2
      return { x: 100 + Math.cos(t) * 80, y: 100 + Math.sin(t) * 80 }
    })
    const a = summarize(fitCurve(chainOf(pts, true), 1))
    const b = summarize(fitCurve(chainOf(pts, true), 10))
    console.log('[fit] 16边形 maxErr=1:', a, 'maxErr=10:', b)
    expect(b.segments).toBeLessThanOrEqual(a.segments)
    expect(a.maxDev).toBeLessThanOrEqual(b.maxDev + 1e-6)
  })

  it('同一输入同一 maxErr：结果完全确定（无状态依赖）', () => {
    const pts = Array.from({ length: 12 }, (_, i) => {
      const t = (i / 12) * Math.PI * 2
      return { x: 200 + Math.cos(t) * 50, y: 200 + Math.sin(t) * 90 }
    })
    const chain = chainOf(pts, true)
    const a = JSON.stringify(fitCurve(chain, 5))
    const b = JSON.stringify(fitCurve(chain, 5))
    expect(a).toBe(b)
  })
})
