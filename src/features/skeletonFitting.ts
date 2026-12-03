/**
 * 骨架拟合模块
 * 将变换后的密集采样点拟合回贝塞尔曲线控制点，
 * 并写回钢笔组件。
 */

import { fitCurve } from '@/core/utils/fitCurve'
import type { IPoint as FitIPoint } from '@/core/utils/fitCurve'
import type { IGlyphComponent, IPenComponent } from '@/core/types'
import type {
  SampledSkeletonBindData,
  SampledPointBinding,
  Bone,
  ComponentSegmentMeta,
} from './skeletonSampling'
import { getSamplePoint, SAMPLE_TOTAL } from './skeletonSampling'

// ==================== 常量 ====================

/** 拟合误差阈值（UPM 单位） */
const FIT_MAX_ERROR = 2

const LOG = '[SampledBind]'

/** 与 em 坐标量级匹配；避免浮点误差触发重复渲染 */
const SKELETON_TRANSFORM_EPS = 1e-4

// ==================== 单段拟合 ====================

/**
 * 拟合一组采样点为贝塞尔曲线数组
 * 使用 fitCurve（自适应分割 + 重参数化优化）
 * @returns 贝塞尔曲线数组，每条曲线为 [P0,P1,P2,P3]
 */
export function fitSamplesToBeziers(
  samples: Array<{ x: number; y: number }>,
  maxError: number = FIT_MAX_ERROR,
): Array<[{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }]> {
  if (samples.length < 2) {
    const p = samples[0] || { x: 0, y: 0 }
    return [[p, p, p, p]]
  }

  // 塌缩段会产生近乎重合的相邻采样点, fitCurve 在退化段上会拟合出尖锐毛刺;
  // 先合并距离过近的相邻点 (与 FIT_MAX_ERROR 同量级的阈值)
  const deduped: typeof samples = []
  const DEDUP_EPS = 0.5
  for (const p of samples) {
    const last = deduped[deduped.length - 1]
    if (last && Math.hypot(p.x - last.x, p.y - last.y) < DEDUP_EPS) continue
    deduped.push(p)
  }
  if (deduped.length >= 2) {
    // 闭合环: 首尾点也应保持接近 (去重后末点可能与首点重合)
    const firstD = deduped[0]
    const lastD = deduped[deduped.length - 1]
    if (Math.hypot(lastD.x - firstD.x, lastD.y - firstD.y) < DEDUP_EPS) {
      deduped[deduped.length - 1] = { x: firstD.x, y: firstD.y }
    }
  }
  samples = deduped

  // 检测退化
  const first = samples[0]
  let allSame = true
  for (let i = 1; i < samples.length; i++) {
    if (Math.abs(samples[i].x - first.x) > 1e-4 || Math.abs(samples[i].y - first.y) > 1e-4) {
      allSame = false
      break
    }
  }
  if (allSame) {
    return [[first, first, first, first]]
  }

  // 结构类型与 FitIPoint 完全一致，直接传入避免每帧冗余拷贝
  const input: FitIPoint[] = samples as FitIPoint[]

  if (import.meta.env.DEV) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
    for (const p of input) {
      if (p.x < minX) minX = p.x; if (p.y < minY) minY = p.y
      if (p.x > maxX) maxX = p.x; if (p.y > maxY) maxY = p.y
    }
    console.log(LOG, 'fitSamples samples=' + samples.length +
      ' range=[' + minX.toFixed(1) + ',' + minY.toFixed(1) + ']-[' + maxX.toFixed(1) + ',' + maxY.toFixed(1) + ']' +
      ' maxError=' + maxError)
  }

  try {
    // 使用 fitCurve：自适应分割 + 重参数化优化（最多20次迭代）
    const result = fitCurve(input, maxError)
    if (result && result.length > 0) {
      const beziers: Array<[{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }]> = []
      for (const bez of result) {
        if (bez && bez.length === 4) {
          beziers.push([bez[0], bez[1], bez[2], bez[3]])
        }
      }
      if (beziers.length > 0) {
        if (import.meta.env.DEV) {
          console.log(LOG, 'fitSamples OK curves=' + beziers.length +
            (beziers.length > 1 ? ' (SPLIT)' : '') +
            ' P0=(' + beziers[0][0].x.toFixed(1) + ',' + beziers[0][0].y.toFixed(1) + ')' +
            ' P3=(' + beziers[beziers.length - 1][3].x.toFixed(1) + ',' + beziers[beziers.length - 1][3].y.toFixed(1) + ')')
        }
        return beziers
      }
    }
    if (import.meta.env.DEV) {
      console.warn(LOG, 'fitCurve unexpected result:', result)
    }
  } catch (e) {
    if (import.meta.env.DEV) {
      console.warn(LOG, 'fitCurve threw:', e)
    }
  }

  // 退化回退
  if (import.meta.env.DEV) {
    console.warn(LOG, 'FALLBACK linear!')
  }
  const p0 = samples[0]
  const p3 = samples[samples.length - 1]
  const dx = (p3.x - p0.x) / 3
  const dy = (p3.y - p0.y) / 3
  return [[
    { x: p0.x, y: p0.y },
    { x: p0.x + dx, y: p0.y + dy },
    { x: p3.x - dx, y: p3.y - dy },
    { x: p3.x, y: p3.y },
  ]]
}

// ==================== 组件拟合 ====================

export function fitComponentFromSamples(
  outBuffer: Float64Array,
  rangeStart: number,
  rangeEnd: number,
  meta: ComponentSegmentMeta | undefined,
): Array<{ x: number; y: number }> {
  if (!meta || !Array.isArray(meta.samplesPerSegment) || meta.samplesPerSegment.length === 0) {
    if (import.meta.env.DEV) {
      console.warn(LOG, 'fitComponent: meta missing or empty, skipping (rangeStart=' + rangeStart + ')')
    }
    return []
  }
  const { samplesPerSegment, closePath } = meta

  const points: Array<{ x: number; y: number }> = []
  let sampleOffset = 0
  let isFirstCurve = true
  const totalCount = rangeEnd - rangeStart

  if (import.meta.env.DEV) {
    console.log(LOG, 'fitComponent segs=' + samplesPerSegment.length +
      ' totalSamples=' + totalCount +
      ' perSeg=[' + samplesPerSegment.join(',') + ']' +
      ' closePath=' + closePath)
  }

  for (let seg = 0; seg < samplesPerSegment.length; seg++) {
    const count = samplesPerSegment[seg]
    // 直接从 Float64Array 构造段内采样点（无中间大数组拷贝）
    const segSamples: Array<{ x: number; y: number }> = new Array(count)
    for (let s = 0; s < count; s++) {
      const bi = (rangeStart + sampleOffset + s) * 2
      segSamples[s] = { x: outBuffer[bi], y: outBuffer[bi + 1] }
    }
    sampleOffset += count

    // fitCurve 自适应分割：一个原始段可能被拟合成多条贝塞尔曲线
    const beziers = fitSamplesToBeziers(segSamples)

    for (let b = 0; b < beziers.length; b++) {
      const bez = beziers[b]
      if (isFirstCurve) {
        points.push(
          { x: bez[0].x, y: bez[0].y },
          { x: bez[1].x, y: bez[1].y },
          { x: bez[2].x, y: bez[2].y },
          { x: bez[3].x, y: bez[3].y },
        )
        isFirstCurve = false
      } else {
        points.push(
          { x: bez[1].x, y: bez[1].y },
          { x: bez[2].x, y: bez[2].y },
          { x: bez[3].x, y: bez[3].y },
        )
      }
    }
  }

  if (closePath && points.length >= 4) {
    const firstP0 = points[0]
    const lastP3 = points[points.length - 1]
    if (
      Math.abs(lastP3.x - firstP0.x) > FIT_MAX_ERROR ||
      Math.abs(lastP3.y - firstP0.y) > FIT_MAX_ERROR
    ) {
      lastP3.x = firstP0.x
      lastP3.y = firstP0.y
    }
  }

  if (import.meta.env.DEV) {
    console.log(LOG, 'fitComponent result points=' + points.length)
  }

  return points
}

// ==================== 获取包围盒 ====================

function getBound(pts: Array<{ x: number; y: number }>): {
  x: number; y: number; w: number; h: number
} {
  let xMin = Infinity, yMin = Infinity, xMax = -Infinity, yMax = -Infinity
  for (const p of pts) {
    if (p.x < xMin) xMin = p.x; if (p.y < yMin) yMin = p.y
    if (p.x > xMax) xMax = p.x; if (p.y > yMax) yMax = p.y
  }
  return { x: xMin, y: yMin, w: xMax - xMin || 0, h: yMax - yMin || 0 }
}

function skeletonCoordChanged(a: number, b: number): boolean {
  return Math.abs(a - b) > SKELETON_TRANSFORM_EPS
}

// ==================== 变换采样点 ====================

export function transformSamplesWithBones(
  bindData: SampledSkeletonBindData,
  outBuffer: Float64Array,
  ensurePointsBonesMap: (bd: SampledSkeletonBindData) => SampledPointBinding[],
): void {
  const pointsBonesMap = ensurePointsBonesMap(bindData)
  const { samplePoints, bones } = bindData
  const count = Math.min(samplePoints.length / 2, outBuffer.length / 2)

  for (let i = 0; i < count; i++) {
    const binding = pointsBonesMap[i]
    if (!binding?.bones?.length) {
      outBuffer[i * 2] = samplePoints[i * 2]
      outBuffer[i * 2 + 1] = samplePoints[i * 2 + 1]
      continue
    }

    // 内联矩阵变换，避免每帧分配 1000 个 {x,y} 临时对象
    const ox = samplePoints[i * 2]
    const oy = samplePoints[i * 2 + 1]
    let newX = 0, newY = 0

    const boneList = binding.bones
    for (let b = 0; b < boneList.length; b++) {
      const { boneIndex, weight } = boneList[b]
      const bone = bones[boneIndex]
      if (!bone?.currentMatrix) continue
      const m = bone.currentMatrix
      // currentMatrix 格式 [a, b, c, d, tx, ty]
      const tx = m[0] * ox + m[1] * oy + m[4]
      const ty = m[2] * ox + m[3] * oy + m[5]
      newX += weight * tx
      newY += weight * ty
    }

    outBuffer[i * 2] = newX
    outBuffer[i * 2 + 1] = newY
  }
}

// ==================== 参数化轮廓细节迁移绑定 ====================

/**
 * 替代 LBS 的绑定方式 (针对"手绘轮廓 + 参数化骨架"的笔画):
 *
 * LBS 在段长压缩时角部采样点会折叠交叉 (candy-wrapper), 这是线性混合的固有缺陷。
 * 本方案利用笔画自身携带参数化模板 (getComponentsBySkeleton) — 模板在任何参数下
 * 生成的轮廓都是合法的, 不会自交:
 *
 *   绑定时: 每个手绘采样点 → 在参数化轮廓上找最近点 → 存 (段, s, 切向/法向位移)
 *   变形时: 用新参数重新生成参数化轮廓 → 采样点 = 新轮廓(s) + 切向位移×缩放比 + 法向位移
 *
 * 手绘的"纹理"(粗细变化/毛刺/风格)以偏移场形式保留; 切向位移随段长比例缩放
 * (纹理随笔画压缩/拉伸), 法向不缩放 (笔画宽度不变)。恒等姿态精确还原。
 */

export interface OutlineOffsetEntry {
  compIdx: number
  bezierIdx: number
  /** 带子采样点下标 (0..OUTLINE_SUBDIV) */
  s: number
  /** 采样点相对带子最近点的位移 — 绑定时刻段局部坐标: u=切向, v=法向 */
  u: number
  v: number
  /** 法向位移的低频分量 (笔画宽度变化): 拖拽时不随段缩放, 高频部分 (小凸起/凹口) 随段缩放 */
  vSmooth?: number
  /** 绑定时刻所在段的长度 (拖拽时切向位移按 拖拽段长/绑定段长 缩放) */
  bindSegLen: number
  /**
   * 绑定时刻采样点位置 (原始手绘轮廓坐标)。拖拽时对总变形量 D = p' - p 沿轮廓平滑,
   * 消除角部边界两侧 (线段压缩 vs 弧刚性平移) 的位移阶跃 —
   * 否则角部附近手绘轮廓 (小凹陷) 的相邻采样点会被拉开而顺序翻转成交叉。
   * D 在非角部位置本身平滑, 平滑近似恒等 (手绘纹理不受影响); 恒等姿态 D=0 精确还原。
   * 旧格式条目无此字段 → 回退为不平滑 (保持旧行为)。
   */
  px?: number
  py?: number
  /**
   * 手动指派的目标骨架段 (角弧段被两条骨架段共享, 自动绑定时无法区分归属 —
   * 手动指派时记录目标, 供色带着色/悬停查看正确显示; 清除时删除恢复自动)。
   */
  forcedRefLineIdx?: number
  /**
   * 绑定时刻的分解帧 (切向单位向量)。内角圆角采样点锚到退化弧 (斜接点) 时,
   * 退化弧自身无方向, 用原侧段的帧分解 u/v 并存储于此; 变形时目标段退化则
   * 用该帧重建, 保证内角随斜接点刚性平移 (圆角形状保留), 且重进恒等精确。
   */
  tx?: number
  ty?: number
}

export interface OutlineOffsetBindData {
  /** 绑定时刻带子半宽 (字重一半): 动态字重按比例缩放法向位移 v */
  bindHalf?: number
  /** 绑定时刻曲线段采样数: 变形时按同值重建带子, 保证段索引一致 (跨版本兼容) */
  curveSamples?: number
  /** 绑定时刻段内子分划数 (u 量化分辨率): 变形时按同值解析 s */
  subdiv?: number
  entries: OutlineOffsetEntry[]
  /** 每个角部/端点弧线的绑定时刻方向符号 (+1 短弧逆时针 / -1 反射弧): 拖拽时沿用, 防止角凸凹翻转时弧线翻面 */
  arcSigns: number[]
  /** 手动绑定覆盖区间 (采样点下标范围 → 强制骨架段); 用于可视化与清除, 丢失不影响变形 */
  overrides?: BindOverrideRun[]
  /**
   * 凹角构造模式: 'miter' (新) 凹角边线截断到相邻笔画边缘, 折段带子不深入相邻笔画;
   * 'round' (旧) 凹角为圆心在关节处的圆角弧。旧工程持久化数据无此字段 → 拖拽回退
   * 'round' 保持几何一致 (否则旧 u/v 在新锚点上重建出巨大错位, 笔画断裂)。
   */
  cornerMode?: 'miter' | 'round'
  /**
   * 绑定时刻的带子几何 (轻量: pts + 骨架段归属, 无 normals)。
   * 手动绑定 (指派/清除/恢复) 全部基于它: 保证与自动绑定同一姿态同一几何,
   * 清除即精确还原自动匹配 (若用当前骨架重建带子, 拖拽后再进手动模式会错位)。
   * 旧工程数据无此字段 → 回退为进入手动模式时按当前骨架重建。
   */
  bindRibbon?: FlatSegment[]
}

export interface BindOverrideRun {
  start: number
  end: number
  refLineIdx: number
}

/**
 * 迁移旧格式的细节迁移条目 (dx/dy/bindNormalAngle → u/v/bindSegLen)。
 * 旧格式缺少 bindSegLen, 迁移后切向缩放比固定为 1 (新生成笔画不受影响)。
 * 同时为缺失 px/py 的条目从绑定时刻采样点补齐 (变形场平滑修复依赖)。
 */
export function migrateOutlineOffsetBindData(data: any, samplePoints?: number[]): void {
  if (!data || !Array.isArray(data.entries)) return
  let migrated = false
  for (let i = 0; i < data.entries.length; i++) {
    const e = data.entries[i]
    if (!e) continue
    if (e.u === undefined && typeof e.dx === 'number') {
      const theta = typeof e.bindNormalAngle === 'number' ? e.bindNormalAngle : 0
      const sinT = Math.sin(theta)
      const cosT = Math.cos(theta)
      e.u = -e.dx * sinT + e.dy * cosT
      e.v = e.dx * cosT + e.dy * sinT
      e.bindSegLen = -1
      migrated = true
    }
    if (e.px === undefined && samplePoints && i * 2 + 1 < samplePoints.length) {
      e.px = samplePoints[i * 2]
      e.py = samplePoints[i * 2 + 1]
    }
  }
  if (migrated && !Array.isArray(data.arcSigns)) {
    data.arcSigns = []
  }
}

const OUTLINE_SUBDIV = 6
/** 圆帽端点的细分段数 */
const CAP_SEGMENTS = 6

export interface FlatSegment {
  compIdx: number
  segIdx: number
  /** 'side' 直线边 / 'arc' 角部与端点弧 */
  kind: 'side' | 'arc'
  /** 等分采样点 (subdiv+1 个) */
  pts: Array<{ x: number; y: number }>
  /** 每点法向 (平均相邻段方向); 持久化的轻量 bindRibbon 不携带 */
  normals?: Array<{ x: number; y: number }>
  /** 所属骨架段 (辅助线 main 数组下标); 角弧段为 -1 */
  refLineIdx: number
  /** 角弧段邻接的两条骨架段下标 (手动绑定重投影的候选子集用) */
  arcAdjRefLines?: [number, number]
}

export interface RibbonOutline {
  segments: FlatSegment[]
  /** 弧线方向符号列表 (与构建顺序一致) */
  arcSigns: number[]
  /** 带子半宽 (构建时字重的一半), 供动态字重按比例缩放法向位移 */
  half: number
  /** 曲线段采样数 (折线近似曲线的密度); 绑定存储后, 变形按同值重建保证段索引一致 */
  curveSamples: number
}

/** 曲线带子采样点数 (二次贝塞尔细分) */
const CURVE_SAMPLES = 40

function quadraticPoint(p0: { x: number; y: number }, p1: { x: number; y: number }, p2: { x: number; y: number }, t: number) {
  const mt = 1 - t
  return {
    x: mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x,
    y: mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y,
  }
}

/**
 * 曲线型带子: 二次贝塞尔 (start, bend, end) 采样 + 法向偏移 + 圆帽。
 * 段结构只依赖采样点数, 绑定与拖拽一致。
 */
function buildCurvedRibbon(
  start: { x: number; y: number },
  bend: { x: number; y: number },
  end: { x: number; y: number },
  half: number,
  arcSigns?: number[],
  samples: number = 80,
): RibbonOutline {
  const n = samples
  const curve: Array<{ x: number; y: number }> = []
  for (let i = 0; i <= n; i++) curve.push(quadraticPoint(start, bend, end, i / n))

  // 每点法向 (切向垂线)
  const normals: Array<{ x: number; y: number }> = []
  for (let i = 0; i <= n; i++) {
    const prev = curve[Math.max(0, i - 1)]
    const next = curve[Math.min(n, i + 1)]
    let dx = next.x - prev.x
    let dy = next.y - prev.y
    const len = Math.hypot(dx, dy) || 1
    dx /= len
    dy /= len
    normals.push({ x: -dy, y: dx })
  }
  const sideA = curve.map((p, i) => ({ x: p.x + normals[i].x * half, y: p.y + normals[i].y * half }))
  const sideB = curve.map((p, i) => ({ x: p.x - normals[i].x * half, y: p.y - normals[i].y * half }))

  const outline: Array<{ x: number; y: number }> = []
  const usedSigns: number[] = []
  const arcPointSet = new Set<number>()
  const pushArc = (center: { x: number; y: number }, fromAngle: number, toAngle: number) => {
    let sweep = ((toAngle - fromAngle + Math.PI * 3) % (Math.PI * 2)) - Math.PI
    const override = arcSigns?.[usedSigns.length]
    if (override !== undefined && sweep !== 0) {
      if (override > 0 && sweep < 0) sweep += Math.PI * 2
      else if (override < 0 && sweep > 0) sweep -= Math.PI * 2
    }
    usedSigns.push(sweep >= 0 ? 1 : -1)
    for (let s = 1; s <= CAP_SEGMENTS; s++) {
      const a = fromAngle + (sweep * s) / CAP_SEGMENTS
      arcPointSet.add(outline.length)
      outline.push({ x: center.x + Math.cos(a) * half, y: center.y + Math.sin(a) * half })
    }
  }
  for (const p of sideA) outline.push(p)
  pushArc(curve[n], Math.atan2(normals[n].y, normals[n].x), Math.atan2(-normals[n].y, -normals[n].x))
  for (let i = sideB.length - 1; i >= 0; i--) outline.push(sideB[i])
  pushArc(curve[0], Math.atan2(-normals[0].y, -normals[0].x), Math.atan2(normals[0].y, normals[0].x))

  const segments: FlatSegment[] = []
  const total = outline.length
  for (let i = 0; i < total; i++) {
    const a = outline[i]
    const b = outline[(i + 1) % total]
    const sampled: Array<{ x: number; y: number }> = new Array(OUTLINE_SUBDIV + 1)
    for (let s = 0; s <= OUTLINE_SUBDIV; s++) {
      const t = s / OUTLINE_SUBDIV
      sampled[s] = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
    }
    const normalsSeg: Array<{ x: number; y: number }> = new Array(OUTLINE_SUBDIV + 1)
    for (let s = 0; s <= OUTLINE_SUBDIV; s++) {
      const prev = sampled[Math.max(0, s - 1)]
      const next = sampled[Math.min(OUTLINE_SUBDIV, s + 1)]
      let dx = next.x - prev.x
      let dy = next.y - prev.y
      const len = Math.hypot(dx, dy) || 1
      dx /= len
      dy /= len
      normalsSeg[s] = { x: -dy, y: dx }
    }
    segments.push({ compIdx: 0, segIdx: i, kind: 'side', pts: sampled, normals: normalsSeg, refLineIdx: 0 })
  }
  return { segments, arcSigns: usedSigns, half, curveSamples: samples }
}

/**
 * 构建参数化带子轮廓。
 * @param arcSigns 绑定时刻的弧线方向 (拖拽时沿用, 保证角部凸凹翻转时边界不翻面);
 *                 缺省时按短弧构建并返回实际使用的符号。
 */
export function buildRibbonOutline(
  reflines: Array<{ start: string; end: string; type?: string }>,
  joints: Array<{ name: string; x: number; y: number }>,
  weight: number,
  arcSigns?: number[],
  cornerMode: 'miter' | 'round' = 'miter',
  curveSamples: number = 48,
): RibbonOutline {
  const jointMap = new Map<string, { x: number; y: number }>()
  for (const j of joints) {
    jointMap.set(j.name, { x: typeof j.x === 'function' ? (j.x as any)() : j.x, y: typeof j.y === 'function' ? (j.y as any)() : j.y })
  }
  const main = reflines.filter((r) => r.type !== 'ref')
  if (main.length === 0) return { segments: [], arcSigns: [], half: 0, curveSamples }

  // 中心线点链
  const chain: Array<{ x: number; y: number }> = []
  for (let i = 0; i < main.length; i++) {
    const s = jointMap.get(main[i].start)
    if (!s) continue
    if (i === 0) chain.push(s)
    const e = jointMap.get(main[i].end)
    if (e) chain.push(e)
  }
  if (chain.length < 2) return { segments: [], arcSigns: [], half: 0, curveSamples }
  // 去重连续重复点
  const deduped = [chain[0]]
  for (let i = 1; i < chain.length; i++) {
    const p = chain[i]
    const last = deduped[deduped.length - 1]
    if (Math.hypot(p.x - last.x, p.y - last.y) > 0.01) deduped.push(p)
  }
  if (deduped.length < 2) return { segments: [], arcSigns: [], half: 0, curveSamples }

  const half = Math.max(weight / 2, 1)

  // 曲线型笔画 (中心链 start→bend→end): 用二次贝塞尔采样替代折线拐角 —
  // 撇/捺等弯曲笔画在 bend 处的折线尖角会造成对应关系交错, 平滑曲线无此问题
  if (deduped.length === 3 && jointMap.has('bend')) {
    return buildCurvedRibbon(deduped[0], jointMap.get('bend')!, deduped[2], half, arcSigns, curveSamples)
  }

  // 构建中心线采样链: 每段参考线 — 有段级 bend 关节的用二次贝塞尔采样 (曲线段),
  // 否则直线。曲线段的手绘细节随曲线平滑展开, 无折线尖角交错。
  const centerline: Array<{ x: number; y: number }> = []
  const curveSegSamples = curveSamples
  for (let i = 0; i < main.length; i++) {
    const segStart = jointMap.get(main[i].start)
    const segEnd = jointMap.get(main[i].end)
    if (!segStart || !segEnd) continue
    // 段名前缀 (如 'wan_start' → 'wan') 匹配段级 bend 关节
    const segName = main[i].start.replace(/_start$|_end$/, '')
    const bend = jointMap.get(`${segName}_bend`) ?? jointMap.get('bend')
    // 曲线合并: 连续两条 refline 共享 bend 关节 (start→bend, bend→end) 时,
    // 合并为一条完整二次贝塞尔 (start, bend, end) 采样。
    // 若分别采样: 第一段以 bend 为端点控制点, 曲线在 bend 处导数为零 (停下),
    // 第二段从 bend 重新出发 → 组合中心线在 bend 处是尖点, 弯中段出现折角。
    let curveEnd = segEnd
    if (bend && i + 1 < main.length) {
      const nextStart = jointMap.get(main[i + 1].start)
      const nextEnd = jointMap.get(main[i + 1].end)
      if (
        nextStart && nextEnd &&
        Math.hypot(nextStart.x - segEnd.x, nextStart.y - segEnd.y) < 0.01 &&
        Math.hypot(segEnd.x - bend.x, segEnd.y - bend.y) < 0.01
      ) {
        curveEnd = nextEnd
        i++ // 跳过下一段 (已合并进整段曲线)
      }
    }
    if (i === 0) centerline.push(segStart)
    if (bend) {
      // 曲线段: 二次贝塞尔采样 (跳过首点避免重复)
      for (let k = 1; k <= curveSegSamples; k++) {
        centerline.push(quadraticPoint(segStart, bend, curveEnd, k / curveSegSamples))
      }
    } else {
      centerline.push(segEnd)
    }
  }
  // 去重连续重复点
  const ribbonChain: Array<{ x: number; y: number }> = [centerline[0]]
  for (let i = 1; i < centerline.length; i++) {
    const p = centerline[i]
    const last = ribbonChain[ribbonChain.length - 1]
    if (Math.hypot(p.x - last.x, p.y - last.y) > 0.01) ribbonChain.push(p)
  }

  // 每边法向与方向 (链上相邻点的边)
  const edgeNormals: Array<{ x: number; y: number }> = []
  const edgeDirs: Array<{ x: number; y: number }> = []
  for (let i = 0; i < ribbonChain.length - 1; i++) {
    let dx = ribbonChain[i + 1].x - ribbonChain[i].x
    let dy = ribbonChain[i + 1].y - ribbonChain[i].y
    const len = Math.hypot(dx, dy) || 1
    dx /= len
    dy /= len
    edgeNormals.push({ x: -dy, y: dx })
    edgeDirs.push({ x: dx, y: dy })
  }

  // 凹角修复: 折线段在凹角 (内角) 处延伸进了相邻笔画内部 —
  // 收缩该段时锚点会滑入相邻笔画 (如折1 收缩时点滑入竖内部造成交叉)。
  // 修复: 凹角两侧的边线截断到斜接点 (相邻笔画边缘交点), 折段带子从相邻笔画
  // 边缘开始, 锚点压缩到边缘即停; 凸角 (外角) 保持圆角弧。凹角处放退化弧
  // (6 点全在斜接点) 保持段拓扑与弧符号计数稳定。
  const cross = (a: { x: number; y: number }, b: { x: number; y: number }) => a.x * b.y - a.y * b.x
  /** 凹角判断: A 侧 (法向 n) 在角 i 处为凹 iff cross(d_i, d_{i+1}) > 0 (y 向下坐标系) */
  const concaveAAt = (i: number) => cross(edgeDirs[i], edgeDirs[i + 1]) > 1e-6
  /** B 侧 (-n) 凹角: 与 A 侧相反 */
  const concaveBAt = (i: number) => cross(edgeDirs[i], edgeDirs[i + 1]) < -1e-6
  /** 两偏移线交点 (斜接点); 平行返回 null */
  const miterPoint = (
    p: { x: number; y: number }, d1: { x: number; y: number },
    q: { x: number; y: number }, d2: { x: number; y: number },
  ): { x: number; y: number } | null => {
    const c = cross(d1, d2)
    if (Math.abs(c) < 1e-9) return null
    const t = cross({ x: q.x - p.x, y: q.y - p.y }, d2) / c
    return { x: p.x + d1.x * t, y: p.y + d1.y * t }
  }
  /** A 侧角 i 的斜接点: edge i-1 与 edge i 的 A 侧偏移线交点 */
  const aMiterAt = (i: number) => {
    if (i <= 0 || i >= ribbonChain.length - 1) return null
    return miterPoint(
      { x: ribbonChain[i].x + edgeNormals[i - 1].x * half, y: ribbonChain[i].y + edgeNormals[i - 1].y * half },
      edgeDirs[i - 1],
      { x: ribbonChain[i].x + edgeNormals[i].x * half, y: ribbonChain[i].y + edgeNormals[i].y * half },
      edgeDirs[i],
    )
  }
  /** B 侧角 i 的斜接点: edge i-1 与 edge i 的 B 侧 (-n) 偏移线交点 */
  const bMiterAt = (i: number) => {
    if (i <= 0 || i >= ribbonChain.length - 1) return null
    return miterPoint(
      { x: ribbonChain[i].x - edgeNormals[i - 1].x * half, y: ribbonChain[i].y - edgeNormals[i - 1].y * half },
      edgeDirs[i - 1],
      { x: ribbonChain[i].x - edgeNormals[i].x * half, y: ribbonChain[i].y - edgeNormals[i].y * half },
      edgeDirs[i],
    )
  }

  // 轮廓: A 侧 (边线 + 顶点圆角弧, 每顶点恒定存在保证段数稳定) → 末端圆帽 → B 侧倒走 → 起始圆帽。
  // 曲线采样点处的弧近乎平角, 段间拐角处则为平滑圆角 — 无折线尖角交错。
  const outline: Array<{ x: number; y: number }> = []
  // 每个轮廓顶点所属骨架段 (main 辅助线下标); 角弧顶点为 -1, 邻接骨架段另存 arcAdjMap
  const outlineTags: number[] = []
  const arcAdjMap = new Map<number, [number, number]>()
  const usedSigns: number[] = []
  let arcIdx = 0
  const arcPointSet = new Set<number>()
  const pushLine = (a: { x: number; y: number }, b: { x: number; y: number }, tag: number) => {
    if (outline.length === 0 || Math.hypot(a.x - outline[outline.length - 1].x, a.y - outline[outline.length - 1].y) > 0.01) {
      outline.push(a)
      outlineTags.push(tag)
    }
    outline.push(b)
    outlineTags.push(tag)
  }
  const pushJoinArc = (center: { x: number; y: number }, fromAngle: number, toAngle: number, adj?: [number, number]) => {
    let sweep = ((toAngle - fromAngle + Math.PI * 3) % (Math.PI * 2)) - Math.PI
    const override = arcSigns?.[arcIdx]
    if (override !== undefined && sweep !== 0) {
      if (override > 0 && sweep < 0) sweep += Math.PI * 2
      else if (override < 0 && sweep > 0) sweep -= Math.PI * 2
    }
    usedSigns.push(sweep >= 0 ? 1 : -1)
    arcIdx++
    for (let s = 1; s <= CAP_SEGMENTS; s++) {
      const a = fromAngle + (sweep * s) / CAP_SEGMENTS
      arcPointSet.add(outline.length)
      outline.push({ x: center.x + Math.cos(a) * half, y: center.y + Math.sin(a) * half })
      outlineTags.push(-1)
      if (adj) arcAdjMap.set(outline.length - 1, adj)
    }
  }
  /** 凹角退化弧: 6 点全在斜接点, 保持段拓扑与弧符号计数稳定 */
  const pushDegenerateArc = (pt: { x: number; y: number }, adj: [number, number]) => {
    usedSigns.push(1)
    arcIdx++
    for (let s = 1; s <= CAP_SEGMENTS; s++) {
      arcPointSet.add(outline.length)
      outline.push({ x: pt.x, y: pt.y })
      outlineTags.push(-1)
      arcAdjMap.set(outline.length - 1, adj)
    }
  }

  const useMiter = cornerMode !== 'round'
  for (let i = 0; i < ribbonChain.length - 1; i++) {
    const n = edgeNormals[i]
    // 起点: 前一角 (i-1→i) 在 A 侧为凹时截断到斜接点 (相邻笔画边缘)
    let startPt = { x: ribbonChain[i].x + n.x * half, y: ribbonChain[i].y + n.y * half }
    if (useMiter && i > 0 && concaveAAt(i - 1)) {
      const m = aMiterAt(i)
      if (m) startPt = m
    }
    // 终点: 后一角 (i→i+1) 在 A 侧为凹时截断到斜接点
    let endPt = { x: ribbonChain[i + 1].x + n.x * half, y: ribbonChain[i + 1].y + n.y * half }
    if (useMiter && i < ribbonChain.length - 2 && concaveAAt(i)) {
      const m = aMiterAt(i + 1)
      if (m) endPt = m
    }
    pushLine(startPt, endPt, i)
    if (i < ribbonChain.length - 2) {
      if (useMiter && concaveAAt(i)) {
        pushDegenerateArc(endPt, [i, i + 1])
      } else {
        pushJoinArc(ribbonChain[i + 1], Math.atan2(n.y, n.x), Math.atan2(edgeNormals[i + 1].y, edgeNormals[i + 1].x), [i, i + 1])
      }
    }
  }
  {
    const last = ribbonChain[ribbonChain.length - 1]
    const n = edgeNormals[edgeNormals.length - 1]
    // 收笔圆帽归属末段 (如钩) — 可视化/悬停查看有归属, 手动指派仍不可选 (refLineIdx=-1)
    const lastIdx = edgeNormals.length - 1
    pushJoinArc(last, Math.atan2(n.y, n.x), Math.atan2(-n.y, -n.x), [lastIdx, lastIdx])
  }
  for (let i = ribbonChain.length - 2; i >= 0; i--) {
    const n = edgeNormals[i]
    // 起点 (B 侧遍历方向): 后一角 (i→i+1) 在 B 侧为凹时截断到斜接点
    let startPt = { x: ribbonChain[i + 1].x - n.x * half, y: ribbonChain[i + 1].y - n.y * half }
    if (useMiter && i + 1 < ribbonChain.length - 1 && concaveBAt(i)) {
      const m = bMiterAt(i + 1)
      if (m) startPt = m
    }
    // 终点: 前一角 (i-1→i) 在 B 侧为凹时截断到斜接点
    let endPt = { x: ribbonChain[i].x - n.x * half, y: ribbonChain[i].y - n.y * half }
    if (useMiter && i > 0 && concaveBAt(i - 1)) {
      const m = bMiterAt(i)
      if (m) endPt = m
    }
    pushLine(startPt, endPt, i)
    if (i > 0) {
      if (useMiter && concaveBAt(i - 1)) {
        pushDegenerateArc(endPt, [i, i - 1])
      } else {
        pushJoinArc(ribbonChain[i], Math.atan2(-edgeNormals[i].y, -edgeNormals[i].x), Math.atan2(-edgeNormals[i - 1].y, -edgeNormals[i - 1].x), [i, i - 1])
      }
    }
  }
  {
    const first = ribbonChain[0]
    const n = edgeNormals[0]
    // 起笔圆帽归属首段 (如竖) — 可视化/悬停查看有归属, 手动指派仍不可选 (refLineIdx=-1)
    pushJoinArc(first, Math.atan2(-n.y, -n.x), Math.atan2(n.y, n.x), [0, 0])
  }

  // 组成 line 段列表
  const segments: FlatSegment[] = []
  const total = outline.length
  for (let i = 0; i < total; i++) {
    const a = outline[i]
    const b = outline[(i + 1) % total]
    const sampled: Array<{ x: number; y: number }> = new Array(OUTLINE_SUBDIV + 1)
    for (let s = 0; s <= OUTLINE_SUBDIV; s++) {
      const t = s / OUTLINE_SUBDIV
      sampled[s] = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
    }
    const normalsSeg: Array<{ x: number; y: number }> = new Array(OUTLINE_SUBDIV + 1)
    for (let s = 0; s <= OUTLINE_SUBDIV; s++) {
      const prev = sampled[Math.max(0, s - 1)]
      const next = sampled[Math.min(OUTLINE_SUBDIV, s + 1)]
      let dx = next.x - prev.x
      let dy = next.y - prev.y
      const len = Math.hypot(dx, dy) || 1
      dx /= len
      dy /= len
      normalsSeg[s] = { x: -dy, y: dx }
    }
    // 段归属取终点顶点: 长边线段 (弧末点→线终点) 归当前骨架段,
    // 弧段由 arcAdjRefLines 记录邻接的两条骨架段 (手动绑定重投影候选子集)
    const tagIdx = (i + 1) % total
    const arcAdj = arcAdjMap.get(tagIdx)
    segments.push({
      compIdx: 0,
      segIdx: i,
      kind: arcPointSet.has(i) ? 'arc' : 'side',
      pts: sampled,
      normals: normalsSeg,
      refLineIdx: outlineTags[tagIdx] ?? -1,
      ...(arcAdj ? { arcAdjRefLines: arcAdj } : {}),
    })
  }
  return { segments, arcSigns: usedSigns, half, curveSamples }
}

/**
 * 构建细节迁移绑定: 每个采样点 → 参数化带子最近点 (段, s, 切向/法向位移)
 */
export function buildOutlineOffsetBindData(
  samplePoints: number[],
  ribbon: RibbonOutline,
): OutlineOffsetBindData {
  const count = samplePoints.length / 2
  // 第一步: 最近点匹配 (段, s)。
  // 注意: miter 凹角斜接点的退化弧 (所有点重合) **必须**参与匹配 —— 内角圆角的
  // 采样点锚到斜接点上, u/v 相对斜接点存储, 字重/拖拽变化时整体随斜接点平移,
  // 圆角形状保留。若跳过退化段, 内角采样点锚到相邻边段端点, 斜接点移动时
  // 沿切线收敛成一簇 → 折角。重进时的退化段帧稳定问题由 applyOutlineOffsetDeformation
  // 的 bindRibbon 帧回退解决。
  const matches: Array<{ compIdx: number; bezierIdx: number; s: number }> = new Array(count)
  for (let i = 0; i < count; i++) {
    const px = samplePoints[i * 2]
    const py = samplePoints[i * 2 + 1]
    let best: { compIdx: number; bezierIdx: number; s: number } | null = null
    let bestDist = Infinity
    for (const sgm of ribbon.segments) {
      for (let s = 0; s < sgm.pts.length; s++) {
        const q = sgm.pts[s]
        const d = Math.hypot(px - q.x, py - q.y)
        if (d < bestDist) {
          bestDist = d
          best = { compIdx: sgm.compIdx, bezierIdx: sgm.segIdx, s }
        }
      }
    }
    matches[i] = best ?? { compIdx: -1, bezierIdx: -1, s: 0 }
  }

  // 第二步: 夹角处对应关系单调修复 (软钳制, 不池化)。
  // 最近点匹配在弧-边交界处乱序, 压缩时边界采样点互相穿插;
  // 解绕后只把违反顺序的参数钳制到前值 — 无台阶伪影。
  {
    const totalParam = ribbon.segments.length * (OUTLINE_SUBDIV + 1)
    const unwrapped = new Float64Array(count)
    for (let i = 0; i < count; i++) {
      unwrapped[i] = matches[i].compIdx < 0 ? 0 : matches[i].bezierIdx * (OUTLINE_SUBDIV + 1) + matches[i].s
    }
    for (let i = 1; i < count; i++) {
      let v = unwrapped[i]
      while (v < unwrapped[i - 1]) v += totalParam
      unwrapped[i] = v
    }
    for (let i = 1; i < count; i++) {
      if (unwrapped[i] < unwrapped[i - 1]) unwrapped[i] = unwrapped[i - 1]
    }
    for (let i = 0; i < count; i++) {
      if (matches[i].compIdx < 0) continue
      const wrapped = ((unwrapped[i] % totalParam) + totalParam) % totalParam
      const fi = Math.max(0, Math.min(Math.round(wrapped), totalParam - 1))
      matches[i] = {
        compIdx: 0,
        bezierIdx: Math.min(Math.floor(fi / (OUTLINE_SUBDIV + 1)), ribbon.segments.length - 1),
        s: Math.min(fi % (OUTLINE_SUBDIV + 1), OUTLINE_SUBDIV),
      }
    }
  }

  // 第三步: 位移分解
  // 退化弧 (凹角斜接点) 预查: 段数组里相邻的弧段且弦长 < DEGENERATE_CHORD_EPS
  const DEGENERATE_CHORD_EPS = 0.5
  const chordOf = (sgm: FlatSegment) =>
    Math.hypot(
      sgm.pts[sgm.pts.length - 1].x - sgm.pts[0].x,
      sgm.pts[sgm.pts.length - 1].y - sgm.pts[0].y,
    )
  const degenerateArcNeighbor: Array<number | null> = new Array(ribbon.segments.length).fill(null)
  for (let k = 0; k < ribbon.segments.length; k++) {
    const sgm = ribbon.segments[k]
    if (sgm.kind !== 'side') continue
    for (const nb of [k - 1, k + 1]) {
      const arc = ribbon.segments[(nb + ribbon.segments.length) % ribbon.segments.length]
      if (arc && arc.kind === 'arc' && chordOf(arc) < DEGENERATE_CHORD_EPS) {
        degenerateArcNeighbor[k] = (nb + ribbon.segments.length) % ribbon.segments.length
        break
      }
    }
  }

  const entries: OutlineOffsetEntry[] = new Array(count)
  for (let i = 0; i < count; i++) {
    const m = matches[i]
    if (m.compIdx < 0) {
      entries[i] = { compIdx: -1, bezierIdx: -1, s: 0, u: 0, v: 0, bindSegLen: 1 }
      continue
    }
    const sgm = ribbon.segments[m.bezierIdx]
    if (!sgm) {
      entries[i] = { compIdx: -1, bezierIdx: -1, s: 0, u: 0, v: 0, bindSegLen: 1 }
      continue
    }
    const s = Math.min(m.s, OUTLINE_SUBDIV)
    let q = sgm.pts[s]
    const px = samplePoints[i * 2]
    const py = samplePoints[i * 2 + 1]
    const prev = sgm.pts[Math.max(0, s - 1)]
    const next = sgm.pts[Math.min(sgm.pts.length - 1, s + 1)]
    let tx = next.x - prev.x
    let ty = next.y - prev.y
    const tl = Math.hypot(tx, ty) || 1
    tx /= tl
    ty /= tl
    const nx = -ty
    const ny = tx
    let ddx = px - q.x
    let ddy = py - q.y
    const segLen = Math.hypot(
      sgm.pts[sgm.pts.length - 1].x - sgm.pts[0].x,
      sgm.pts[sgm.pts.length - 1].y - sgm.pts[0].y,
    )

    let bezierIdx = m.bezierIdx
    let si = m.s
    let bindSegLen = Math.max(segLen, 0.5)
    let storedTx: number | undefined
    let storedTy: number | undefined

    // 内角圆角锚定: 采样点投影越过侧段末端 (u > 0.7×弦长) 且该段邻接凹角退化弧
    // → 改锚到退化弧 (斜接点), 用侧段帧分解 u/v 并存储帧。
    // 字重/拖拽变化时内角整体随斜接点刚性平移 (圆角形状保留, 不会沿切线收敛成折角)。
    const uAlong = ddx * tx + ddy * ty
    const vAlong = ddx * nx + ddy * ny
    const arcIdx = degenerateArcNeighbor[m.bezierIdx]
    if (sgm.kind === 'side' && arcIdx !== null && uAlong > 0.7 * segLen) {
      const arc = ribbon.segments[arcIdx]
      bezierIdx = arc.segIdx
      si = Math.min(3, OUTLINE_SUBDIV)
      q = arc.pts[si]
      ddx = px - q.x
      ddy = py - q.y
      bindSegLen = Math.max(chordOf(arc), 0.5)
      storedTx = tx
      storedTy = ty
    }

    entries[i] = {
      compIdx: m.compIdx,
      bezierIdx,
      s: si,
      u: ddx * tx + ddy * ty,
      v: ddx * nx + ddy * ny,
      bindSegLen,
      px,
      py,
      ...(storedTx !== undefined && storedTy !== undefined ? { tx: storedTx, ty: storedTy } : {}),
    }
  }

  // 法向位移频率拆分: 低频 (笔画宽度变化) 不随段缩放; 高频 (边缘小凸起/凹口)
  // 随段压缩缩放 — 否则压缩时凸起的底座变窄而高度不变, 小角向内反折。
  recomputeVSmooth(entries)
  return {
    entries,
    arcSigns: ribbon.arcSigns,
    cornerMode: 'miter',
    bindHalf: ribbon.half,
    curveSamples: ribbon.curveSamples,
    subdiv: OUTLINE_SUBDIV,
    bindRibbon: ribbon.segments.map((s) => ({
      compIdx: s.compIdx,
      segIdx: s.segIdx,
      kind: s.kind,
      refLineIdx: s.refLineIdx,
      arcAdjRefLines: s.arcAdjRefLines,
      pts: s.pts,
    })),
  }
}

/**
 * 重算法向位移低频分量 vSmooth (绑定与手动重投影后共用):
 * 对 v 沿轮廓 2 次低通 (0.5 自身 + 0.25 左右邻, 闭合环)。
 */
export function recomputeVSmooth(entries: OutlineOffsetEntry[]): void {
  const count = entries.length
  const vs = new Float64Array(count)
  for (let i = 0; i < count; i++) vs[i] = entries[i].v
  for (let pass = 0; pass < 2; pass++) {
    const src = Float64Array.from(vs)
    for (let i = 0; i < count; i++) {
      const prev = i > 0 ? i - 1 : count - 1
      const next = i < count - 1 ? i + 1 : 0
      vs[i] = 0.5 * src[i] + 0.25 * src[prev] + 0.25 * src[next]
    }
  }
  for (let i = 0; i < count; i++) entries[i].vSmooth = vs[i]
}

/**
 * 应用细节迁移变形: 新参数化带子 + 存下的 (s, 切向/法向位移) → 采样点位置。
 * 切向位移随段长比例缩放 (纹理随笔画压缩/拉伸), 法向不缩放 (笔画宽度不变)。
 */
export function applyOutlineOffsetDeformation(
  bindData: OutlineOffsetBindData,
  ribbon: FlatSegment[],
  outBuffer: Float64Array,
  weightRatio: number = 1,
  uScale: number = 1,
  ribbonHalf: number = 0,
): boolean {
  if (ribbon.length === 0) return false
  const count = bindData.entries.length

  // 缩放比统一用骨骼长度比 (uScale, 由调用方按拖拽姿态计算; 改字重时恒为 1)。
  // 旧实现按带子段弦长比: 改字重时凹角斜接截断使段弦长变化, 比值偏离 1,
  // 大切向位移 u 与法向高频细节被缩放 → 轮廓卷曲/局部塌陷。

  const entries = bindData.entries
  // 新格式绑定 (条目带 px/py) → 先按现有公式落点, 再对总变形量 D = p' - p 沿轮廓平滑。
  // 角部边界两侧锚点位移存在阶跃 (线段侧随压缩向角部收缩, 弧侧随尾部刚性平移),
  // 使角部附近相邻采样点的 D 出现阶跃, 顺序翻转成交叉 — 平滑把阶跃摊成渐变过渡带。
  // D 在其余位置 (包括同段子分划边界 — 由 u 缩放精确补偿) 本身平滑, 平滑近似恒等,
  // 手绘纹理不受影响; 恒等姿态 D=0 精确还原。旧格式条目无 px/py → 不平滑 (保持旧行为)。
  const hasBindPoints =
    entries.length > 0 && entries.every((e) => e.compIdx < 0 || e.px !== undefined)

  let anyChanged = false
  const dispX = hasBindPoints ? new Float64Array(count) : null
  const dispY = hasBindPoints ? new Float64Array(count) : null
  for (let i = 0; i < count; i++) {
    const e = entries[i]
    if (e.compIdx < 0) {
      outBuffer[i * 2] = 0
      outBuffer[i * 2 + 1] = 0
      continue
    }
    const sgm = ribbon.find((x) => x.compIdx === e.compIdx && x.segIdx === e.bezierIdx)
    if (!sgm) continue
    const s = Math.min(e.s, OUTLINE_SUBDIV)
    const q = sgm.pts[s]
    // 段切向 (相邻采样点方向)。退化段 (miter 凹角斜接点的退化弧, 所有点重合) 的
    // 切向由微小浮点差异决定, 绑定与重进两次构建的方向不同, 大切向位移 u 被放大
    // 成巨大误差 (旧数据兼容: 回退到绑定时刻存储的 bindRibbon 同下标段帧)。
    let prev = sgm.pts[Math.max(0, s - 1)]
    let next = sgm.pts[Math.min(sgm.pts.length - 1, s + 1)]
    const freshChord = Math.hypot(
      sgm.pts[sgm.pts.length - 1].x - sgm.pts[0].x,
      sgm.pts[sgm.pts.length - 1].y - sgm.pts[0].y,
    )
    let tx: number
    let ty: number
    if (freshChord < 0.5) {
      // 退化段: 优先用绑定存储的分解帧 (新数据, 内角圆角锚定到斜接点),
      // 否则回退到 bindRibbon 同下标段的帧 (旧数据); 避免浮点噪声翻转切线方向。
      if (typeof e.tx === 'number' && typeof e.ty === 'number') {
        tx = e.tx
        ty = e.ty
      } else {
        const bs = bindData.bindRibbon?.[e.bezierIdx]
        if (bs?.pts && bs.pts.length === sgm.pts.length) {
          prev = bs.pts[Math.max(0, s - 1)]
          next = bs.pts[Math.min(bs.pts.length - 1, s + 1)]
        }
        tx = next.x - prev.x
        ty = next.y - prev.y
        const bl = Math.hypot(tx, ty) || 1
        tx /= bl
        ty /= bl
      }
    } else {
      tx = next.x - prev.x
      ty = next.y - prev.y
      const tl = Math.hypot(tx, ty) || 1
      tx /= tl
      ty /= tl
    }
    const nx = -ty
    const ny = tx
    // 切向位移随拖拽压缩比 (骨骼长度比) 缩放 — 纹理跟随笔画压缩/拉伸。
    // 不能用带子段弦长比: 改字重时凹角斜接截断使段弦长变化, 大 u 被缩放成卷曲。
    // 法向位移按频率拆分: 低频(宽度)不随拖拽缩放, 高频(凸起/凹口)随缩放。
    // 旧格式迁移条目无 bindSegLen (-1) / vSmooth → 不缩放
    const ut = e.u * (e.bindSegLen && e.bindSegLen > 0 ? uScale : 1)
    let ve = e.v
    if (e.vSmooth !== undefined) {
      const detailScale = Math.min(Math.max(uScale, 0.2), 1.2)
      ve = e.vSmooth + (e.v - e.vSmooth) * detailScale
      // 动态字重: 法向位移按带子宽度比例缩放 (低频宽度分量 + 高频细节都等比缩放),
      // 否则改字重后 v 仍按绝对距离落点 → bend 等粗细不均处字重偏大/偏小扭曲。
      // 旧格式条目 (无 vSmooth) 保持原行为。
      ve *= weightRatio
      // 防穿越钳制 (仅字重变化时): 缩放后内壁不得越过中心线 (凹角内壁过中心线后
      // 扇形法向聚焦成簇 → 折角)。恒等 (weightRatio=1) 与纯拖拽时绝不钳制,
      // 保证重进恒等精确还原。
      if (weightRatio !== 1) {
        const halfNow = (ribbonHalf ?? 0)
        if (halfNow > 0 && ve < -halfNow * 0.85) {
          ve = -halfNow * 0.85
        }
      }
    }
    const rx = q.x + tx * ut + nx * ve
    const ry = q.y + ty * ut + ny * ve
    outBuffer[i * 2] = rx
    outBuffer[i * 2 + 1] = ry
    if (dispX && e.px !== undefined) {
      dispX[i] = rx - e.px
      dispY[i] = ry - e.py!
    }
    anyChanged = true
  }

  if (dispX && dispY) {
    // 迭代平滑直到相邻采样点位移差收敛: 角部阶跃 (可达 15-40 单位) 需要更多遍才能
    // 摊平到相邻点差 < 2.5 (相邻采样间距 ~2), 否则最终拟合曲线在凹陷唇部仍会回折。
    const MAX_DISP_PASSES = 12
    const DISP_GAP_EPS = 2.5
    for (let pass = 0; pass < MAX_DISP_PASSES; pass++) {
      const src = Float64Array.from(dispX)
      const srcY = Float64Array.from(dispY)
      let maxGap = 0
      for (let i = 0; i < count; i++) {
        const prev = i > 0 ? i - 1 : count - 1
        const next = i < count - 1 ? i + 1 : 0
        dispX[i] = 0.5 * src[i] + 0.25 * src[prev] + 0.25 * src[next]
        dispY[i] = 0.5 * srcY[i] + 0.25 * srcY[prev] + 0.25 * srcY[next]
        const dx = dispX[i] - dispX[prev]
        const dy = dispY[i] - dispY[prev]
        const gap = Math.hypot(dx, dy)
        if (gap > maxGap) maxGap = gap
      }
      if (maxGap < DISP_GAP_EPS) break
    }
    for (let i = 0; i < count; i++) {
      const e = entries[i]
      if (e.compIdx < 0 || e.px === undefined) continue
      outBuffer[i * 2] = e.px + dispX[i]
      outBuffer[i * 2 + 1] = e.py! + dispY[i]
    }
  }
  return anyChanged
}

// ==================== 手动绑定: 区域重投影 ====================

/** 在给定带子段集合内找最近子分划点 */
function nearestOnSegments(
  px: number,
  py: number,
  segs: FlatSegment[],
): { sgm: FlatSegment; s: number } | null {
  let best: { sgm: FlatSegment; s: number } | null = null
  let bestDist = Infinity
  for (const sgm of segs) {
    for (let s = 0; s < sgm.pts.length; s++) {
      const q = sgm.pts[s]
      const d = Math.hypot(px - q.x, py - q.y)
      if (d < bestDist) {
        bestDist = d
        best = { sgm, s }
      }
    }
  }
  return best
}

/** 按新锚点重算条目的 s/u/v/bindSegLen (px/py 不变 — 绑定时刻原始轮廓坐标) */
function updateEntryProjection(
  e: OutlineOffsetEntry,
  sgm: FlatSegment,
  s: number,
): void {
  const q = sgm.pts[s]
  const px = e.px!
  const py = e.py!
  const prev = sgm.pts[Math.max(0, s - 1)]
  const next = sgm.pts[Math.min(sgm.pts.length - 1, s + 1)]
  let tx = next.x - prev.x
  let ty = next.y - prev.y
  const tl = Math.hypot(tx, ty) || 1
  tx /= tl
  ty /= tl
  const nx = -ty
  const ny = tx
  const ddx = px - q.x
  const ddy = py - q.y
  const segLen = Math.hypot(
    sgm.pts[sgm.pts.length - 1].x - sgm.pts[0].x,
    sgm.pts[sgm.pts.length - 1].y - sgm.pts[0].y,
  )
  e.bezierIdx = sgm.segIdx
  e.s = s
  e.u = ddx * tx + ddy * ty
  e.v = ddx * nx + ddy * ny
  e.bindSegLen = Math.max(segLen, 0.5)
}

/**
 * 手动绑定: 把采样点区间 [start, end] 强制重投影到指定骨架段。
 * 候选集仅含目标段**自身的边线段** (排除共享角弧): 共享角弧的变形天然是
 * 两段混合, 若允许锚到弧上, 指派给哪一侧都落在同一弧点, 变形不变 —
 * 指派失去意义。锚到目标段边线后, 点严格跟随该段的压缩/平移。
 * 重算 s/u/v/bindSegLen; 随后沿轮廓重算 vSmooth。
 */
export function reprojectEntriesToRefLine(
  bindData: OutlineOffsetBindData,
  ribbon: FlatSegment[],
  start: number,
  end: number,
  refLineIdx: number,
): void {
  const entries = bindData.entries
  const segs: FlatSegment[] = []
  for (const sgm of ribbon) {
    if (sgm.refLineIdx === refLineIdx) segs.push(sgm)
  }
  if (segs.length === 0) return
  const lo = Math.max(0, start)
  const hi = Math.min(entries.length - 1, end)
  for (let i = lo; i <= hi; i++) {
    const e = entries[i]
    if (e.compIdx < 0 || e.px === undefined) continue
    const hit = nearestOnSegments(e.px, e.py, segs)
    if (hit) {
      updateEntryProjection(e, hit.sgm, hit.s)
      e.forcedRefLineIdx = refLineIdx
    }
  }
  recomputeVSmooth(entries)
}

/**
 * 手动绑定: 恢复采样点区间 [start, end] 的自动最近点匹配 (清除 override)。
 */
export function restoreAutomaticEntries(
  bindData: OutlineOffsetBindData,
  ribbon: FlatSegment[],
  start: number,
  end: number,
): void {
  const entries = bindData.entries
  const lo = Math.max(0, start)
  const hi = Math.min(entries.length - 1, end)
  for (let i = lo; i <= hi; i++) {
    const e = entries[i]
    if (e.compIdx < 0 || e.px === undefined) continue
    const hit = nearestOnSegments(e.px, e.py, ribbon)
    if (hit) {
      updateEntryProjection(e, hit.sgm, hit.s)
      delete e.forcedRefLineIdx
    }
  }
  recomputeVSmooth(entries)
}

/**
 * 维护 override 区间列表: 指派 (refLineIdx != null) 或清除 (null) 后合并/切分 runs。
 * runs 仅用于可视化与清除, 丢失不影响变形正确性 (entries 已自洽)。
 */
export function applyOverrideRuns(
  bindData: OutlineOffsetBindData,
  start: number,
  end: number,
  refLineIdx: number | null,
): void {
  const lo = Math.max(0, start)
  const hi = Math.min(bindData.entries.length - 1, end)
  if (hi < lo) return
  if (!Array.isArray(bindData.overrides)) bindData.overrides = []
  const runs = bindData.overrides

  // 先移除与 [lo, hi] 相交的所有 run
  const kept: BindOverrideRun[] = []
  for (const r of runs) {
    if (r.end < lo || r.start > hi) {
      kept.push(r)
    } else if (r.start < lo && r.end > hi) {
      // 从中间切分: 保留两侧
      kept.push({ start: r.start, end: lo - 1, refLineIdx: r.refLineIdx })
      kept.push({ start: hi + 1, end: r.end, refLineIdx: r.refLineIdx })
    } else if (r.start < lo) {
      kept.push({ start: r.start, end: lo - 1, refLineIdx: r.refLineIdx })
    } else if (r.end > hi) {
      kept.push({ start: hi + 1, end: r.end, refLineIdx: r.refLineIdx })
    }
  }
  // 指派时插入新区间并合并相邻同段 run
  if (refLineIdx != null) {
    kept.push({ start: lo, end: hi, refLineIdx })
    kept.sort((a, b) => a.start - b.start)
    const merged: BindOverrideRun[] = []
    for (const r of kept) {
      const last = merged[merged.length - 1]
      if (last && last.refLineIdx === r.refLineIdx && r.start <= last.end + 1) {
        last.end = Math.max(last.end, r.end)
      } else {
        merged.push({ ...r })
      }
    }
    bindData.overrides = merged
  } else {
    bindData.overrides = kept
  }
}

/** 条目当前所属骨架段 (供可视化着色): 手动指派优先; 角弧段返回邻接首段; 未知返回 -2 */
export function entryRefLineIdx(
  e: OutlineOffsetEntry,
  ribbon: FlatSegment[],
): number {
  if (e.compIdx < 0) return -2
  if (e.forcedRefLineIdx !== undefined) return e.forcedRefLineIdx
  const sgm = ribbon.find((x) => x.segIdx === e.bezierIdx)
  if (!sgm) return -2
  if (sgm.refLineIdx >= 0) return sgm.refLineIdx
  if (sgm.arcAdjRefLines && sgm.arcAdjRefLines.length > 0) return sgm.arcAdjRefLines[0]
  return -2
}

/**
 * 对变换后的采样点做 1 次沿轮廓的邻域平滑 (0.5 自身 + 0.25 左右邻居):
 * 消除压缩段角部采样点折叠产生的尖锐折返 (拖拽预览与最终拟合共用同一结果,
 * 松手瞬间无跳变)。闭合轮廓首尾相连。
 */
export function smoothSamplePositions(
  bindData: SampledSkeletonBindData,
  outBuffer: Float64Array,
): void {
  const { samplePoints, componentSampleRanges, componentSegmentMeta } = bindData
  const count = Math.min(samplePoints.length / 2, outBuffer.length / 2)

  // 2 次平滑: 1 次消除相邻点突变, 第 2 次抚平压缩段端点(笔帽)附近的过渡扭结
  let src = new Float64Array(outBuffer.subarray(0, count * 2))
  for (let pass = 0; pass < 2; pass++) {
    const dst = pass === 0 ? outBuffer : new Float64Array(count * 2)
    for (let ri = 0; ri < componentSampleRanges.length; ri++) {
      const range = componentSampleRanges[ri]
      const lo = range.start
      const hi = range.end
      if (hi - lo < 2) continue
      const closed = !!componentSegmentMeta[ri]?.closePath
      for (let i = lo; i < hi; i++) {
        const prev = i > lo ? i - 1 : closed ? hi - 1 : i
        const next = i < hi - 1 ? i + 1 : closed ? lo : i
        dst[i * 2] = 0.5 * src[i * 2] + 0.25 * src[prev * 2] + 0.25 * src[next * 2]
        dst[i * 2 + 1] = 0.5 * src[i * 2 + 1] + 0.25 * src[prev * 2 + 1] + 0.25 * src[next * 2 + 1]
      }
    }
    src = dst
  }
  if (src !== outBuffer) {
    outBuffer.set(src.subarray(0, count * 2))
  }
}

// ==================== 拟合写回 ====================

/**
 * 组件/元数据解析器 (拟合与折线预览共用):
 * 按 range.componentUUID 匹配组件, UUID 失效时按索引回退 (组件被重新生成后 UUID 会变)
 */
function createComponentResolver(
  penComponents: IGlyphComponent[],
  bindData: SampledSkeletonBindData,
): (rangeIdx: number) => { comp: IGlyphComponent | undefined; meta: ComponentSegmentMeta | undefined } {
  const { componentSampleRanges, componentSegmentMeta } = bindData

  const componentMap = new Map<string, IGlyphComponent>()
  for (const comp of penComponents) {
    componentMap.set(comp.uuid, comp)
  }

  const metaMap = new Map<string, ComponentSegmentMeta>()
  for (const meta of componentSegmentMeta) {
    metaMap.set(meta.componentUUID, meta)
  }

  return (rangeIdx: number) => {
    const range = componentSampleRanges[rangeIdx]
    let comp = componentMap.get(range.componentUUID)
    let meta = metaMap.get(range.componentUUID)

    // UUID 查找失败 → 按索引回退（组件被重新生成后 UUID 会变）
    if (!comp && rangeIdx < penComponents.length) {
      comp = penComponents[rangeIdx]
      if (comp) {
        const oldUUID = range.componentUUID
        range.componentUUID = comp.uuid
        if (metaMap.has(oldUUID)) {
          const m = metaMap.get(oldUUID)!
          metaMap.delete(oldUUID)
          m.componentUUID = comp.uuid
          metaMap.set(comp.uuid, m)
        }
        meta = metaMap.get(comp.uuid)
      }
    }

    if (comp && !meta && rangeIdx < componentSegmentMeta.length) {
      meta = componentSegmentMeta[rangeIdx]
    }
    return { comp, meta }
  }
}

/** 新点写回组件: 长度一致原地覆写, 否则整体替换; 同步更新组件包围盒 */
function updateComponentPoints(comp: IGlyphComponent, newPoints: Array<{ x: number; y: number }>): boolean {
  const pts = (comp.value as unknown as IPenComponent).points as Array<{ x: number; y: number }>
  if (!pts || pts.length === 0) return false

  // 检查是否有实质变化
  let hasChanged = newPoints.length !== pts.length
  if (!hasChanged) {
    for (let i = 0; i < pts.length; i++) {
      if (
        skeletonCoordChanged(pts[i].x, newPoints[i].x) ||
        skeletonCoordChanged(pts[i].y, newPoints[i].y)
      ) {
        hasChanged = true
        break
      }
    }
  }

  if (hasChanged) {
    if (newPoints.length === pts.length) {
      // 长度一致：原地覆写坐标（零对象分配，最少响应式触发）
      for (let i = 0; i < pts.length; i++) {
        pts[i].x = newPoints[i].x
        pts[i].y = newPoints[i].y
      }
    } else {
      // 段数变化：整体替换数组（单次响应式触发）
      const newPts: Array<{ x: number; y: number }> = new Array(newPoints.length)
      for (let i = 0; i < newPoints.length; i++) {
        newPts[i] = { x: newPoints[i].x, y: newPoints[i].y }
      }
      ;(comp.value as unknown as IPenComponent).points = newPts
    }

    // 重新读取 points（段数变化时数组已被整体替换）
    const curPts = (comp.value as unknown as IPenComponent).points as Array<{ x: number; y: number }>
    // 清轮廓缓存: points 已变, 缓存的 contour/preview 过期, 避免列表预览/导出复用旧轮廓
    const penValue = comp.value as unknown as IPenComponent & { contour?: unknown; preview?: unknown; contour2?: unknown }
    penValue.contour = undefined
    penValue.preview = undefined
    penValue.contour2 = undefined
    const bound = getBound(curPts)
    const pc = comp as any
    if (
      skeletonCoordChanged(pc.x ?? 0, bound.x) ||
      skeletonCoordChanged(pc.y ?? 0, bound.y) ||
      skeletonCoordChanged(pc.w ?? 0, bound.w) ||
      skeletonCoordChanged(pc.h ?? 0, bound.h)
    ) {
      pc.x = bound.x; pc.y = bound.y; pc.w = bound.w; pc.h = bound.h
    }
  }

  return hasChanged
}

/** 逐段把采样点串成退化贝塞尔 (控制点=端点) 直线序列: [P0,P0,P1,P1] + [P0,P1,P1]... */
function polylineComponentFromSamples(
  outBuffer: Float64Array,
  rangeStart: number,
  rangeEnd: number,
  meta: ComponentSegmentMeta,
): Array<{ x: number; y: number }> {
  const { samplesPerSegment, closePath } = meta

  const points: Array<{ x: number; y: number }> = []
  let sampleOffset = 0
  let isFirstCurve = true

  for (let seg = 0; seg < samplesPerSegment.length; seg++) {
    const count = samplesPerSegment[seg]
    // 每对相邻采样点构成一条直线段; 跳过过短的段 (塌缩段产生的点状毛刺)
    for (let s = 0; s < count - 1; s++) {
      const bi = (rangeStart + sampleOffset + s) * 2
      const p0 = { x: outBuffer[bi], y: outBuffer[bi + 1] }
      const p1 = { x: outBuffer[bi + 2], y: outBuffer[bi + 3] }
      if (Math.hypot(p1.x - p0.x, p1.y - p0.y) < 0.5) continue
      if (isFirstCurve) {
        points.push(
          { x: p0.x, y: p0.y },
          { x: p0.x, y: p0.y },
          { x: p1.x, y: p1.y },
          { x: p1.x, y: p1.y },
        )
        isFirstCurve = false
      } else {
        points.push(
          { x: p0.x, y: p0.y },
          { x: p1.x, y: p1.y },
          { x: p1.x, y: p1.y },
        )
      }
    }
    sampleOffset += count
  }

  if (closePath && points.length >= 4) {
    const firstP0 = points[0]
    const lastP3 = points[points.length - 1]
    if (
      Math.abs(lastP3.x - firstP0.x) > FIT_MAX_ERROR ||
      Math.abs(lastP3.y - firstP0.y) > FIT_MAX_ERROR
    ) {
      // 末段退化贝塞尔的 c2 与 p3 同值, 一并吸附保证闭合处视觉干净
      lastP3.x = firstP0.x
      lastP3.y = firstP0.y
      const lastC2 = points[points.length - 2]
      lastC2.x = firstP0.x
      lastC2.y = firstP0.y
    }
  }

  return points
}

export function applyFittedSamplesToComponents(
  penComponents: IGlyphComponent[],
  outBuffer: Float64Array,
  bindData: SampledSkeletonBindData,
): boolean {
  const { componentSampleRanges, componentSegmentMeta } = bindData
  if (!componentSampleRanges?.length) return false

  if (import.meta.env.DEV) {
    console.log(LOG, 'applyFitted penComps=' + penComponents.length +
      ' ranges=' + componentSampleRanges.length +
      ' metas=' + componentSegmentMeta.length)
  }

  const resolve = createComponentResolver(penComponents, bindData)
  let anyPointChanged = false

  for (let rangeIdx = 0; rangeIdx < componentSampleRanges.length; rangeIdx++) {
    const range = componentSampleRanges[rangeIdx]
    const { comp, meta } = resolve(rangeIdx)
    if (!comp) continue

    // 锁定保护: 锁定的笔不随骨架拖拽/参数变化写回 (轮廓保持锁定时的样子)
    if ((comp as any).lock) continue

    if (!meta) {
      if (import.meta.env.DEV) {
        console.warn(LOG, 'meta missing for uuid=' + range.componentUUID +
          ' rangeIdx=' + rangeIdx + ' metaCount=' + componentSegmentMeta.length +
          ' SKIPPING (prevents crash)')
      }
      continue
    }

    // 直接从 Float64Array 拟合（不构造中间数组）
    const fittedPoints = fitComponentFromSamples(outBuffer, range.start, range.end, meta)
    if (fittedPoints.length === 0) continue

    // DEV: 输出原始 vs 拟合的控制点数量对比
    if (import.meta.env.DEV) {
      const pts = (comp.value as unknown as IPenComponent).points as Array<{ x: number; y: number }>
      console.log(LOG, 'writeback uuid=' + range.componentUUID +
        ' origCP=' + pts.length + ' fittedCP=' + fittedPoints.length +
        (fittedPoints.length !== pts.length ? ' (SEGMENT COUNT CHANGED!)' : ''))
    }

    if (updateComponentPoints(comp, fittedPoints)) {
      anyPointChanged = true
    }
  }

  return anyPointChanged
}

/**
 * 拖拽预览写回: 与拟合写回结构一致, 但不调用 fitCurve,
 * 直接把变换后的采样点串成直线段 (退化贝塞尔) 写入组件,
 * 拖拽过程中以短折线渲染阶段性效果, 松手后由拟合写回恢复曲线。
 */
export function applyPolylineSamplesToComponents(
  penComponents: IGlyphComponent[],
  outBuffer: Float64Array,
  bindData: SampledSkeletonBindData,
): boolean {
  const { componentSampleRanges, componentSegmentMeta } = bindData
  if (!componentSampleRanges?.length) return false

  const resolve = createComponentResolver(penComponents, bindData)
  let anyPointChanged = false

  for (let rangeIdx = 0; rangeIdx < componentSampleRanges.length; rangeIdx++) {
    const range = componentSampleRanges[rangeIdx]
    const { comp, meta } = resolve(rangeIdx)
    if (!comp) continue

    // 锁定保护: 锁定的笔不随骨架拖拽/参数变化写回 (轮廓保持锁定时的样子)
    if ((comp as any).lock) continue

    if (!meta) {
      if (import.meta.env.DEV) {
        console.warn(LOG, 'meta missing for uuid=' + range.componentUUID +
          ' rangeIdx=' + rangeIdx + ' metaCount=' + componentSegmentMeta.length +
          ' SKIPPING (prevents crash)')
      }
      continue
    }

    const polyPoints = polylineComponentFromSamples(outBuffer, range.start, range.end, meta)
    if (polyPoints.length === 0) continue

    if (updateComponentPoints(comp, polyPoints)) {
      anyPointChanged = true
    }
  }

  return anyPointChanged
}
