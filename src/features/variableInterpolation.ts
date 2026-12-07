/**
 * 可变参数差值引擎 (密集采样版)
 * - 每个可变参数有 N 个关键帧, 按 value 排序后取最小/最大作为两端
 * - 差值在关键帧图层之间按钢笔组件顺序进行 (数量必须一致; 锚点数不再要求一致)
 * - 每支笔按弧长比密集采样; 关键帧两端用带约束 DTW 匹配到坐标最近的点
 *   (单调不打结、带宽防远距离乱配、首尾锚定) —— 局部被拉长的段角点配角点, 不被抹平
 * - 插值后的采样点拟合回贝塞尔曲线 (fitSamplesToBeziers), 组件变换 (x/y/w/h/rotation/flipX/flipY) 组件级插值
 * - 多变量以首个变量最小关键帧图层为基准, 各变量独立叠加 delta
 * - 输出 API 与旧版一致: Map<uuid, {points, x, y, w, h, rotation, flipX, flipY}>
 */
import type { ICustomGlyph, IGlyphComponent, IPenComponent } from '@/core/types'
import { getBound } from '@/core/utils/math'
import { getLayerUUIDs, getPenComponentsInLayer, DEFAULT_LAYER_SENTINEL } from './layerUtils'
import { splitPenComponentIntoSegments } from './skeletonSampling'
import { fitSamplesToBeziers } from './skeletonFitting'
import { bezierCurve } from './bezierCurve'
import i18n from '@/i18n'

export interface InterpolationResult {
  success: boolean
  error?: string
  /** 差值后每组件数据：拟合后的贝塞尔点 + 全量 transform */
  interpolatedComponents?: Map<string, {
    points: Array<{ x: number; y: number }>
    x: number; y: number; w: number; h: number
    rotation: number; flipX: boolean; flipY: boolean
  }>
}

type P = { x: number; y: number }
type Seg = [P, P, P, P]

/** 全字形采样点总量预算 (与骨架 SAMPLE_TOTAL 同量级) */
const TOTAL_SAMPLE_BUDGET = 1200
const MIN_SAMPLES_PER_PEN = 24
const MAX_SAMPLES_PER_PEN = 600
/** DTW 匹配带宽 = 样本数的该比例 (Sakoe-Chiba 带) */
const DTW_BAND_RATIO = 0.08
/** 闭合路径拍平后末点与首点对齐的容差 */
const CLOSE_SNAP_EPS = 2

function rawPoints(comp: IGlyphComponent): Array<{ x: number; y: number }> {
  const p = (comp.value as IPenComponent)?.points
  return (p && Array.isArray(p)) ? p.map((pt: any) => ({ x: pt.x, y: pt.y })) : []
}

function penCompsInLayer(glyph: ICustomGlyph, layer: string): IGlyphComponent[] {
  // 哨兵值代表默认图层(不属于任何具名图层的组件), 由共享图层工具解析
  return getPenComponentsInLayer(glyph, layer)
}

function layerLabel(layer: string): string {
  if (layer === DEFAULT_LAYER_SENTINEL) {
    return i18n.global.t('panels.paramsPanel.layerPicker.noLayer') as string
  }
  return layer
}

export function getAllLayerUUIDs(glyph: ICustomGlyph): Set<string> {
  const s = new Set<string>()
  if (glyph.layers) for (const uuids of Object.values(glyph.layers)) for (const uuid of uuids) s.add(uuid)
  return s
}

export function getPreviewDisplayUUIDs(glyph: ICustomGlyph): Set<string> {
  const vs = glyph.variables
  if (!vs?.length) return new Set()
  const sorted = [...vs[0].keyframes].sort((a, b) => Number(a.value) - Number(b.value))
  if (sorted.length === 0) return new Set()
  return getLayerUUIDs(glyph, sorted[0].layer)
}

// ==================== 弧长采样 ====================

interface SegArcTable {
  seg: Seg
  pts: P[]
  cum: number[]
  len: number
}

/** 用 32 段折线近似一段三次贝塞尔的累计弧长表 */
function buildSegArcTable(seg: Seg): SegArcTable {
  const N = 32
  const pts: P[] = new Array(N + 1)
  const cum: number[] = new Array(N + 1)
  let acc = 0
  pts[0] = { x: seg[0].x, y: seg[0].y }
  cum[0] = 0
  let prev = pts[0]
  for (let k = 1; k <= N; k++) {
    const p = bezierCurve.q(seg, k / N)
    pts[k] = p
    acc += Math.hypot(p.x - prev.x, p.y - prev.y)
    cum[k] = acc
    prev = p
  }
  return { seg, pts, cum, len: acc }
}

interface PenSampler {
  closePath: boolean
  tables: SegArcTable[]
  totalLen: number
}

/** 构建一支钢笔的弧长采样器; 退化笔 (无有效段) 返回 null */
function buildPenSampler(comp: IGlyphComponent): PenSampler | null {
  const { segments, closePath } = splitPenComponentIntoSegments(comp)
  if (!segments.length) return null
  const tables = segments.map(buildSegArcTable)
  let totalLen = 0
  for (const t of tables) totalLen += t.len

  // 闭合路径且末段终点未回到首锚点: 追加直线收尾段 (对齐渲染器 closePath 直线收尾语义)
  const first = segments[0][0]
  const lastEnd = segments[segments.length - 1][3]
  if (closePath && (Math.abs(lastEnd.x - first.x) > 1e-6 || Math.abs(lastEnd.y - first.y) > 1e-6)) {
    const lineSeg: Seg = [
      { x: lastEnd.x, y: lastEnd.y },
      { x: lastEnd.x, y: lastEnd.y },
      { x: first.x, y: first.y },
      { x: first.x, y: first.y },
    ]
    const table = buildSegArcTable(lineSeg)
    tables.push(table)
    totalLen += table.len
  }

  if (totalLen <= 0) return null
  return { closePath, tables, totalLen }
}

/** 按弧长比 u∈[0,1] 在笔上取点 (二分定位折线区间, 弧长线性插值 t) */
function pointAtArcRatio(sampler: PenSampler, u: number): P {
  const target = Math.max(0, Math.min(1, u)) * sampler.totalLen
  let acc = 0
  const last = sampler.tables[sampler.tables.length - 1]
  for (const table of sampler.tables) {
    if (target <= acc + table.len || table === last) {
      if (table.len <= 0) return { x: table.pts[0].x, y: table.pts[0].y }
      const local = Math.max(0, Math.min(table.len, target - acc))
      const { cum } = table
      let lo = 0
      let hi = cum.length - 1
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1
        if (cum[mid] < local) lo = mid
        else hi = mid
      }
      const segLen = cum[hi] - cum[lo] || 1
      const frac = (local - cum[lo]) / segLen
      const t = (lo + frac) / (cum.length - 1)
      return bezierCurve.q(table.seg, t)
    }
    acc += table.len
  }
  return { x: last.pts[last.pts.length - 1].x, y: last.pts[last.pts.length - 1].y }
}

/** 在笔上按一组弧长比采样 */
function samplePen(sampler: PenSampler, ratios: number[]): P[] {
  const out: P[] = new Array(ratios.length)
  for (let i = 0; i < ratios.length; i++) {
    out[i] = pointAtArcRatio(sampler, ratios[i])
  }
  return out
}

/** 等分弧长比网格 */
function makeRatios(count: number): number[] {
  const ratios: number[] = new Array(count)
  for (let i = 0; i < count; i++) {
    ratios[i] = count > 1 ? i / (count - 1) : 0
  }
  return ratios
}

// ==================== DTW 最近点匹配 ====================

/**
 * 带约束 DTW (Sakoe-Chiba 带): 把 lo 的每个采样点匹配到 hi 上坐标最近的点。
 * 约束: 单调性 (匹配顺序不可逆, 拓扑不打结)、带宽 = max(n,m)×bandRatio (防远距离乱配)、
 * 首尾锚定 (lo[0]↔hi[0], lo[n-1]↔hi[m-1])。
 * 返回 matchIdx: number[], matchIdx[i] = 与 lo[i] 配对的 hi 索引 (单调不减)。
 */
function matchSamplesDtw(lo: P[], hi: P[], bandRatio: number = DTW_BAND_RATIO): number[] {
  const n = lo.length
  const m = hi.length
  const match: number[] = new Array(n)
  if (n === 0) return match
  if (m === 0) {
    for (let i = 0; i < n; i++) match[i] = 0
    return match
  }
  if (m === 1) {
    for (let i = 0; i < n; i++) match[i] = 0
    return match
  }

  const band = Math.max(2, Math.round(Math.max(n, m) * bandRatio))
  const INF = Infinity
  const cost = new Float64Array(n * m).fill(INF)
  const dir = new Uint8Array(n * m) // 1=左上(diag) 2=上 3=左
  const dist = (i: number, j: number) => Math.hypot(lo[i].x - hi[j].x, lo[i].y - hi[j].y)

  cost[0] = dist(0, 0)
  for (let i = 0; i < n; i++) {
    const jLo = Math.max(0, i - band)
    const jHi = Math.min(m - 1, i + band)
    for (let j = jLo; j <= jHi; j++) {
      if (i === 0 && j === 0) continue
      let best = INF
      let bestDir = 0
      if (i > 0) {
        const c = cost[(i - 1) * m + j]
        if (c < best) { best = c; bestDir = 2 }
      }
      if (i > 0 && j > 0) {
        const c = cost[(i - 1) * m + (j - 1)]
        if (c < best) { best = c; bestDir = 1 }
      }
      if (j > 0) {
        const c = cost[i * m + (j - 1)]
        if (c < best) { best = c; bestDir = 3 }
      }
      if (best < INF) {
        cost[i * m + j] = best + dist(i, j)
        dir[i * m + j] = bestDir
      }
    }
  }

  // 回溯: 每行记录路径中最小的 j (单调的 lo→hi 映射)
  let i = n - 1
  let j = m - 1
  while (i > 0 || j > 0) {
    match[i] = j
    const d = dir[i * m + j]
    if (d === 2) i--
    else if (d === 3) j--
    else { i--; j-- } // 1 或不可达回退 (首尾锚定保证 (n-1,m-1) 可达)
  }
  match[0] = 0
  return match
}

// ==================== 匹配缓存 (滑杆拖动帧间复用) ====================

interface VarMatchEntry {
  /** 关键帧层几何签名: 变化时重算匹配 */
  sig: string
  /** 每支笔: lo 采样网格 + hi 匹配点 (hiGrid[match[i]] 与 loGrid[i] 配对) */
  perPen: Array<{ lo: P[]; hi: P[]; match: number[] }>
}

const varMatchCache = new Map<string, VarMatchEntry>()

function penSig(sampler: PenSampler, comp: IGlyphComponent): string {
  const pts = rawPoints(comp)
  let sq = 0
  for (const p of pts) sq += p.x * p.x + p.y * p.y
  return `${pts.length}|${sampler.totalLen.toFixed(1)}|${sq.toFixed(0)}`
}

// ==================== 主差值入口 ====================

export function interpolateGlyphOutline(glyph: ICustomGlyph): InterpolationResult {
  const variables = glyph.variables
  if (!variables || variables.length === 0) {
    return { success: true, interpolatedComponents: new Map() }
  }

  const firstSorted = [...variables[0].keyframes].sort((a, b) => Number(a.value) - Number(b.value))
  if (firstSorted.length < 2) {
    return { success: false, error: i18n.global.t('panels.paramsPanel.variablesPanel.keyframesInsufficient') as string }
  }

  // 快路径：单变量且值精确落在关键帧端点（t=0/1）时，显示轮廓即该关键帧图层的
  // 原始笔形，无需采样/DTW/拟合。手绘模板的默认值命中此路径——拖拽骨架时每帧渲染
  // 不再重复跑插值引擎（此前 1ms+ 级别，WKWebView 下放大数倍导致拖拽卡顿）
  if (variables.length === 1) {
    const kf = variables[0].keyframes ?? []
    const lo = firstSorted[0]
    const hi = firstSorted[firstSorted.length - 1]
    const v = Number(variables[0].value)
    let hitLayer: string | null = null
    if (Math.abs(v - Number(lo.value)) < 1e-9) hitLayer = lo.layer
    else if (Math.abs(v - Number(hi.value)) < 1e-9) hitLayer = hi.layer
    if (hitLayer) {
      const map = new Map<string, {
        points: Array<{ x: number; y: number }>
        x: number; y: number; w: number; h: number
        rotation: number; flipX: boolean; flipY: boolean
      }>()
      for (const comp of penCompsInLayer(glyph, hitLayer)) {
        const vp = comp.value as IPenComponent
        if (!vp || !Array.isArray(vp.points)) continue
        map.set(comp.uuid, {
          points: vp.points.map((pt: any) => ({ x: pt.x, y: pt.y })),
          x: (comp as any).x ?? 0,
          y: (comp as any).y ?? 0,
          w: (comp as any).w ?? 0,
          h: (comp as any).h ?? 0,
          rotation: (comp as any).rotation ?? 0,
          flipX: (comp as any).flipX ?? false,
          flipY: (comp as any).flipY ?? false,
        })
      }
      return { success: true, interpolatedComponents: map }
    }
  }

  const displayLayer = firstSorted[0].layer
  const baseComps = penCompsInLayer(glyph, displayLayer)
  if (baseComps.length === 0) {
    return {
      success: false,
      error: i18n.global.t('panels.paramsPanel.variablesPanel.noPenComponentInLayer', { layer: layerLabel(displayLayer) }) as string,
    }
  }

  // 1. 基准层 (首个变量最小关键帧图层) 的采样计划
  const baseSamplers = baseComps.map((c) => buildPenSampler(c))
  const validLens = baseSamplers.map((s) => (s ? s.totalLen : 0))
  const baseTotalLen = validLens.reduce((a, b) => a + b, 0) || 1
  const ratiosPerPen: number[][] = baseSamplers.map((s, i) => {
    if (!s) return []
    const m = Math.max(MIN_SAMPLES_PER_PEN, Math.min(MAX_SAMPLES_PER_PEN, Math.round(TOTAL_SAMPLE_BUDGET * s.totalLen / baseTotalLen)))
    return makeRatios(m)
  })

  // 每支笔的累计 delta (在基准网格上)
  const perPenDelta: P[][] = ratiosPerPen.map((ratios) => ratios.map(() => ({ x: 0, y: 0 })))

  // 2. 逐变量叠加 delta (几何 + 变换)
  const xfDelta = baseComps.map(() => ({ x: 0, y: 0, w: 0, h: 0, rotation: 0, flipX: 0, flipY: 0 }))

  for (const variable of variables) {
    const sorted = [...variable.keyframes].sort((a, b) => Number(a.value) - Number(b.value))
    if (sorted.length < 2) continue
    const loKf = sorted[0]
    const hiKf = sorted[sorted.length - 1]
    const loVal = Number(loKf.value)
    const hiVal = Number(hiKf.value)
    if (loVal === hiVal) continue

    const loComps = penCompsInLayer(glyph, loKf.layer)
    const hiComps = penCompsInLayer(glyph, hiKf.layer)
    if (loComps.length !== baseComps.length || hiComps.length !== baseComps.length) {
      const mismatchLayer = loComps.length !== baseComps.length ? loKf.layer : hiKf.layer
      return {
        success: false,
        error: i18n.global.t('panels.paramsPanel.variablesPanel.pointCountMismatch', { layer: layerLabel(mismatchLayer) }) as string,
      }
    }

    let t = (Number(variable.value) - loVal) / (hiVal - loVal)
    t = Math.max(0, Math.min(1, t))

    // 匹配缓存: 关键帧几何不变时复用 (滑杆拖动只变 t)
    let entry = varMatchCache.get(variable.uuid)
    let sig = ''
    for (let ci = 0; ci < baseComps.length; ci++) {
      const loS = buildPenSampler(loComps[ci])
      const hiS = buildPenSampler(hiComps[ci])
      sig += `${ci}:${loS ? penSig(loS, loComps[ci]) : 'null'}|${hiS ? penSig(hiS, hiComps[ci]) : 'null'};`
    }
    if (!entry || entry.sig !== sig) {
      const perPen: VarMatchEntry['perPen'] = []
      for (let ci = 0; ci < baseComps.length; ci++) {
        const ratios = ratiosPerPen[ci]
        const loS = buildPenSampler(loComps[ci])
        const hiS = buildPenSampler(hiComps[ci])
        const lo = loS ? samplePen(loS, ratios) : []
        const hi = hiS ? samplePen(hiS, ratios) : []
        perPen.push({ lo, hi, match: matchSamplesDtw(lo, hi) })
      }
      entry = { sig, perPen }
      varMatchCache.set(variable.uuid, entry)
    }

    for (let ci = 0; ci < baseComps.length; ci++) {
      const ratios = ratiosPerPen[ci]
      const { lo, hi, match } = entry!.perPen[ci]
      if (ratios.length === 0 || lo.length !== ratios.length) continue

      if (t > 0) {
        const delta = perPenDelta[ci]
        for (let k = 0; k < ratios.length; k++) {
          const hp = hi[match[k]]
          if (hp) {
            delta[k].x += (hp.x - lo[k].x) * t
            delta[k].y += (hp.y - lo[k].y) * t
          }
        }
      }

      // 组件变换 delta (与旧版一致: x/y/w/h 由拟合点包围盒反算, 此处只积累)
      const loC = loComps[ci]
      const hiC = hiComps[ci]
      xfDelta[ci].x += ((hiC.x ?? 0) - (loC.x ?? 0)) * t
      xfDelta[ci].y += ((hiC.y ?? 0) - (loC.y ?? 0)) * t
      xfDelta[ci].w += ((hiC.w ?? 0) - (loC.w ?? 0)) * t
      xfDelta[ci].h += ((hiC.h ?? 0) - (loC.h ?? 0)) * t
      xfDelta[ci].rotation += ((hiC.rotation ?? 0) - (loC.rotation ?? 0)) * t
      xfDelta[ci].flipX += ((hiC.flipX ? 1 : 0) - (loC.flipX ? 1 : 0)) * t
      xfDelta[ci].flipY += ((hiC.flipY ? 1 : 0) - (loC.flipY ? 1 : 0)) * t
    }
  }

  // 3. 基准网格 + 累计 delta → 拟合回贝塞尔 → 输出
  const result = new Map<string, { points: P[]; x: number; y: number; w: number; h: number; rotation: number; flipX: boolean; flipY: boolean }>()
  for (let ci = 0; ci < baseComps.length; ci++) {
    const comp = baseComps[ci]
    const ratios = ratiosPerPen[ci]
    const sampler = baseSamplers[ci]
    let outPts: P[]

    if (!sampler || ratios.length === 0) {
      // 退化笔: 无有效采样段, 原样输出原始点
      outPts = rawPoints(comp)
    } else {
      const baseGrid = samplePen(sampler, ratios)
      const delta = perPenDelta[ci]
      const interp: P[] = new Array(ratios.length)
      for (let k = 0; k < ratios.length; k++) {
        interp[k] = { x: baseGrid[k].x + delta[k].x, y: baseGrid[k].y + delta[k].y }
      }
      // 拟合采样点 → 贝塞尔 → 拍平为钢笔点格式 (段间共享端点)
      const beziers = fitSamplesToBeziers(interp)
      const flat: P[] = []
      beziers.forEach((bez, b) => {
        if (b === 0) flat.push(bez[0], bez[1], bez[2], bez[3])
        else flat.push(bez[1], bez[2], bez[3])
      })
      if (sampler.closePath && flat.length >= 4) {
        const f = flat[0]
        const l = flat[flat.length - 1]
        if (Math.abs(l.x - f.x) > CLOSE_SNAP_EPS || Math.abs(l.y - f.y) > CLOSE_SNAP_EPS) {
          l.x = f.x
          l.y = f.y
        }
      }
      outPts = flat
    }

    // 从插值后锚点反算包围盒 (与旧版一致: x/y/w/h 由点集决定, rotation/flip 叠加 delta)
    const bound = outPts.length > 0
      ? getBound(outPts)
      : { x: comp.x ?? 0, y: comp.y ?? 0, w: comp.w ?? 0, h: comp.h ?? 0 }
    const xf = xfDelta[ci]
    result.set(comp.uuid, {
      points: outPts,
      x: bound.x,
      y: bound.y,
      w: bound.w,
      h: bound.h,
      rotation: (comp.rotation ?? 0) + xf.rotation,
      flipX: ((comp.flipX ? 1 : 0) + xf.flipX) > 0.5,
      flipY: ((comp.flipY ? 1 : 0) + xf.flipY) > 0.5,
    })
  }

  return { success: true, interpolatedComponents: result }
}
