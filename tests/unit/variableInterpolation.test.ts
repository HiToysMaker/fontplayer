import { describe, it, expect } from 'vitest'
import { interpolateGlyphOutline } from '@/features/variableInterpolation'
import { getBound } from '@/core/utils/math'
import { adaptiveStep, adaptivePrecision } from '@/utils/number'
import type { ICustomGlyph } from '@/core/types'

type P = { x: number; y: number }

/** 矩形轮廓点: 每条边拆 segmentsPerEdge 段 (1 → 4 锚点, 2 → 8 锚点), 直线段 */
function makeRectPenPoints(w: number, h: number, segmentsPerEdge = 1): P[] {
  const hw = h / 2
  const corners: P[] = [
    { x: 0, y: -hw },
    { x: w, y: -hw },
    { x: w, y: hw },
    { x: 0, y: hw },
  ]
  const pts: P[] = []
  let first = true
  for (let e = 0; e < 4; e++) {
    const a = corners[e]
    const b = corners[(e + 1) % 4]
    for (let s = 0; s < segmentsPerEdge; s++) {
      const t0 = s / segmentsPerEdge
      const t1 = (s + 1) / segmentsPerEdge
      const p0 = { x: a.x + (b.x - a.x) * t0, y: a.y + (b.y - a.y) * t0 }
      const p3 = { x: a.x + (b.x - a.x) * t1, y: a.y + (b.y - a.y) * t1 }
      if (first) {
        pts.push(p0, { ...p0 }, { ...p3 }, p3)
        first = false
      } else {
        pts.push({ ...p0 }, { ...p3 }, p3)
      }
    }
  }
  return pts
}

function makePen(uuid: string, w: number, h: number, segmentsPerEdge = 1): any {
  return { uuid, type: 'pen', value: { points: makeRectPenPoints(w, h, segmentsPerEdge), closePath: true } }
}

function makeGlyph(
  pens: any[],
  layers: Record<string, string[]>,
  variables: any[],
): ICustomGlyph {
  return {
    uuid: 'g-test',
    name: 'g-test',
    components: pens,
    orderedList: pens.map((c) => ({ type: 'component' as const, uuid: c.uuid })),
    layers,
    variables,
  } as unknown as ICustomGlyph
}

function makeVariable(uuid: string, lo: number, loLayer: string, hi: number, hiLayer: string, value: number): any {
  return {
    uuid,
    name: 'v',
    min: 0,
    max: 100,
    default: 0,
    value,
    keyframes: [
      { uuid: `${uuid}-lo`, value: lo, layer: loLayer },
      { uuid: `${uuid}-hi`, value: hi, layer: hiLayer },
    ],
  }
}

const TOL = 6 // 拟合误差 (FIT_MAX_ERROR=2) + DTW/采样误差的容差

describe('interpolateGlyphOutline 密集采样插值', () => {
  it('t=0.5 时矩形轮廓高度取两端中点 (40 → 80 → ~60)', () => {
    const lo = makePen('p1', 100, 40)
    const hi = makePen('p2', 100, 80)
    const glyph = makeGlyph(
      [lo, hi],
      { A: ['p1'], B: ['p2'] },
      [makeVariable('v1', 0, 'A', 100, 'B', 50)],
    )
    const r = interpolateGlyphOutline(glyph)
    expect(r.success).toBe(true)
    const out = r.interpolatedComponents!.get('p1')!
    const bound = getBound(out.points)
    expect(bound.w).toBeGreaterThan(90)
    expect(bound.w).toBeLessThan(110)
    expect(Math.abs(bound.h - 60)).toBeLessThan(TOL)
  })

  it('锚点数不一致 (4 锚点 ↔ 8 锚点) 同形状 → 插值恒等 (不被静默跳过)', () => {
    const lo = makePen('p1', 100, 40, 1) // 4 锚点
    const hi = makePen('p2', 100, 40, 2) // 8 锚点, 同形状
    const glyph = makeGlyph(
      [lo, hi],
      { A: ['p1'], B: ['p2'] },
      [makeVariable('v1', 0, 'A', 100, 'B', 50)],
    )
    const r = interpolateGlyphOutline(glyph)
    expect(r.success).toBe(true)
    const out = r.interpolatedComponents!.get('p1')!
    const bound = getBound(out.points)
    expect(Math.abs(bound.h - 40)).toBeLessThan(TOL)
    expect(Math.abs(bound.w - 100)).toBeLessThan(TOL)
  })

  it('钢笔组件数量不一致 → success:false + 错误信息', () => {
    const lo = makePen('p1', 100, 40)
    const hiA = makePen('p2', 100, 80)
    const hiB = makePen('p3', 100, 80)
    const glyph = makeGlyph(
      [lo, hiA, hiB],
      { A: ['p1'], B: ['p2', 'p3'] },
      [makeVariable('v1', 0, 'A', 100, 'B', 50)],
    )
    const r = interpolateGlyphOutline(glyph)
    expect(r.success).toBe(false)
    expect(r.error).toBeTruthy()
  })

  it('显示图层无钢笔组件 → success:false + 错误信息', () => {
    const glyph = makeGlyph(
      [],
      { A: [], B: [] },
      [makeVariable('v1', 0, 'A', 100, 'B', 50)],
    )
    const r = interpolateGlyphOutline(glyph)
    expect(r.success).toBe(false)
    expect(r.error).toBeTruthy()
  })

  it('关键帧不足 2 个 → success:false + 错误信息', () => {
    const glyph = makeGlyph(
      [],
      { A: [] },
      [{
        uuid: 'v1', name: 'v', min: 0, max: 100, default: 0, value: 0,
        keyframes: [{ uuid: 'k1', value: 0, layer: 'A' }],
      }],
    )
    const r = interpolateGlyphOutline(glyph)
    expect(r.success).toBe(false)
    expect(r.error).toBeTruthy()
  })

  it('无可变参数 → success:true 空结果', () => {
    const glyph = makeGlyph([], {}, [])
    const r = interpolateGlyphOutline(glyph)
    expect(r.success).toBe(true)
    expect(r.interpolatedComponents!.size).toBe(0)
  })
})

describe('adaptiveStep / adaptivePrecision (0-1 范围可编辑)', () => {
  it('范围 ≤10 时 step=0.01, precision=2', () => {
    expect(adaptiveStep(0, 1)).toBe(0.01)
    expect(adaptivePrecision(0, 1)).toBe(2)
  })

  it('范围 >10 时 step=1, precision=0', () => {
    expect(adaptiveStep(0, 100)).toBe(1)
    expect(adaptivePrecision(0, 100)).toBe(0)
  })
})
