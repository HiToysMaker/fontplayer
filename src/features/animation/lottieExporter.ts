/**
 * Lottie JSON 导出器
 *
 * 每个字形组件一个图层；图层内每个关键帧一组形状（拓扑可任意变化），
 * 组与组之间按关键帧区间做透明度交叉淡化（前半段淡入、后半段淡出），
 * hidden 关键帧的组恒为透明，从而支持淡入淡出效果。
 * 坐标：em → px（y 轴翻转）。
 *
 * 实例隔离与内存管理：
 * - 关键帧外层循环：每个关键帧创建一次烘焙克隆（组件 rekey + 字符参数/脚本 + 常量注入），
 *   提取全部组件轮廓后立即释放全部临时实例，不缓存任何轮廓/SDF
 */

import type { IAnimationClip, IAnimationKeyframe, ICharacterFileLite, IComponent, ICustomGlyph, IGlyphComponent } from '@/core/types'
import type { IContour } from '@/core/font/types'
import { PathType } from '@/core/font/types'
import { ContourConverter } from '@/core/font/converter'
import { hexToRgb } from './sdf'

/** 解析组件填充色 → [r, g, b, a]（支持 #rgb/#rrggbb/#rrggbbaa 与 rgba()/rgb()；透明色不再回退黑色） */
function parseColorToRgba(color: string): [number, number, number, number] {
  const s = (color || '#000').trim()
  if (s.startsWith('#')) {
    const h = s.slice(1)
    const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h
    if (full.length === 6) {
      const num = parseInt(full, 16)
      if (!Number.isNaN(num)) return [(num >> 16) & 0xff, (num >> 8) & 0xff, num & 0xff, 255]
    }
    if (full.length === 8) {
      const num = parseInt(full, 16)
      if (!Number.isNaN(num)) return [(num >> 24) & 0xff, (num >> 16) & 0xff, (num >> 8) & 0xff, num & 0xff]
    }
    return [0, 0, 0, 255]
  }
  const m = s.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/)
  if (m) {
    return [
      parseInt(m[1]),
      parseInt(m[2]),
      parseInt(m[3]),
      Math.round((m[4] !== undefined ? parseFloat(m[4]) : 1) * 255),
    ]
  }
  return [0, 0, 0, 255]
}
import { useProjectStore } from '@/stores/project'
import { executeGlyphScript } from '@/core/script/ScriptExecutor'
import { instanceManager } from '@/core/instance'
import { CustomGlyph } from '@/core/instance/CustomGlyph'
import { fontRenderStyle } from '@/core/script/globals'
import {
  applyKeyframeParamsToCharacter,
  characterGlyphComponents,
  characterOrderedComponents,
  characterLayoutGrid,
  componentFillColor,
  createBakeClone,
  executeAllGlyphScriptsOnClone,
  visibleComponentsForBake,
  withKeyframeConstantsMap,
  type SdfMetrics,
} from './render'
import { interpolateKeyframes } from './vectorRender'

const round2 = (v: number) => Math.round(v * 100) / 100

type Shape = { c: boolean; v: number[][]; i: number[][]; o: number[][] }

/**
 * 沿闭合三次贝塞尔路径按弧长均匀重采样为 n 个顶点（v/i/o）。
 * 关键帧间同一形状槽位的顶点数不一致时，Lottie 路径关键帧无法一一对应插值，
 * 原逻辑会退化为「静态形状 + 透明度交叉淡化」（阴影错位的根因）。
 * 这里按弧长统一顶点数后即可正常形变插值；切向手柄按 1/3 弧长规则近似。
 */

function contourToShapePoints(contour: IContour, metrics: SdfMetrics) {
  const n = contour.length
  if (n === 0) return null
  const v: number[][] = []
  const ins: number[][] = []
  const outs: number[][] = []
  // 原始坐标即画布 y-down 坐标，与 lottie 一致，直接使用
  const pts = (p: { x: number; y: number }): number[] => [round2(p.x), round2(p.y)]
  const rel = (a: { x: number; y: number }, b: { x: number; y: number }): number[] => [
    round2(a.x - b.x),
    round2(a.y - b.y),
  ]

  for (let j = 0; j < n; j++) {
    const seg = contour[j]
    v.push(pts(seg.start))
    ins.push([0, 0])
    outs.push([0, 0])
  }
  for (let j = 0; j < n; j++) {
    const seg = contour[j]
    const next = (j + 1) % n
    if (seg.type === PathType.LINE) {
      // 直线：切向量为 0
    } else if (seg.type === PathType.QUADRATIC_BEZIER) {
      // 二次贝塞尔转三次：cp1 = start + 2/3(control-start), cp2 = end + 2/3(control-end)
      const cp1 = {
        x: seg.start.x + (2 / 3) * (seg.control.x - seg.start.x),
        y: seg.start.y + (2 / 3) * (seg.control.y - seg.start.y),
      }
      const cp2 = {
        x: seg.end.x + (2 / 3) * (seg.control.x - seg.end.x),
        y: seg.end.y + (2 / 3) * (seg.control.y - seg.end.y),
      }
      outs[j] = rel(cp1, seg.start)
      ins[next] = rel(cp2, seg.end)
    } else if (seg.type === PathType.CUBIC_BEZIER) {
      outs[j] = rel(seg.control1, seg.start)
      ins[next] = rel(seg.control2, seg.end)
    }
  }
  return { c: true, v, i: ins, o: outs }
}

/** 组透明度关键帧（帧号；与相邻关键帧交叉淡化） */

export interface LottieExportOptions {
  clip: IAnimationClip
  char: ICharacterFileLite
  metrics: SdfMetrics
  /** 渲染样式（轮廓/黑白/彩色），默认跟随编辑页面 fontRenderStyle */
  style?: 'contour' | 'black' | 'color'
  onProgress?: (done: number, total: number) => void
}

/**
 * 生成 Lottie JSON（字符串）。
 * 分辨率为 unitsPerEm × unitsPerEm。
 */
export function buildLottieJson(opts: LottieExportOptions): string {
  const { clip, char, metrics, onProgress } = opts
  const style = opts.style ?? (fontRenderStyle.value as 'contour' | 'black' | 'color')
  const fps = clip.fps || 30
  const file = useProjectStore().selectedFile
  // 画布尺寸与编辑画布逻辑尺寸一致（file.width × file.height），避免笔画越界被裁切
  const canvasW = file?.width || metrics.advanceWidth || metrics.unitsPerEm
  const canvasH = file?.height || metrics.unitsPerEm
  const kfs = [...clip.keyframes].sort((a, b) => a.time - b.time)
  const firstTime = kfs.length > 0 ? kfs[0].time : 0
  const lastTime = kfs.length > 0 ? kfs[kfs.length - 1].time : 0
  const totalFrames = Math.max(1, Math.round((lastTime - firstTime) * fps))
  // 关键帧 t 与 totalFrames 对齐（末帧 t === totalFrames）；Lottie 渲染区间为 [ip, op)，
  // op 必须比末帧多 1，否则末帧永远不可达——末笔会在 op-1 处定格在插值中间态（断笔）。
  const opFrames = totalFrames + 1

  // comp|k -> 形状数组（每轮廓一个 {c,v,i,o}）；null = 隐藏或无轮廓
  const shapeMap = new Map<string, Array<{ c: boolean; v: number[][]; i: number[][]; o: number[][] }> | null>()

  const totalWork = Math.max(1, kfs.length)
  let done = 0

  // 叶子信息：key（稳定身份）→ 组件 + 填充色；各关键帧按同一 key 对齐
  interface FlatLeaf {
    key: string
    comp: IComponent
    fill: string
    /** 累积的父字形 ox/oy 偏移（编辑坐标定位） */
    ox: number
    oy: number
  }
  const leafFills = new Map<string, string>()
  // 每关键帧的叶子出现顺序（用于确定最终图层 z 序）
  const kfKeyOrders: string[][] = []

  /** 烘焙一次（克隆 + 关键帧参数 + 脚本执行）并展平叶子，返回叶子列表与形状 */
  function bakeOnce(kfLike: { params?: Record<string, unknown>; charParams?: Record<string, unknown>; hidden?: boolean; constants?: Record<string, number> }): {
    leaves: Map<string, FlatLeaf>
    shapes: Map<string, Shape[] | null>
    order: string[]
  } {
    const session = createBakeClone(char)
    try {
      applyKeyframeParamsToCharacter(session.clone, kfLike as IAnimationKeyframe, undefined, session.uuidMap)
      const hasCharAnim = kfLike.charParams && Object.keys(kfLike.charParams).length > 0
      session.runCharacterScript(hasCharAnim)
      // 执行字形脚本：生成子组件与颜色（脚本型字形的轮廓/颜色在运行时才有）
      executeAllGlyphScriptsOnClone(session.clone)

      // 从克隆展平叶子组件（脚本生成的子组件按名字对齐各关键帧）
      const leaves = new Map<string, FlatLeaf>()
      const nameCount = new Map<string, number>()
      const order: string[] = []
      const seen = new Set<string>()
      const flattenClone = (components: IComponent[], parentFill?: string, ox = 0, oy = 0, scope = '') => {
        for (const top of components) {
          if (top.type === 'glyph') {
            // 与转换器编辑路径一致：执行字形脚本后取实例的 components
            // （= 字形自身组件 + 脚本生成组件，脚本型字形只有后者）
            const glyphValue = top.value as ICustomGlyph | undefined
            if (glyphValue) {
              try {
                executeGlyphScript(glyphValue, top.uuid)
              } catch (err) {
                if (import.meta.env.DEV) {
                  console.warn('[lottieExporter] glyph script failed:', top.uuid, err)
                }
              }
            }
            const instance = instanceManager.acquireTemporaryInstance(
              top.uuid,
              () => new CustomGlyph(glyphValue as ICustomGlyph),
              'glyph',
            ) as unknown as { components?: IComponent[] } | null
            const subs = ((instance?.components ?? glyphValue?.components ?? []) as IComponent[]).filter(
              (c) => c != null,
            )
            const fill =
              (top as { fillColor?: string }).fillColor ||
              ((top as { value?: { fillColor?: string } }).value?.fillColor) ||
              parentFill
            // 字形组件定位只用 ox/oy（不含 x/y）
            const gx = (top as IGlyphComponent).ox ?? 0
            const gy = (top as IGlyphComponent).oy ?? 0
            // 身份作用域 = 祖先字形名链（名字跨关键帧/脚本重生成稳定）
            const gName =
              (top as { name?: string }).name ||
              ((glyphValue as { name?: string } | undefined)?.name) ||
              top.uuid
            const childScope = scope ? `${scope}/${gName}` : gName
            flattenClone(subs, fill, ox + gx, oy + gy, childScope)
            continue
          }
          // 叶子身份：字形作用域内的类型+域内序号（全局序号在叶子数变化时会跨字形串位，
          // 导致关键帧间错配、组件"漂移"）
          const leafScope = scope || 'root'
          const name = `${leafScope}::${top.type}`
          const n = (nameCount.get(name) ?? 0) + 1
          nameCount.set(name, n)
          const key = n > 1 ? `${name}#${n}` : name
          const fill =
            (top as { fillColor?: string }).fillColor ||
            ((top as { value?: { fillColor?: string } }).value?.fillColor) ||
            parentFill ||
            '#000'
          leaves.set(key, { key, comp: top, fill, ox, oy })
          if (!seen.has(key)) {
            seen.add(key)
            order.push(key)
          }
        }
      }
      // 字符级 z 序与应用渲染一致：按 orderedList（characterOrderedComponents），
      // 而非 components 原始数组顺序。
      // hiddenComponents（按原始 uuid）同样生效：被隐藏组件的叶子不进入本帧展平，
      // 形状缺失 → 交叉淡化组在其出现帧淡入（与编辑管线 vectorRender 语义对齐）。
      flattenClone(visibleComponentsForBake(session, kfLike as IAnimationKeyframe))

      const shapes = new Map<string, Shape[] | null>()
      for (const [key, leaf] of leaves) {
        // 整字符隐藏 → 无形状
        if (kfLike.hidden) {
          shapes.set(key, null)
          continue
        }
        const contours = withKeyframeConstantsMap(kfLike.constants, () =>
          ContourConverter.componentsToContoursEditing([leaf.comp], { x: leaf.ox, y: leaf.oy }),
        )
        const list: Shape[] = []
        for (const contour of contours) {
          const shape = contourToShapePoints(contour, metrics)
          if (shape) list.push(shape)
        }
        shapes.set(key, list.length > 0 ? list : null)
      }
      return { leaves, shapes, order }
    } finally {
      session.release()
    }
  }

  for (let k = 0; k < kfs.length; k++) {
    const kf = kfs[k]
    // 每个关键帧一次烘焙克隆（rekey 隔离 + 常量注入），结束即释放
    const baked = bakeOnce(kf)
    for (const [key, leaf] of baked.leaves) {
      if (!leafFills.has(key)) leafFills.set(key, leaf.fill)
    }
    kfKeyOrders.push(baked.order)
    for (const [key, shapes] of baked.shapes) {
      shapeMap.set(`${key}|${k}`, shapes)
    }
    done++
    onProgress?.(done, totalWork)
  }

  // 图层 z 序：取叶子数最多的关键帧的展平顺序为规范（= 应用在该帧的绘制顺序：
  // 字形内先画者在下）。「绽放」类动画首帧只有内层花瓣，若按首见顺序排，
  // 内层会沉到底层被后出现的外层花瓣盖住。
  let canonOrder = kfKeyOrders[0] ?? []
  for (const seq of kfKeyOrders) {
    if (seq.length > canonOrder.length) canonOrder = seq
  }
  const inCanon = new Set(canonOrder)
  const leafOrder = [...canonOrder]
  for (const seq of kfKeyOrders) {
    for (const key of seq) {
      if (!inCanon.has(key)) {
        inCanon.add(key)
        leafOrder.push(key)
      }
    }
  }

  // —— 顶点数不一致的相邻关键帧：按参数插值细采样（与动效逐帧渲染同语义）。
  // 插值采样点之间拓扑一致 → 正常形变；拓扑变化只发生在相邻采样点之间，
  // 用极短交叉淡化过渡，视觉与动效一致，且不会出现形状变形。 ——
  const sampleShapesByKey = new Map<string, Array<{ time: number; shapes: Shape[] | null }>>()

  const SAMPLING_STEP_FRAMES = 3
  for (let k = 0; k < kfs.length - 1; k++) {
    const kfA = kfs[k]
    const kfB = kfs[k + 1]
    if (kfA.hidden || kfB.hidden) continue
    // 任一图层在两关键帧间顶点数不一致 → 细化采样
    let need = false
    for (const key of leafOrder) {
      const a = shapeMap.get(`${key}|${k}`) ?? null
      const b = shapeMap.get(`${key}|${k + 1}`) ?? null
      if (a && b && a.length === b.length && a.some((sa, si) => sa.v.length !== b[si].v.length)) {
        need = true
        break
      }
    }
    if (!need) continue

    const dur = Math.max(0.001, kfB.time - kfA.time)
    const n = Math.max(2, Math.ceil((dur * fps) / SAMPLING_STEP_FRAMES))
    for (let s = 1; s < n; s++) {
      const t = s / n
      const time = kfA.time + dur * t
      // 与动效逐帧渲染同一条插值路径（关键帧增量 + 当前值补全 + 枚举就近端）
      const synKf = interpolateKeyframes(char, kfA, kfB, t)
      const baked = bakeOnce({
        hidden: false,
        params: synKf.params,
        charParams: synKf.charParams,
        constants: synKf.constants,
      })
      for (const key of leafOrder) {
        let arr = sampleShapesByKey.get(key)
        if (!arr) {
          arr = []
          sampleShapesByKey.set(key, arr)
        }
        arr.push({ time, shapes: baked.shapes.get(key) ?? null })
      }
      done++
      onProgress?.(done, totalWork)
    }
  }
  if (done > 0) {
    onProgress?.(totalWork, totalWork)
  }

  // 组装图层：时间线（关键帧 + 插值采样）上，连续「形状个数与顶点数一致」的条目
  // → 单个形变组（路径关键帧插值）；拓扑变化 → 相邻条目的短交叉淡化。
  // 样式按轮廓/黑白/彩色填充或描边
  const layers: unknown[] = []
  for (const key of leafOrder) {
    const layerName = key
    // 叶子填充色（首帧展平时记录；支持透明色 rgba/8 位 hex）
    const [fr, fg, fb, fa] = parseColorToRgba(leafFills.get(key) ?? '#000')

    // 每层时间线（按时间排序）
    const tl: Array<{ time: number; shapes: Shape[] | null }> = []
    const extras = sampleShapesByKey.get(key) ?? []
    let ei = 0
    for (let k = 0; k < kfs.length; k++) {
      const t = kfs[k].time
      while (ei < extras.length && extras[ei].time < t) {
        tl.push(extras[ei])
        ei++
      }
      tl.push({ time: t, shapes: shapeMap.get(`${key}|${k}`) ?? null })
    }
    while (ei < extras.length) {
      tl.push(extras[ei])
      ei++
    }

    // 连续形变段：形状个数与顶点数一致
    const matches = (a: Shape[] | null, b: Shape[] | null) =>
      !!a && !!b && a.length === b.length && a.every((sa, si) => sa.v.length === b[si].v.length)
    const runs: Array<{ start: number; end: number }> = []
    let runStart = -1
    for (let i = 0; i < tl.length; i++) {
      const shapes = tl[i].shapes
      if (runStart < 0) {
        if (shapes) runStart = i
        continue
      }
      if (matches(tl[runStart].shapes, shapes)) continue
      runs.push({ start: runStart, end: i - 1 })
      runStart = shapes ? i : -1
    }
    if (runStart >= 0) runs.push({ start: runStart, end: tl.length - 1 })

    const groups: unknown[] = []
    const baseTr = {
      ty: 'tr',
      p: { a: 0, k: [0, 0] },
      a: { a: 0, k: [0, 0] },
      s: { a: 0, k: [100, 100] },
      r: { a: 0, k: 0 },
      o: { a: 0, k: 100 },
      sk: { a: 0, k: 0 },
      sa: { a: 0, k: 0 },
    }
    const styleItem = () =>
      style === 'contour'
        ? // 轮廓：纯描边（宽度与编辑界面一致：getStrokeWidth 20px@2000 → 10 逻辑单位）
          { ty: 'st', c: { a: 0, k: [0, 0, 0, 1] }, o: { a: 0, k: 100 }, w: { a: 0, k: 10 }, lc: 2, lj: 2 }
        : { ty: 'fl', c: { a: 0, k: [fr / 255, fg / 255, fb / 255, fa / 255] }, o: { a: 0, k: 100 }, r: 1 }

    const frameOf = (t: number) => Math.round((t - firstTime) * fps)

    /** 交叉淡化组透明度包络：从上一条目时间淡入、到下一条目时间淡出（首尾除外） */
    const fadeEnvelope = (i: number): Array<{ t: number; s: number[] }> => {
      const frames: Array<{ t: number; s: number[] }> = []
      if (i > 0) {
        const fPrev = frameOf(tl[i - 1].time)
        const fSelf = frameOf(tl[i].time)
        frames.push({ t: fPrev, s: [0] }, { t: Math.round((fPrev + fSelf) / 2), s: [100] })
      } else {
        frames.push({ t: frameOf(tl[i].time), s: [100] })
      }
      if (i < tl.length - 1) {
        const fSelf = frameOf(tl[i].time)
        const fNext = frameOf(tl[i + 1].time)
        frames.push({ t: Math.round((fSelf + fNext) / 2), s: [100] }, { t: fNext, s: [0] })
      } else {
        frames.push({ t: frameOf(tl[i].time), s: [100] })
      }
      return frames
    }

    for (const run of runs) {
      if (run.start === run.end) {
        // 单条目：交叉淡化组（拓扑变化处的短过渡）
        const i = run.start
        const shapes = tl[i].shapes
        if (!shapes || shapes.length === 0) continue
        const items: unknown[] = shapes.map((sh) => ({ ty: 'sh', ks: { a: 0, k: sh } }))
        items.push(styleItem())
        items.push(baseTr)
        groups.push({
          ty: 'gr',
          nm: `${layerName}#${i}`,
          o: { a: 1, k: fadeEnvelope(i) },
          it: items,
        })
        continue
      }
      // 形变组：路径关键帧线性插值（条目间顶点数一致）
      const items: unknown[] = []
      const firstShapes = tl[run.start].shapes!
      for (let si = 0; si < firstShapes.length; si++) {
        const pathKf: unknown[] = []
        for (let i = run.start; i <= run.end; i++) {
          const shapes = tl[i].shapes!
          pathKf.push({ t: frameOf(tl[i].time), s: [shapes[si]] })
        }
        items.push({ ty: 'sh', ks: { a: 1, k: pathKf } })
      }
      items.push(styleItem())
      items.push(baseTr)
      // 组透明度包络：从上一关键帧中点淡入、到下一关键帧中点淡出（仅边界交叉淡化）
      const frames: Array<{ t: number; s: number[] }> = []
      if (run.start > 0) {
        const fPrev = frameOf(tl[run.start - 1].time)
        const fFirst = frameOf(tl[run.start].time)
        frames.push({ t: fPrev, s: [0] }, { t: Math.round((fPrev + fFirst) / 2), s: [100] })
      } else {
        frames.push({ t: frameOf(tl[run.start].time), s: [100] })
      }
      if (run.end < tl.length - 1) {
        const fLast = frameOf(tl[run.end].time)
        const fNext = frameOf(tl[run.end + 1].time)
        frames.push({ t: Math.round((fLast + fNext) / 2), s: [100] }, { t: fNext, s: [0] })
      } else {
        frames.push({ t: frameOf(tl[run.end].time), s: [100] })
      }
      groups.push({
        ty: 'gr',
        nm: `${layerName}#${run.start}-${run.end}`,
        o: { a: 1, k: frames },
        it: items,
      })
    }

    if (groups.length > 0) {
      layers.push({
        ty: 4,
        nm: layerName,
        ip: 0,
        op: opFrames,
        st: 0,
        ind: layers.length + 1,
        ks: {
          o: { a: 0, k: 100 },
          r: { a: 0, k: 0 },
          p: { a: 0, k: [0, 0, 0] },
          a: { a: 0, k: [0, 0, 0] },
          s: { a: 0, k: [100, 100, 100] },
        },
        shapes: groups,
      })
    }
  }

  const json = {
    v: '5.7.4',
    fr: fps,
    ip: 0,
    op: opFrames,
    w: canvasW,
    h: canvasH,
    nm: clip.name,
    ddd: 0,
    assets: [],
    // 组件数组顺序即 z 序（下标小者在底层）；参考播放器按数组顺序绘制（后绘者在上），
    // 因此保持原始顺序即可——背景组件在数组前部 = 最底层（此前 reverse 导致背景盖住前景）
    layers,
  }
  return JSON.stringify(json)
}
