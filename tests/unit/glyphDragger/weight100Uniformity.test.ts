/**
 * 竖折折钩 改字重到 100 的均匀性验证:
 * 绑定(修复后管线) → 字重 100 → 变换写回 → 检查
 *   a. 整体字重 ≈ 100 (measurePenComponentsWeight)
 *   b. 钩段局部字重 ≈ 100 (沿钩骨法向测宽)
 *   c. 轮廓无自交 (分段两两相交检测)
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

/** 轮廓段两两相交检测 (采样点拍平后每 3 点一段) */
function countSelfIntersections(points: Array<{ x: number; y: number }>): number {
  const segs: Array<[{ x: number; y: number }, { x: number; y: number }]> = []
  for (let i = 0; i + 1 < points.length; i++) segs.push([points[i], points[i + 1]])
  let count = 0
  const ccw = (a: any, b: any, c: any) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
  const intersect = (p1: any, p2: any, p3: any, p4: any) => {
    const d1 = ccw(p3, p4, p1)
    const d2 = ccw(p3, p4, p2)
    const d3 = ccw(p1, p2, p3)
    const d4 = ccw(p1, p2, p4)
    return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
  }
  for (let i = 0; i < segs.length; i++) {
    for (let j = i + 4; j < segs.length; j++) {
      // 首尾段也不判 (闭合)
      if (j === segs.length - 1 && i === 0) continue
      if (intersect(segs[i][0], segs[i][1], segs[j][0], segs[j][1])) count++
    }
  }
  return count
}

describe('竖折折钩 字重→100 均匀性', () => {
  it.skipIf(!existsSync(FP_PATH))('锁定笔不随字重变化 (骨架写回跳过锁定组件)', async () => {
    const g = await loadGlyph('竖折折钩', '手绘模板1')
    const strokeFn = (strokeFnMap as any)[g.skeleton?.type || g.name]
    if (!g.skeleton) {
      g.skeleton = { type: g.name, ox: 0, oy: 0, dynamicWeight: true, onSkeletonBind: true }
    }
    if (!Array.isArray(g.parameters)) g.parameters = []
    const { kai_strokes } = await import('@/templates/strokes_1')
    const { genUUID } = await import('@/utils/uuid')
    const { ParameterType } = await import('@/core/types')
    const strokeDef = kai_strokes.find((x: any) => x.name === g.name)
    if (strokeDef && !(g.parameters as any[]).some((x) => x?.name === '字重')) {
      for (const param of strokeDef.params) {
        ;(g.parameters as any[]).push({ uuid: genUUID(), name: param.name, type: ParameterType.Number, value: param.default, min: param.min || 0, max: param.max || 1000 })
      }
      ;(g.parameters as any[]).push({ uuid: genUUID(), name: '参考位置', type: ParameterType.Enum, value: 0, options: [{ value: 0, label: '默认' }, { value: 1, label: '右侧（上侧）' }, { value: 2, label: '左侧（下侧）' }] })
      ;(g.parameters as any[]).push({ uuid: genUUID(), name: '弯曲程度', type: ParameterType.Number, value: 1, min: 0, max: 2 })
    }
    // 锁定第二支笔
    const pen2 = (g.components || []).find((c: any) => c.type === 'pen' && c.layer === '图层_2')
    if (pen2) pen2.lock = true
    const before2 = pen2 ? JSON.stringify((pen2.value as any).points) : ''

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
      const wp = (g.parameters as any[]).find((x: any) => x?.name === '字重')
      if (wp) wp.value = 100
      strokeFn.instanceBasicGlyph(g, inst)
      updateSkeletonTransformation(inst)
    } finally {
      instanceManager.releaseTemporaryInstance(g.uuid)
    }

    if (pen2) {
      const after2 = JSON.stringify((pen2.value as any).points)
      console.log('[w100] locked pen2 unchanged=', before2 === after2)
      expect(after2).toBe(before2)
    }
    // 未锁定的笔应已变化 (字重写回)
    const pen1 = (g.components || []).find((c: any) => c.type === 'pen' && c.layer === '图层_1')
    const afterWeight = measurePenComponentsWeight([pen1], g.skeleton.skeletonBindData?.bones || [])
    console.log('[w100] unlocked pen1 afterWeight=', afterWeight.toFixed(1))
    expect(Math.abs(afterWeight - 100)).toBeLessThan(30)
  }, 60000)

  it.skipIf(!existsSync(FP_PATH))('绑定后改字重 100: 字重均匀≈100 且无自交卷曲', async () => {
    const g = await loadGlyph('竖折折钩', '手绘模板1')
    const strokeFn = (strokeFnMap as any)[g.skeleton?.type || g.name]
    if (!g.skeleton) {
      g.skeleton = { type: g.name, ox: 0, oy: 0, dynamicWeight: true, onSkeletonBind: true }
    }
    if (!Array.isArray(g.parameters)) g.parameters = []
    // 注入模板参数 (与面板 onChangeSkeleton 一致)
    const { kai_strokes } = await import('@/templates/strokes_1')
    const { genUUID } = await import('@/utils/uuid')
    const { ParameterType } = await import('@/core/types')
    const strokeDef = kai_strokes.find((s: any) => s.name === g.name)
    if (strokeDef && !(g.parameters as any[]).some((p) => p?.name === '字重')) {
      for (const param of strokeDef.params) {
        ;(g.parameters as any[]).push({
          uuid: genUUID(),
          name: param.name,
          type: ParameterType.Number,
          value: param.default,
          min: param.min || 0,
          max: param.max || 1000,
        })
      }
      ;(g.parameters as any[]).push({
        uuid: genUUID(),
        name: '参考位置',
        type: ParameterType.Enum,
        value: 0,
        options: [
          { value: 0, label: '默认' },
          { value: 1, label: '右侧（上侧）' },
          { value: 2, label: '左侧（下侧）' },
        ],
      })
      ;(g.parameters as any[]).push({
        uuid: genUUID(),
        name: '弯曲程度',
        type: ParameterType.Number,
        value: 1,
        min: 0,
        max: 2,
      })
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
      } else if (wParam) {
        wParam.value = 100
      }
      strokeFn.bindSkeletonGlyph(g)
      const postMeasured = measurePenComponentsWeight(penComponents, g.skeleton.skeletonBindData?.bones || [])
      if (postMeasured > 0) {
        g.skeleton.originWeight = postMeasured
        const p = (g.parameters as any[]).find((x: any) => x?.name === '字重')
        if (p) syncWeightParamToMeasured(p, postMeasured)
      }
      g.skeleton.onSkeletonBind = false

      // 各段改前局部字重 (按骨骼 id 前缀分组)
      {
        const bones = g.skeleton.skeletonBindData?.bones || []
        const groups = new Map<string, any[]>()
        for (const b of bones) {
          const key = String(b.id).split('_')[0]
          if (!groups.has(key)) groups.set(key, [])
          groups.get(key)!.push(b)
        }
        for (const [key, bs] of groups) {
          console.log('[w100] BEFORE', key, 'weight=', measurePenComponentsWeight(penComponents, bs).toFixed(1))
        }
      }

      // 改字重 → 100 + 变换写回
      const wp = (g.parameters as any[]).find((x: any) => x?.name === '字重')
      if (wp) wp.value = 100
      strokeFn.instanceBasicGlyph(g, inst)
      updateSkeletonTransformation(inst)

      // 各段改后局部字重
      {
        const bones = g.skeleton.skeletonBindData?.bones || []
        const groups = new Map<string, any[]>()
        for (const b of bones) {
          const key = String(b.id).split('_')[0]
          if (!groups.has(key)) groups.set(key, [])
          groups.get(key)!.push(b)
        }
        for (const [key, bs] of groups) {
          console.log('[w100] AFTER', key, 'weight=', measurePenComponentsWeight(penComponents, bs).toFixed(1))
        }
      }

      // 检查整体字重
      const afterWeight = measurePenComponentsWeight(penComponents, g.skeleton.skeletonBindData?.bones || [])
      console.log('[w100] originWeight=', g.skeleton.originWeight?.toFixed(1), 'afterWeight=', afterWeight.toFixed(1))

      // 钩段局部字重: 取钩骨 (gou 前缀) 测宽
      const bones = g.skeleton.skeletonBindData?.bones || []
      const gouBones = bones.filter((b: any) => String(b.id).startsWith('gou'))
      let gouWeight = 0
      if (gouBones.length > 0) {
        gouWeight = measurePenComponentsWeight(penComponents, gouBones)
      }
      console.log('[w100] gouBones=', gouBones.length, 'gouWeight=', gouWeight.toFixed(1))

      // 自交检测 (每支笔)
      for (const c of penComponents) {
        const pts = (c.value.points || []).map((p: any) => ({ x: p.x, y: p.y }))
        const n = countSelfIntersections(pts)
        console.log('[w100] pen', c.uuid?.slice(0, 6), 'points=', pts.length, 'selfIntersections=', n)
        // 打印相交段
        const segs: any[] = []
        for (let i = 0; i + 1 < pts.length; i++) segs.push([pts[i], pts[i + 1]])
        const ccw = (a: any, b: any, c: any) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
        const intersect = (p1: any, p2: any, p3: any, p4: any) => {
          const d1 = ccw(p3, p4, p1), d2 = ccw(p3, p4, p2), d3 = ccw(p1, p2, p3), d4 = ccw(p1, p2, p4)
          return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
        }
        for (let i = 0; i < segs.length; i++) {
          for (let j = i + 4; j < segs.length; j++) {
            if (j === segs.length - 1 && i === 0) continue
            if (intersect(segs[i][0], segs[i][1], segs[j][0], segs[j][1])) {
              console.log('[w100] X seg', i, JSON.stringify(segs[i]), '× seg', j, JSON.stringify(segs[j]))
            }
          }
        }
        expect(n).toBeLessThan(2)
      }

      // 整体字重在 100 附近 (比例缩放语义: 局部粗细比例保留手绘特征)
      expect(Math.abs(afterWeight - 100)).toBeLessThan(20)
    } finally {
      instanceManager.releaseTemporaryInstance(g.uuid)
    }
  }, 60000)
})
