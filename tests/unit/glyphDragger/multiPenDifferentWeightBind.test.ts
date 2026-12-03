/**
 * 复现: 两个钢笔组件(不同宽度, 不同图层) + 勾选动态调整字重 → 绑定骨架 →
 * 其中一个组件自动变形(变粗)。
 *
 * 模拟 GlyphParamsPanel.bindSkeleton 修复后顺序:
 *   measurePenComponentsWeight(全部钢笔) → 回写字重参数 → instanceBasicGlyph 重建 → glyphSkeletonBind
 * 再模拟绑定后回写 originWeight(calculateGlyphWeight 等价) 与重进/首帧渲染的
 *   instanceBasicGlyph + updateSkeletonTransformation。
 * 断言: 绑定 + 重进后两支钢笔的轮廓点全部保持不变 (用户要求零变形)。
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as R from 'ramda'
import { CustomGlyph } from '@/core/instance/CustomGlyph'
import { strokeFnMap, updateSkeletonTransformation } from '@/templates/strokeFnMap'
import { glyphSkeletonBind, skeletonToBones } from '@/features/glyphSkeletonBind'
import { measurePenComponentsWeight } from '@/features/glyphWeight'
import { ParameterType } from '@/core/types'
import type { ICustomGlyph } from '@/core/types'

const __dirname = dirname(fileURLToPath(import.meta.url))
const FIXTURE = join(__dirname, '../fixtures/shu_zhe_zhe_gou.json')

function makePen(uuid: string, srcPoints: any[], scale: number, extraY = 0): any {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const p of srcPoints) {
    if (p.x < minX) minX = p.x
    if (p.y < minY) minY = p.y
    if (p.x > maxX) maxX = p.x
    if (p.y > maxY) maxY = p.y
  }
  const cx = (minX + maxX) / 2
  const cy = (minY + maxY) / 2
  const points = srcPoints.map((p: any, i: number) => ({
    uuid: `${uuid}-p${i}`,
    x: cx + (p.x - cx) * scale,
    y: cy + (p.y - cy) * scale + extraY,
    type: p.type ?? (i % 3 === 0 ? 'anchor' : 'control'),
    origin: p.origin ?? null,
    isShow: p.isShow ?? true,
  }))
  return {
    uuid,
    type: 'pen',
    name: 'pen',
    layer: scale === 1 ? '图层A' : '图层B',
    value: { points, closePath: rawClosePath(srcPoints), strokeColor: '#000' },
    x: 0, y: 0, w: 0, h: 0, rotation: 0, flipX: false, flipY: false,
    visible: true, lock: false, usedInCharacter: true,
  }
}

function rawClosePath(srcPoints: any[]): boolean {
  return true
}

function loadTwoPenGlyph(scale2 = 0.5, pen2OffsetY = 500): ICustomGlyph {
  const raw = JSON.parse(readFileSync(FIXTURE, 'utf-8'))
  const pen1 = makePen('pen-1', raw.components[0].points, 1, 0)
  const pen2 = makePen('pen-2', raw.components[0].points, scale2, pen2OffsetY)
  const params = raw.params.map((p: any) => ({
    uuid: `param_${p.name}`, name: p.name, type: ParameterType.Number,
    value: p.value, min: p.min ?? 0, max: p.max ?? 1000,
  }))
  return {
    uuid: 'test-multi-pen', name: '竖折折钩', type: 'system',
    components: [pen1, pen2], groups: [],
    orderedList: [
      { type: 'component', uuid: 'pen-1' },
      { type: 'component', uuid: 'pen-2' },
    ],
    layers: { 图层A: ['pen-1'], 图层B: ['pen-2'] },
    selectedComponentsTree: [], selectedComponentsUUIDs: [],
    view: { zoom: 100, translateX: 0, translateY: 0 },
    parameters: params as any, joints: [], reflines: [], script: '', style: raw.style,
    skeleton: { type: raw.skeleton.type, ox: raw.skeleton.ox, oy: raw.skeleton.oy, dynamicWeight: true },
  } as unknown as ICustomGlyph
}

function pointsOfAll(g: ICustomGlyph): Array<Array<{ x: number; y: number }>> {
  return (g.components as any[]).map((c) => (c.value as any).points.map((p: any) => ({ x: p.x, y: p.y })))
}

function maxDiffBetween(a: Array<Array<{ x: number; y: number }>>, b: Array<Array<{ x: number; y: number }>>): number {
  let maxDiff = 0
  for (let pi = 0; pi < Math.min(a.length, b.length); pi++) {
    const pa = a[pi]
    const pb = b[pi]
    for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
      const d = Math.hypot(pa[i].x - pb[i].x, pa[i].y - pb[i].y)
      if (d > maxDiff) maxDiff = d
    }
  }
  return maxDiff
}

describe('多钢笔不同宽度 + 动态字重: 绑定与重进零变形', () => {
  it('两支钢笔(同心) 绑定+重进后轮廓点全部保持不变', () => {
    const g = loadTwoPenGlyph(0.5, 0)
    const inst = new CustomGlyph(g)
    ;(strokeFnMap as any)['竖折折钩'].instanceBasicGlyph(g, inst)

    // GlyphParamsPanel.bindSkeleton 顺序 (修复后)
    const penComponents = (g.components || []).filter((c: any) => c.type === 'pen')
    const measured = measurePenComponentsWeight(penComponents as any, skeletonToBones((inst as any).getSkeleton()))
    if (import.meta.env.DEV) { console.log('[multi-pen-test] preBind measured=', measured) }
    const wParam = (g.parameters as any[]).find((p: any) => p.name === '字重')
    if (wParam) wParam.value = measured
    ;(g.skeleton as any).originWeight = measured
    ;(strokeFnMap as any)['竖折折钩'].instanceBasicGlyph(g, inst)
    glyphSkeletonBind(inst)

    // 绑定后回写 (calculateGlyphWeight 等价: 从 skeletonBindData.bones 再测)
    const postMeasured = measurePenComponentsWeight(
      penComponents as any,
      (g.skeleton as any).skeletonBindData.bones,
    )
    if (import.meta.env.DEV) { console.log('[multi-pen-test] postBind measured=', postMeasured) }
    ;(g.skeleton as any).originWeight = postMeasured
    if (wParam) wParam.value = postMeasured

    const before = pointsOfAll(g)

    // 重进/首帧渲染: executeGlyphScript skeleton 分支等价
    const g2 = R.clone(g) as ICustomGlyph
    const inst2 = new CustomGlyph(g2)
    ;(strokeFnMap as any)['竖折折钩'].instanceBasicGlyph(g2, inst2)
    updateSkeletonTransformation(inst2)

    const after = pointsOfAll(g2)
    const diff = maxDiffBetween(before, after)
    if (import.meta.env.DEV) { console.log('[multi-pen-test] concentric maxDiff=', diff) }
    expect(diff).toBeLessThan(0.5)
  })

  it('两支钢笔(不同图层不同位置, 宽度比 1:0.5) 绑定+重进后轮廓点全部保持不变', () => {
    const g = loadTwoPenGlyph(0.5, 500)
    const inst = new CustomGlyph(g)
    ;(strokeFnMap as any)['竖折折钩'].instanceBasicGlyph(g, inst)

    const penComponents = (g.components || []).filter((c: any) => c.type === 'pen')
    const measured = measurePenComponentsWeight(penComponents as any, skeletonToBones((inst as any).getSkeleton()))
    if (import.meta.env.DEV) { console.log('[multi-pen-test] offset preBind measured=', measured) }
    const wParam = (g.parameters as any[]).find((p: any) => p.name === '字重')
    if (wParam) wParam.value = measured
    ;(g.skeleton as any).originWeight = measured
    ;(strokeFnMap as any)['竖折折钩'].instanceBasicGlyph(g, inst)
    glyphSkeletonBind(inst)

    const postMeasured = measurePenComponentsWeight(
      penComponents as any,
      (g.skeleton as any).skeletonBindData.bones,
    )
    if (import.meta.env.DEV) { console.log('[multi-pen-test] offset postBind measured=', postMeasured) }
    ;(g.skeleton as any).originWeight = postMeasured
    if (wParam) wParam.value = postMeasured

    const before = pointsOfAll(g)

    const g2 = R.clone(g) as ICustomGlyph
    const inst2 = new CustomGlyph(g2)
    ;(strokeFnMap as any)['竖折折钩'].instanceBasicGlyph(g2, inst2)
    updateSkeletonTransformation(inst2)

    const after = pointsOfAll(g2)
    const diff = maxDiffBetween(before, after)
    if (import.meta.env.DEV) { console.log('[multi-pen-test] offset maxDiff=', diff) }
    expect(diff).toBeLessThan(0.5)
  })
})
