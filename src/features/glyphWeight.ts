import * as R from "ramda"
import { FP } from "@/core/script/FPUtils"
import type { ICustomGlyph, IPenComponent } from "@/core/types"
import { bezierCurve } from "./bezierCurve"

const getGlyphParamValue = (glyph: ICustomGlyph, name: string): number | undefined => {
  const params = (glyph as any).parameters as Array<any> | undefined
  if (!Array.isArray(params)) return undefined
  const p = params.find((x) => x && x.name === name)
  const v = p?.value
  return typeof v === "number" ? v : v !== undefined ? Number(v) : undefined
}

/**
 * 测量普通钢笔组件的实际笔画宽度(字重)。
 *
 * 方法: 把每支钢笔的贝塞尔轮廓离散成密集折线, 每个采样点求到最近骨骼段的距离,
 * 全部采样点的距离均值 × 2 = 笔画宽度。采样密度 ∝ 弧长, 即长度加权平均宽度。
 *
 * 不依赖任何"垂线求交": 折叠笔画 (横折折弯钩等) 的骨骼垂线会穿过多个壁,
 * 求交法返回的角点不可靠 (面积法因此系统性低估 ~2-3 倍); 距离法无歧义。
 * 直线段与曲线段几何都精确, 弯部不再虚高 (旧割线法≈弧长) 也不再虚低。
 * 纯函数: 不依赖 skeletonBindData, 绑定前即可用于对齐字重参数。
 */
export const measurePenComponentsWeight = (
  penComponents: Array<{ value: unknown }>,
  bones: Array<any>,
): number => {
  if (!bones || bones.length === 0) return 0

  let sum = 0
  let count = 0
  for (const pen of penComponents) {
    const points = (pen.value as unknown as IPenComponent).points
    const discrete = getDiscretePoints(points)
    for (const p of discrete) {
      let best = Infinity
      for (const b of bones) {
        // 点到线段距离
        const abx = b.end.x - b.start.x
        const aby = b.end.y - b.start.y
        const len2 = abx * abx + aby * aby || 1
        let t = ((p.x - b.start.x) * abx + (p.y - b.start.y) * aby) / len2
        t = Math.max(0, Math.min(1, t))
        const qx = b.start.x + abx * t
        const qy = b.start.y + aby * t
        const d = Math.hypot(p.x - qx, p.y - qy)
        if (d < best) best = d
      }
      if (best < Infinity) {
        sum += best
        count++
      }
    }
  }
  if (count === 0) return 0
  return (sum / count) * 2
}

/**
 * 将实测轮廓宽度写入字重参数, 并同步放宽参数范围 (自适配):
 * 模板默认 min:10/max:100, 超宽/超细轮廓的实测值会越界 ——
 * 若不放宽, 滑杆一动就钳回旧边界导致轮廓骤变。
 */
export const syncWeightParamToMeasured = (p: any, measured: number): void => {
  if (!p || typeof measured !== 'number' || !isFinite(measured) || measured <= 0) return
  p.value = measured
  if (typeof p.min === 'number' && measured < p.min) p.min = Math.floor(measured * 0.8)
  if (typeof p.max === 'number' && measured > p.max) p.max = Math.ceil(measured * 1.2)
}

const calculateGlyphWeight = (glyph: ICustomGlyph) => {
  const { bones } = (glyph as any).skeleton.skeletonBindData
  const penComponents = (glyph.components || []).filter((c) => c.type === 'pen')
  return measurePenComponentsWeight(penComponents as Array<{ value: unknown }>, bones)
}

const updateGlyphWeight = (glyph: ICustomGlyph) => {
  const weight = getGlyphParamValue(glyph, '字重') ?? 0
  const originWeight = (glyph as any).skeleton.originWeight
  // 守卫：originWeight 可能为 undefined（如 glyphSkeleton 路径），此时偏移量为 0
  const d = originWeight !== undefined ? (weight - originWeight) / 2 : 0
  const points = (glyph as any).skeleton.skeletonBindData.originalPoints//(glyph.components[0].value as unknown as IPenComponent).points
  // 对所有普通钢笔组件应用偏移
  const penComponents = (glyph.components || []).filter((c) => c.type === 'pen')
  for (const pen of penComponents) {
    const newPoints = R.clone((pen.value as unknown as IPenComponent).points)
    for (let i = 0; i < points.length - 1; i+=3) {
      const bezier = [points[i], points[i+1], points[i+2], points[i+3]]
      const angle1 = Math.atan2(bezier[1].y - bezier[0].y, bezier[1].x - bezier[0].x)
      const angle2 = Math.atan2(bezier[3].y - bezier[2].y, bezier[3].x - bezier[2].x)
      const p1 = { x: bezier[0].x - Math.sin(angle1) * d, y: bezier[0].y + Math.cos(angle1) * d }
      const p2 = { x: bezier[1].x - Math.sin(angle1) * d, y: bezier[1].y + Math.cos(angle1) * d }
      const p3 = { x: bezier[2].x - Math.sin(angle2) * d, y: bezier[2].y + Math.cos(angle2) * d }
      const p4 = { x: bezier[3].x - Math.sin(angle2) * d, y: bezier[3].y + Math.cos(angle2) * d }
      newPoints[i].x = p1.x
      newPoints[i].y = p1.y
      newPoints[i+1].x = p2.x
      newPoints[i+1].y = p2.y
      newPoints[i+2].x = p3.x
      newPoints[i+2].y = p3.y
      newPoints[i+3].x = p4.x
      newPoints[i+3].y = p4.y
    };
    (pen.value as unknown as IPenComponent).points = newPoints
  }
  return glyph
}

const getDiscretePoints = (points) => {
  const discrete_points = []
  const n = 100
  if (points.length <= 4) return points
  for (let i = 0; i < points.length - 3; i+=3) {
    const bezier = [points[i], points[i+1], points[i+2], points[i+3]]
    for (let j = 0; j < n; j++) {
      const t = j / n
      const discrete_point = bezierCurve.q(bezier, t)
      discrete_points.push(discrete_point)
    }
  }
  return discrete_points
}

const distance = (p1, p2) => {
  if (!p1 || !p2) return 0
  return Math.sqrt((p1.x - p2.x) ** 2 + (p1.y - p2.y) ** 2)
}

export {
  calculateGlyphWeight,
  updateGlyphWeight,
}