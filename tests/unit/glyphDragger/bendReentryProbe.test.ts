/**
 * 探针: 斜钩绑定数据中的 bindRibbon 与重进时重建的带子对比, 定位段结构/几何差异。
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { isEncryptedFile, getPrivateKey, decryptFile } from '@/core/encryption'
import { parseFpBuffer } from '@/features/editor/services/projectArchive/fpProjectFormat'
import { CustomGlyph } from '@/core/instance/CustomGlyph'
import { strokeFnMap } from '@/templates/strokeFnMap'
import { buildRibbonOutline } from '@/features/skeletonFitting'
import { setActivePinia, createPinia } from 'pinia'

const FP_PATH = '/Users/xuepei/Documents/data/字玩默认模板/工程数据/字玩手绘笔画模板 (6).fp'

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

describe('斜钩 bindRibbon vs 重进 ribbon 探针', () => {
  it('对比绑定存储带子与重进重建带子', async () => {
    const g = await loadGlyph('斜钩', '手绘模板2')
    const od = g.skeleton.skeletonBindData._outlineOffsetData
    const bindRibbon = od.bindRibbon
    console.log('[probe] bindRibbon segments=', bindRibbon.length, 'bindHalf=', od.bindHalf, 'cornerMode=', od.cornerMode)
    console.log('[probe] arcSigns=', JSON.stringify(od.arcSigns))

    const inst = new CustomGlyph(g)
    ;(strokeFnMap as any)[g.skeleton.type].instanceBasicGlyph(g, inst)
    const reflines = (inst as any).getRefLines?.() ?? []
    const joints = (inst as any).getJoints?.() ?? []
    const weight = (inst as any).getParam?.('字重')
    console.log('[probe] reflines=', JSON.stringify(reflines.map((r: any) => ({ s: r.start, e: r.end, t: r.type }))))
    console.log('[probe] joints=', joints.map((j: any) => ({
      n: j.name,
      x: typeof j.x === 'function' ? j.x() : j.x,
      y: typeof j.y === 'function' ? j.y() : j.y,
    })).map((j: any) => `${j.n}(${j.x.toFixed(1)},${j.y.toFixed(1)})`).join(' '))
    console.log('[probe] weight=', weight)

    const fresh = buildRibbonOutline(reflines, joints, weight || 50, od.arcSigns, od.cornerMode ?? 'round')
    console.log('[probe] fresh segments=', fresh.segments.length)

    // 逐段对比: 绑定存储段 vs 新段 (按 segIdx 对齐)
    let maxSegDiff = 0
    for (let i = 0; i < Math.min(bindRibbon.length, fresh.segments.length); i++) {
      const b = bindRibbon[i]
      const f = fresh.segments[i]
      let d = 0
      for (let s = 0; s < Math.min(b.pts.length, f.pts.length); s++) {
        d = Math.max(d, Math.hypot(b.pts[s].x - f.pts[s].x, b.pts[s].y - f.pts[s].y))
      }
      maxSegDiff = Math.max(maxSegDiff, d)
      if (d > 0.5) {
        console.log(`[probe] seg ${i}: kind b=${b.kind} f=${f.kind} pts=${b.pts.length}/${f.pts.length} maxPtDiff=${d.toFixed(2)}`)
      }
    }
    console.log('[probe] maxSegDiff overall=', maxSegDiff.toFixed(3))

    // 直接重投影, 定位差异最大的条目
    const { applyOutlineOffsetDeformation, migrateOutlineOffsetBindData } = await import('@/features/skeletonFitting')
    const bindData = g.skeleton.skeletonBindData._sampleBindData
    console.log('[probe] samplePoints isArray=', Array.isArray(bindData.samplePoints), 'len=', bindData.samplePoints?.length)
    migrateOutlineOffsetBindData(od, bindData.samplePoints)
    const outBuffer = new Float64Array(bindData.samplePoints.length)
    applyOutlineOffsetDeformation(od, fresh.segments, outBuffer, 1)
    let worst = { d: 0, i: -1 }
    for (let i = 0; i < bindData.samplePoints.length / 2; i++) {
      const d = Math.hypot(outBuffer[i * 2] - bindData.samplePoints[i * 2], outBuffer[i * 2 + 1] - bindData.samplePoints[i * 2 + 1])
      if (d > worst.d) worst = { d, i }
    }
    console.log('[probe] worst re-projection sample i=', worst.i, 'd=', worst.d.toFixed(2))
    const e = od.entries[worst.i]
    console.log('[probe] entry=', JSON.stringify({ compIdx: e.compIdx, bezierIdx: e.bezierIdx, s: e.s, u: e.u?.toFixed(2), v: e.v?.toFixed(2), vSmooth: e.vSmooth?.toFixed(2), bindSegLen: e.bindSegLen?.toFixed(2) }))
    const sp = bindData.samplePoints
    console.log('[probe] sample=', sp[worst.i * 2]?.toFixed(2), sp[worst.i * 2 + 1]?.toFixed(2), 'out=', outBuffer[worst.i * 2]?.toFixed(2), outBuffer[worst.i * 2 + 1]?.toFixed(2))

    // 段 229 的缩放链: 所有绑定到该段的条目的 bindSegLen + 新段弦长 + segRatio
    const bz = e.bezierIdx
    const segEntries = od.entries.filter((x: any) => x.bezierIdx === bz)
    console.log('[probe] entries on segment', bz, 'count=', segEntries.length,
      'bindSegLens=', [...new Set(segEntries.map((x: any) => x.bindSegLen?.toFixed(2)))].join(','))
    const fseg = fresh.segments[bz]
    const dragSegLen = Math.max(
      Math.hypot(fseg.pts[fseg.pts.length - 1].x - fseg.pts[0].x, fseg.pts[fseg.pts.length - 1].y - fseg.pts[0].y),
      0.5,
    )
    console.log('[probe] fresh seg', bz, 'kind=', fseg.kind, 'chord=', dragSegLen.toFixed(3),
      'bindSegLen(first)=', segEntries[0]?.bindSegLen?.toFixed(3))
    const bindLen = segEntries[0]?.bindSegLen || dragSegLen
    console.log('[probe] raw ratio=', (dragSegLen / Math.max(bindLen, 0.5)).toFixed(3))

    // 最差 10 个条目的重投影误差与 u/v 分布
    const diffs: Array<{ i: number; d: number }> = []
    for (let i = 0; i < bindData.samplePoints.length / 2; i++) {
      const d = Math.hypot(outBuffer[i * 2] - bindData.samplePoints[i * 2], outBuffer[i * 2 + 1] - bindData.samplePoints[i * 2 + 1])
      diffs.push({ i, d })
    }
    diffs.sort((a, b) => b.d - a.d)
    console.log('[probe] top10 worst:')
    for (const { i, d } of diffs.slice(0, 10)) {
      const x = od.entries[i]
      console.log(`  i=${i} d=${d.toFixed(1)} seg=${x.bezierIdx} s=${x.s} u=${x.u?.toFixed(1)} v=${x.v?.toFixed(1)} vSmooth=${x.vSmooth?.toFixed(1)} bindSegLen=${x.bindSegLen?.toFixed(2)}`)
    }
    // 误差分布: 超过 1 的条目数
    console.log('[probe] entries with d>1:', diffs.filter((x) => x.d > 1).length, '/', diffs.length)

    // 复刻主循环, 查看平滑前的原始误差与 smoothed ratios
    const OUTLINE_SUBDIV = 6
    const segBindLen = new Float64Array(fresh.segments.length)
    for (const ee of od.entries) {
      if (ee.compIdx < 0) continue
      if (!segBindLen[ee.bezierIdx] && ee.bindSegLen > 0) segBindLen[ee.bezierIdx] = ee.bindSegLen
    }
    const segRatios = fresh.segments.map((sgm: any, si: number) => {
      const dragSegLen = Math.max(Math.hypot(
        sgm.pts[sgm.pts.length - 1].x - sgm.pts[0].x,
        sgm.pts[sgm.pts.length - 1].y - sgm.pts[0].y,
      ), 0.5)
      const bl = segBindLen[si] || dragSegLen
      return Math.min(Math.max(dragSegLen / Math.max(bl, 0.5), 0.05), 20)
    })
    const count = od.entries.length
    const ratios = new Float64Array(count)
    for (let i = 0; i < count; i++) {
      const ee = od.entries[i]
      ratios[i] = ee.compIdx < 0 ? 1 : (segRatios[ee.bezierIdx] ?? 1)
    }
    for (let pass = 0; pass < 2; pass++) {
      const src = Float64Array.from(ratios)
      for (let i = 0; i < count; i++) {
        const prev = i > 0 ? i - 1 : count - 1
        const next = i < count - 1 ? i + 1 : 0
        ratios[i] = 0.5 * src[i] + 0.25 * src[prev] + 0.25 * src[next]
      }
    }
    // 找 segRatios 里最大的段
    let maxRatio = { r: 0, si: -1 }
    for (let si = 0; si < segRatios.length; si++) {
      if (segRatios[si] > maxRatio.r) maxRatio = { r: segRatios[si], si }
    }
    console.log('[probe] max segRatio=', maxRatio.r.toFixed(3), 'at seg', maxRatio.si,
      'segBindLen=', segBindLen[maxRatio.si]?.toFixed(2))
    {
      const bs = bindRibbon[229]
      const fs = fresh.segments[229]
      console.log('[probe] seg229 bind kind=', bs.kind, 'pts=', JSON.stringify(bs.pts.map((p: any) => [p.x.toFixed(1), p.y.toFixed(1)])))
      console.log('[probe] seg229 fresh kind=', fs.kind, 'pts=', JSON.stringify(fs.pts.map((p: any) => [p.x.toFixed(1), p.y.toFixed(1)])))
      console.log('[probe] seg228/230 bind kinds=', bindRibbon[228]?.kind, bindRibbon[230]?.kind, 'fresh kinds=', fresh.segments[228]?.kind, fresh.segments[230]?.kind)
    }
    for (const i of [409, 410, 411, 412, 413, 414, 415]) {
      const ee = od.entries[i]
      const sgm = fresh.segments[ee.bezierIdx]
      // 用存储的 bindRibbon 重建对比
      const bsgm = bindRibbon[ee.bezierIdx]
      const bq = bsgm.pts[Math.min(ee.s, OUTLINE_SUBDIV)]
      const bprev = bsgm.pts[Math.max(0, Math.min(ee.s, OUTLINE_SUBDIV) - 1)]
      const bnext = bsgm.pts[Math.min(bsgm.pts.length - 1, Math.min(ee.s, OUTLINE_SUBDIV) + 1)]
      let btx = bnext.x - bprev.x, bty = bnext.y - bprev.y
      const btl = Math.hypot(btx, bty) || 1
      btx /= btl; bty /= btl
      const bnx = -bty, bny = btx
      const brx = bq.x + btx * ee.u + bnx * ee.v
      const bry = bq.y + bty * ee.u + bny * ee.v
      const bindRawD = Math.hypot(brx - sp[i * 2], bry - sp[i * 2 + 1])
      const s = Math.min(ee.s, OUTLINE_SUBDIV)
      const q = sgm.pts[s]
      const prev = sgm.pts[Math.max(0, s - 1)]
      const next = sgm.pts[Math.min(sgm.pts.length - 1, s + 1)]
      let tx = next.x - prev.x, ty = next.y - prev.y
      const tl = Math.hypot(tx, ty) || 1
      tx /= tl; ty /= tl
      const nx = -ty, ny = tx
      const ut = ee.u * (ee.bindSegLen && ee.bindSegLen > 0 ? ratios[i] : 1)
      let ve = ee.v
      if (ee.vSmooth !== undefined) {
        const detailScale = Math.min(Math.max(ratios[i], 0.2), 1.2)
        ve = ee.vSmooth + (ee.v - ee.vSmooth) * detailScale
      }
      const rx = q.x + tx * ut + nx * ve
      const ry = q.y + ty * ut + ny * ve
      const rawD = Math.hypot(rx - sp[i * 2], ry - sp[i * 2 + 1])
      console.log(`  raw i=${i} ratio=${ratios[i].toFixed(3)} rawD=${rawD.toFixed(2)} bindRibbonD=${bindRawD.toFixed(2)} ve=${ve.toFixed(2)} (v=${ee.v?.toFixed(1)} vS=${ee.vSmooth?.toFixed(1)})`)
    }
    expect(fresh.segments.length).toBeGreaterThan(0)
  }, 30000)
})
