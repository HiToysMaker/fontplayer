/**
 * 弯钩改字重缩小时 bend 处变折角问题探针:
 * 绑定(修复后管线) → 字重 100 → 对比弯部轮廓的局部曲率半径 (改前 vs 改后)。
 */
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { isEncryptedFile, getPrivateKey, decryptFile } from '@/core/encryption'
import { parseFpBuffer } from '@/features/editor/services/projectArchive/fpProjectFormat'
import { CustomGlyph } from '@/core/instance/CustomGlyph'
import { strokeFnMap, updateSkeletonTransformation } from '@/templates/strokeFnMap'
import { skeletonToBones } from '@/features/glyphSkeletonBind'
import { measurePenComponentsWeight, syncWeightParamToMeasured } from '@/features/glyphWeight'
import { instanceManager } from '@/core/instance/InstanceManager'
import { setActivePinia, createPinia } from 'pinia'

const FP_PATH = '/Users/xuepei/Documents/data/字玩默认模板/工程数据/字玩手绘笔画模板_v1.fp'

async function loadGlyph(name: string, style: string): Promise<any> {
  setActivePinia(createPinia())
  const keydata = readFileSync(join(process.cwd(), 'public/.keydata'), 'utf-8')
  const of = globalThis.fetch
  globalThis.fetch = ((url: any) =>
    String(url) === '/.keydata' ? Promise.resolve(new Response(keydata, { status: 200 })) : of(url)) as typeof fetch
  const buf = readFileSync(FP_PATH)
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer
  const plain = isEncryptedFile(ab) ? await decryptFile(ab, await getPrivateKey()) : ab
  const decoded = parseFpBuffer(plain)
  const u8 = new Uint8Array(decoded.buffer)
  const json = gunzipSync(u8.subarray(decoded.glyphBundleByteOffset)).toString('utf-8')
  const strokes = JSON.parse(json).stroke_glyphs as any[]
  const g = strokes.find((x: any) => x.name === name && x.style === style)
  if (!g) throw new Error(`glyph ${name}/${style} not found`)
  return g
}

/** 折线在给定索引窗口内的局部曲率半径: r = chord² / (8 × sagitta) */
function localRadius(pts: Array<{ x: number; y: number }>, i: number, win: number): number | null {
  const n = pts.length
  const a = pts[(i - win + n) % n]
  const b = pts[(i + win) % n]
  const m = pts[i]
  const chord = Math.hypot(b.x - a.x, b.y - a.y)
  if (chord < 0.01) return null
  // sagitta: m 到弦 ab 的距离
  const cross = Math.abs((b.x - a.x) * (a.y - m.y) - (a.x - m.x) * (b.y - a.y))
  const sag = cross / chord
  if (sag < 0.01) return null
  return (chord * chord) / (8 * sag)
}

describe('弯钩 bend 圆润度探针', () => {
  it.skipIf(!existsSync(FP_PATH))('对比改字重前后的弯部最小曲率半径', async () => {
    const g = await loadGlyph('弯钩', '手绘模板2')
    const strokeFn = (strokeFnMap as any)[g.name]
    if (!g.skeleton) g.skeleton = { type: g.name, ox: 0, oy: 0, dynamicWeight: true, onSkeletonBind: true }
    if (!Array.isArray(g.parameters)) g.parameters = []
    const { kai_strokes } = await import('@/templates/strokes_1')
    const { genUUID } = await import('@/utils/uuid')
    const { ParameterType } = await import('@/core/types')
    const strokeDef = kai_strokes.find((s: any) => s.name === g.name)
    if (strokeDef && !(g.parameters as any[]).some((p) => p?.name === '字重')) {
      for (const param of strokeDef.params) {
        ;(g.parameters as any[]).push({ uuid: genUUID(), name: param.name, type: ParameterType.Number, value: param.default, min: param.min || 0, max: param.max || 1000 })
      }
      ;(g.parameters as any[]).push({ uuid: genUUID(), name: '参考位置', type: ParameterType.Enum, value: 0, options: [{ value: 0, label: '默认' }, { value: 1, label: '右侧（上侧）' }, { value: 2, label: '左侧（下侧）' }] })
      ;(g.parameters as any[]).push({ uuid: genUUID(), name: '弯曲程度', type: ParameterType.Number, value: 1, min: 0, max: 2 })
    }

    const inst = instanceManager.acquireTemporaryInstance(g.uuid, () => new CustomGlyph(g), 'glyph') as any
    try {
      strokeFn.instanceBasicGlyph(g, inst)
      const penComponents = (g.components || []).filter((c: any) => c.type === 'pen')
      const measured = measurePenComponentsWeight(penComponents, skeletonToBones(inst.getSkeleton()))
      const wParam = (g.parameters as any[]).find((p: any) => p?.name === '字重')
      if (measured > 0) {
        if (wParam) syncWeightParamToMeasured(wParam, measured)
        g.skeleton.originWeight = measured
        strokeFn.instanceBasicGlyph(g, inst)
      }
      strokeFn.bindSkeletonGlyph(g)
      const postMeasured = measurePenComponentsWeight(penComponents, g.skeleton.skeletonBindData?.bones || [])
      if (postMeasured > 0) {
        g.skeleton.originWeight = postMeasured
        const p = (g.parameters as any[]).find((x: any) => x?.name === '字重')
        if (p) syncWeightParamToMeasured(p, postMeasured)
      }
      g.skeleton.onSkeletonBind = false
      console.log('[corner] originWeight=', g.skeleton.originWeight)

      // 弯部中心: 骨骼中方向变化最大处
      const bones = g.skeleton.skeletonBindData?.bones || []
      let bendIdx = 0
      let maxTurn = 0
      for (let i = 0; i < bones.length - 1; i++) {
        const d1 = { x: bones[i].end.x - bones[i].start.x, y: bones[i].end.y - bones[i].start.y }
        const d2 = { x: bones[i + 1].end.x - bones[i + 1].start.x, y: bones[i + 1].end.y - bones[i + 1].start.y }
        const l1 = Math.hypot(d1.x, d1.y) || 1
        const l2 = Math.hypot(d2.x, d2.y) || 1
        const cosA = (d1.x * d2.x + d1.y * d2.y) / (l1 * l2)
        const turn = Math.acos(Math.max(-1, Math.min(1, cosA)))
        if (turn > maxTurn) { maxTurn = turn; bendIdx = i }
      }
      const bendCenter = { x: bones[bendIdx].end.x, y: bones[bendIdx].end.y }
      // 真正的弯 apex = wan_bend 关节 (曲线上, 无骨转角); bendCenter 用于 wan→gou 关节角
      const jm = new Map((inst as any).getJoints().map((j: any) => [j.name, { x: typeof j.x === 'function' ? j.x() : j.x, y: typeof j.y === 'function' ? j.y() : j.y }]))
      const apex = jm.get('wan_bend') ?? bendCenter
      console.log('[corner] apex=', apex.x.toFixed(0), apex.y.toFixed(0))
      console.log('[corner] bend at bone', bendIdx, 'center=', bendCenter.x.toFixed(1), bendCenter.y.toFixed(1), 'turn=', ((maxTurn * 180) / Math.PI).toFixed(1))

      // 改前轮廓: 采样折线 + 弯部最小曲率半径
      const pen = penComponents[0]
      const outlineOf = (): Array<{ x: number; y: number }> => {
        const pts: Array<{ x: number; y: number }> = []
        const raw = (pen.value.points || []).map((p: any) => ({ x: p.x, y: p.y }))
        for (let i = 0; i + 3 < raw.length; i += 3) {
          const p0 = raw[i], p1 = raw[i + 1], p2 = raw[i + 2], p3 = raw[i + 3]
          for (let s = 0; s < 8; s++) {
            const t = s / 8
            const mt = 1 - t
            pts.push({
              x: mt * mt * mt * p0.x + 3 * mt * mt * t * p1.x + 3 * mt * t * t * p2.x + t * t * t * p3.x,
              y: mt * mt * mt * p0.y + 3 * mt * mt * t * p1.y + 3 * mt * t * t * p2.y + t * t * t * p3.y,
            })
          }
        }
        return pts
      }
      const minRadiusApex = (pts: Array<{ x: number; y: number }>, win: number): number => {
        let best = Infinity
        for (let i = 0; i < pts.length; i++) {
          const d = Math.hypot(pts[i].x - apex.x, pts[i].y - apex.y)
          if (d > 300) continue // 只看弯 apex 附近
          const r = localRadius(pts, i, win)
          if (r !== null && r < best) best = r
        }
        return best === Infinity ? -1 : best
      }
      const minRadiusNear = (pts: Array<{ x: number; y: number }>, win: number): number => {
        let best = Infinity
        let bestIdx = -1
        for (let i = 0; i < pts.length; i++) {
          const d = Math.hypot(pts[i].x - bendCenter.x, pts[i].y - bendCenter.y)
          if (d > 260) continue // 只看弯部附近
          const r = localRadius(pts, i, win)
          if (r !== null && r < best) { best = r; bestIdx = i }
        }
        return best === Infinity ? -1 : best
      }
      const before = outlineOf()
      console.log('[corner] BEFORE min radius (win4)=', minRadiusNear(before, 4).toFixed(1), '(win8)=', minRadiusNear(before, 8).toFixed(1),
        'APEX (win4)=', minRadiusApex(before, 4).toFixed(1), '(win8)=', minRadiusApex(before, 8).toFixed(1))
      // 弯部外侧点 (按到弯心的距离排序取近 6 个)
      {
        const near = before
          .map((pt, i) => ({ pt, i, d: Math.hypot(pt.x - bendCenter.x, pt.y - bendCenter.y) }))
          .filter((x) => x.d < 200)
          .sort((a, b) => a.d - b.d)
          .slice(0, 6)
        console.log('[corner] BEFORE near pts=', JSON.stringify(near.map((x) => [x.pt.x.toFixed(0), x.pt.y.toFixed(0)])))
      }

      // 改字重: 缩小到 70% (用户场景)
      const wp = (g.parameters as any[]).find((x: any) => x?.name === '字重')
      const targetW = 36
      if (wp) wp.value = targetW
      strokeFn.instanceBasicGlyph(g, inst)
      console.log('[corner] targetW=', targetW)
      {
        // bend 曲率半径 + weight36 带子外沿折叠检查
        const jm = new Map((inst as any).getJoints().map((j: any) => [j.name, { x: typeof j.x === 'function' ? j.x() : j.x, y: typeof j.y === 'function' ? j.y() : j.y }]))
        const A = jm.get('wan_start')!, B = jm.get('wan_bend')!, C = jm.get('wan_end')!
        console.log('[corner] wan joints=', JSON.stringify({ A: [A.x.toFixed(1), A.y.toFixed(1)], B: [B.x.toFixed(1), B.y.toFixed(1)], C: [C.x.toFixed(1), C.y.toFixed(1)] }))
        // 二次贝塞尔中点曲率半径: 取 t=0.45..0.55 三点的圆拟合半径
        const qp = (t: number) => {
          const mt = 1 - t
          return { x: mt * mt * A.x + 2 * mt * t * B.x + t * t * C.x, y: mt * mt * A.y + 2 * mt * t * B.y + t * t * C.y }
        }
        const p1 = qp(0.45), p2 = qp(0.5), p3 = qp(0.55)
        const a = Math.hypot(p1.x - p2.x, p1.y - p2.y)
        const b = Math.hypot(p2.x - p3.x, p2.y - p3.y)
        const c = Math.hypot(p1.x - p3.x, p1.y - p3.y)
        const area = Math.abs((p2.x - p1.x) * (p3.y - p1.y) - (p2.y - p1.y) * (p3.x - p1.x))
        const R = area > 0 ? (a * b * c) / (4 * area) : Infinity
        console.log('[corner] bend radius R=', R.toFixed(1), '(half36=', 18, ')')
      }

      // 原始重投影 (未经过 D 平滑与拟合)
      {
        const od = g.skeleton.skeletonBindData._outlineOffsetData
        const bindData = g.skeleton.skeletonBindData._sampleBindData
        const reflines = (inst as any).getRefLines?.() ?? []
        const joints = (inst as any).getJoints?.() ?? []
        console.log('[corner] reflines=', JSON.stringify(reflines.map((r: any) => ({ s: r.start, e: r.end, t: r.type }))))
        console.log('[corner] joints=', joints.map((j: any) => j.name).join(' '))
        const { buildRibbonOutline, applyOutlineOffsetDeformation, migrateOutlineOffsetBindData } = await import('@/features/skeletonFitting')
        {
          const rb36 = buildRibbonOutline(reflines, joints, 36, od.arcSigns, od.cornerMode ?? 'round')
          const sgm = rb36.segments
          let folds = 0
          for (let k = 1; k < sgm.length; k++) {
            const a0 = sgm[k - 1], b0 = sgm[k]
            const da = { x: a0.pts[a0.pts.length - 1].x - a0.pts[0].x, y: a0.pts[a0.pts.length - 1].y - a0.pts[0].y }
            const db = { x: b0.pts[b0.pts.length - 1].x - b0.pts[0].x, y: b0.pts[b0.pts.length - 1].y - b0.pts[0].y }
            const la = Math.hypot(da.x, da.y), lb = Math.hypot(db.x, db.y)
            if (la > 0.5 && lb > 0.5) {
              const dot = (da.x * db.x + da.y * db.y) / (la * lb)
              if (dot < -0.5) { folds++; if (folds <= 5) console.log('[corner] FOLD at seg', k - 1, 'dot=', dot.toFixed(2)) }
            }
          }
          console.log('[corner] ribbon36 folds=', folds, 'segments=', sgm.length)
        }
        migrateOutlineOffsetBindData(od, bindData.samplePoints)
        const ribbon = buildRibbonOutline(reflines, joints, targetW, od.arcSigns, od.cornerMode ?? 'round')
        const outB = new Float64Array(bindData.samplePoints.length)
        const bindHalf = od.bindHalf
        const wRatio = bindHalf && bindHalf > 0 ? Math.min(Math.max(targetW / (bindHalf * 2), 0.2), 5) : 1
        const ranges = bindData.componentSampleRanges
        applyOutlineOffsetDeformation(od, ribbon.segments, outB, wRatio, 1)
        // 恒等对照: ratio=1 重投影
        const outId = new Float64Array(bindData.samplePoints.length)
        applyOutlineOffsetDeformation(od, ribbon.segments, outId, 1, 1)
        {
          const r0 = ranges?.[0]
          const idPts: Array<{ x: number; y: number }> = []
          if (r0) for (let i = r0.start; i < r0.end; i++) idPts.push({ x: outId[i * 2], y: outId[i * 2 + 1] })
          console.log('[corner] IDENTITY re-projection min radius (win4)=', minRadiusNear(idPts, 4).toFixed(1), '(win8)=', minRadiusNear(idPts, 8).toFixed(1))
        }
        // 从 outBuffer 拼采样折线 (第一支笔的范围)
        const r0 = ranges?.[0]
        const rawPts: Array<{ x: number; y: number }> = []
        if (r0) {
          for (let i = r0.start; i < r0.end; i++) rawPts.push({ x: outB[i * 2], y: outB[i * 2 + 1] })
        }
        console.log('[corner] RAW re-projection min radius (win4)=', minRadiusNear(rawPts, 4).toFixed(1), '(win8)=', minRadiusNear(rawPts, 8).toFixed(1),
          'APEX (win4)=', minRadiusApex(rawPts, 4).toFixed(1), '(win8)=', minRadiusApex(rawPts, 8).toFixed(1))
        {
          const near = rawPts
            .map((pt, i) => ({ pt, i, d: Math.hypot(pt.x - bendCenter.x, pt.y - bendCenter.y) }))
            .filter((x) => x.d < 200)
            .sort((a, b) => a.d - b.d)
            .slice(0, 6)
          console.log('[corner] RAW near pts=', JSON.stringify(near.map((x) => [x.pt.x.toFixed(0), x.pt.y.toFixed(0)])))
        }
      }

      updateSkeletonTransformation(inst)

      const after = outlineOf()
      console.log('[corner] AFTER  min radius (win4)=', minRadiusNear(after, 4).toFixed(1), '(win8)=', minRadiusNear(after, 8).toFixed(1))
      expect(true).toBe(true)
    } finally {
      instanceManager.releaseTemporaryInstance(g.uuid)
    }
  }, 60000)
})
