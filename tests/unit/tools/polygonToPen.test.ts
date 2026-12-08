// 多边形 → 钢笔路径（Catmull-Rom 张力模型）单测
import { describe, it, expect } from 'vitest'
import { fitPolygonToPenPoints } from '@/features/tools/polygonToPen/fitPolygonToPen'

const rect = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 100 },
  { x: 0, y: 100 },
]

describe('fitPolygonToPenPoints（张力模型）', () => {
  it('精度 10（k=0）：控制点落在顶点上，曲线即原多边形折线', () => {
    const pts = fitPolygonToPenPoints(rect, true, 10)
    // 闭合矩形：4 条边 → 每边 锚-控-控-锚，总 3×4+1 = 13 点
    expect(pts.length).toBe(13)
    // k=0：控制点坐标 = 端点坐标
    const c1 = pts[1]
    expect(c1.x).toBeCloseTo(0, 6)
    expect(c1.y).toBeCloseTo(0, 6)
    const c2 = pts[2]
    expect(c2.x).toBeCloseTo(100, 6)
    expect(c2.y).toBeCloseTo(0, 6)
  })

  it('精度 1（k=1/6）：控制点远离顶点（平滑曲线），与精度 10 明显不同', () => {
    const smooth = fitPolygonToPenPoints(rect, true, 1)
    const sharp = fitPolygonToPenPoints(rect, true, 10)
    const c1s = smooth[1]
    const c1x = sharp[1]
    expect(Math.hypot(c1s.x - c1x.x, c1s.y - c1x.y)).toBeGreaterThan(1)
  })

  it('精度连续响应：相邻精度输出的控制点单调移动', () => {
    const p1 = fitPolygonToPenPoints(rect, true, 1)
    const p5 = fitPolygonToPenPoints(rect, true, 5)
    const p9 = fitPolygonToPenPoints(rect, true, 9)
    const off = (pts: typeof p1) => Math.hypot(pts[1].x, pts[1].y)
    expect(off(p1)).toBeGreaterThan(off(p5))
    expect(off(p5)).toBeGreaterThan(off(p9))
  })

  it('锚点精确经过所有多边形顶点', () => {
    const pts = fitPolygonToPenPoints(rect, true, 4)
    const anchors = pts.filter((p) => p.type === 'anchor')
    // 4 顶点 + 闭合重复首点
    expect(anchors.length).toBe(5)
    expect(anchors[0].x).toBe(0)
    expect(anchors[0].y).toBe(0)
    expect(anchors[anchors.length - 1].x).toBe(0)
    expect(anchors[anchors.length - 1].y).toBe(0)
  })

  it('闭合路径首尾 C1 平滑：接点处入切与出切方向一致', () => {
    const pts = fitPolygonToPenPoints(rect, true, 3)
    const a0 = pts[0]
    const outTangent = { x: pts[1].x - a0.x, y: pts[1].y - a0.y }
    const inTangent = { x: a0.x - pts[pts.length - 2].x, y: a0.y - pts[pts.length - 2].y }
    // 方向一致（叉积≈0，点积>0）
    const cross = outTangent.x * inTangent.y - outTangent.y * inTangent.x
    const dot = outTangent.x * inTangent.x + outTangent.y * inTangent.y
    expect(Math.abs(cross)).toBeLessThan(1e-6)
    expect(dot).toBeGreaterThan(0)
  })

  it('开放路径（不闭合）：首尾边使用单向切线、无重复首点', () => {
    const pts = fitPolygonToPenPoints(rect, false, 5)
    const anchors = pts.filter((p) => p.type === 'anchor')
    expect(anchors.length).toBe(4)
    const lastAnchor = anchors[anchors.length - 1]
    expect(lastAnchor.x).toBe(0)
    expect(lastAnchor.y).toBe(100)
  })

  it('输入末尾重复首点（识别图片/Enter 闭合格式）：先归一化，输出与去重后几何一致且接点 C1', () => {
    const withDup = [...rect, { ...rect[0] }]
    const a = fitPolygonToPenPoints(withDup, true, 4)
    const b = fitPolygonToPenPoints(rect, true, 4)
    // uuid 随机，只比较几何序列（type + 坐标）
    const geom = (pts: typeof a) => pts.map((p) => `${p.type}:${p.x},${p.y}`)
    expect(geom(a)).toEqual(geom(b))
    // 接点 C1
    const a0 = b[0]
    const outT = { x: b[1].x - a0.x, y: b[1].y - a0.y }
    const inT = { x: a0.x - b[b.length - 2].x, y: a0.y - b[b.length - 2].y }
    const cross = outT.x * inT.y - outT.y * inT.x
    expect(Math.abs(cross)).toBeLessThan(1e-6)
  })

  it('短边不交环：控制点偏移按边长 1/3 封顶，且方向不变（C1 保持）', () => {
    // 含一条极短边的多边形：短边两端的邻点相距很远，标准 CR 会飞出成环
    const poly = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 100 },
      { x: 0, y: 2 },
    ]
    const pts = fitPolygonToPenPoints(poly, true, 1)
    // 逐边校验：每个控制点到所在边端点的距离 ≤ 边长/3 + ε（封顶生效）
    for (let i = 0; i < pts.length - 3; i += 3) {
      const a = pts[i]
      const c1 = pts[i + 1]
      const c2 = pts[i + 2]
      const b = pts[i + 3]
      const edgeLen = Math.hypot(b.x - a.x, b.y - a.y)
      expect(Math.hypot(c1.x - a.x, c1.y - a.y)).toBeLessThanOrEqual(edgeLen / 3 + 1e-6)
      expect(Math.hypot(c2.x - b.x, c2.y - b.y)).toBeLessThanOrEqual(edgeLen / 3 + 1e-6)
    }
    // 首尾接点仍 C1：入切与出切共线同向
    const a0 = pts[0]
    const outT = { x: pts[1].x - a0.x, y: pts[1].y - a0.y }
    const inT = { x: a0.x - pts[pts.length - 2].x, y: a0.y - pts[pts.length - 2].y }
    const cross = outT.x * inT.y - outT.y * inT.x
    expect(Math.abs(cross)).toBeLessThan(1e-6)
  })
})
