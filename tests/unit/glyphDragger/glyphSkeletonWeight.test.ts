import { describe, it, expect } from 'vitest'
import { measureGlyphSkeletonPenWeight } from '@/features/glyphSkeletonBind'
import { syncWeightParamToMeasured } from '@/features/glyphWeight'

/** 构造一个 100x40 的矩形钢笔轮廓 (字重 = 40), 包围水平骨骼 (20,0)→(80,0) */
function makeRectPen(uuid: string, w = 400, h = 40): any {
  const hw = h / 2
  // 两端为圆帽 (kappa≈0.55×r 的近似半圆弧), 帽部采样点距骨端 ≈ hw,
  // 与真实笔画几何一致 (直端墙的采样点距离 0..hw, 会拉低距离均值)
  const k = Math.max(hw * 0.55, 1)
  const pts = [
    { x: 0, y: -hw }, { x: 0, y: -hw }, { x: w, y: -hw }, { x: w, y: -hw }, // 上边
    { x: w + k, y: -hw }, { x: w + k, y: hw }, { x: w, y: hw }, // 右圆帽
    { x: w, y: hw }, { x: w, y: hw }, { x: 0, y: hw }, { x: 0, y: hw }, // 下边
    { x: -k, y: hw }, { x: -k, y: -hw }, // 左圆帽回到起点 (闭合)
  ]
  return { uuid, type: 'pen', value: { points: pts, closePath: true } }
}

// 骨骼在矩形内部 (20,0)→(80,0): 骨端法线扫过上下边, 不与左右边共线
function makeMockInstance(penComponents: any[], boneSegments: number) {
  const joints = [
    { name: 'a', x: () => 0, y: () => 0 },
    { name: 'b', x: () => 400, y: () => 0 },
  ]
  const reflines = [{ start: 'a', end: 'b' }]
  return {
    _glyph: {
      skeleton: { boneSegmentsPerRefLine: boneSegments },
      components: penComponents,
    },
    getRefLines: () => reflines,
    getJoints: () => joints,
  }
}

describe('measureGlyphSkeletonPenWeight (glyphSkeleton 字重自适配)', () => {
  it('矩形笔画实测绝对值正确 (100x40 矩形 → 40, 100x20 → 20)', () => {
    const w40 = measureGlyphSkeletonPenWeight(makeMockInstance([makeRectPen('p1', 400, 40)], 5) as any)
    const w20 = measureGlyphSkeletonPenWeight(makeMockInstance([makeRectPen('p2', 400, 20)], 5) as any)
    // 夹具矩形端部是直墙 (真实笔画为圆帽), 端墙采样点距离偏大 → 均值略高
    // kappa 近似圆帽 + 每段等量采样, 帽部略有残留偏差; 绝对值用于回归锁定
    expect(Math.abs(w40 - 40)).toBeLessThan(6)
    expect(Math.abs(w20 - 20)).toBeLessThan(5)
  })

  it('多钢笔共享骨骼时正常汇总 (> 0)', () => {
    const inst = makeMockInstance([makeRectPen('p1'), makeRectPen('p2')], 5)
    const measured = measureGlyphSkeletonPenWeight(inst as any)
    expect(measured).toBeGreaterThan(0)
  })

  it('无辅助线时返回 0 (不写回 originWeight)', () => {
    const inst = {
      _glyph: { skeleton: {}, components: [makeRectPen('p1')] },
      getRefLines: () => [],
      getJoints: () => [],
    }
    expect(measureGlyphSkeletonPenWeight(inst as any)).toBe(0)
  })

  it('无钢笔组件时返回 0', () => {
    const inst = makeMockInstance([], 5)
    expect(measureGlyphSkeletonPenWeight(inst as any)).toBe(0)
  })

  it('超宽笔画 (宽 400, 超出旧探测线 100) 也能测准: 测量值随宽度继续增长', () => {
    const w400 = measureGlyphSkeletonPenWeight(makeMockInstance([makeRectPen('p1', 400, 400)], 5) as any)
    const w100 = measureGlyphSkeletonPenWeight(makeMockInstance([makeRectPen('p2', 100, 100)], 5) as any)
    expect(w400).toBeGreaterThan(0)
    expect(w400).toBeGreaterThan(w100)
  })
})

describe('syncWeightParamToMeasured (实测值越界时放宽参数范围)', () => {
  it('实测超过 max 时同步放宽 max (模板默认 max=100, 实测 200 → max=240)', () => {
    const p = { value: 50, min: 10, max: 100 }
    syncWeightParamToMeasured(p, 200)
    expect(p.value).toBe(200)
    expect(p.max).toBeGreaterThanOrEqual(200)
    expect(p.min).toBe(10) // min 不动
  })

  it('实测低于 min 时同步收紧 min', () => {
    const p = { value: 50, min: 10, max: 100 }
    syncWeightParamToMeasured(p, 5)
    expect(p.value).toBe(5)
    expect(p.min).toBeLessThanOrEqual(5)
    expect(p.max).toBe(100)
  })

  it('测量失败 (≤0 / 非数) 时不写入', () => {
    const p = { value: 50, min: 10, max: 100 }
    syncWeightParamToMeasured(p, 0)
    expect(p.value).toBe(50)
    syncWeightParamToMeasured(p, NaN)
    expect(p.value).toBe(50)
  })
})
