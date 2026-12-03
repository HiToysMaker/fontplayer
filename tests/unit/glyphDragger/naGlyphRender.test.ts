/**
 * 复现: v7 在字符中导入模板1捺, 只有骨架没有轮廓。
 * 重放 CustomGlyph.render 的显示层筛选 + 插值路径, 检查轮廓为何不渲染。
 */
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { strokeFnMap, updateSkeletonTransformation } from '@/templates/strokeFnMap'
import { interpolateGlyphOutline, getPreviewDisplayUUIDs } from '@/features/variableInterpolation'
import { orderedListWithItemsForGlyph } from '@/core/utils/glyph'
import { CustomGlyph } from '@/core/instance/CustomGlyph'
import { setActivePinia, createPinia } from 'pinia'
import { rebuildSkeletonBindForImportedGlyph } from '@/features/editor/menus/templatesHandlers'

function makeRecordingCanvas() {
  const calls: string[] = []
  const canvas = document.createElement('canvas')
  canvas.width = 1000
  canvas.height = 1000
  const baseCtx = (canvas as any).getContext('2d') // vitest setup 的 mock ctx
  const ctx: any = new Proxy(baseCtx || {}, {
    get(_t, prop: string) {
      if (prop === 'bezierCurveTo' || prop === 'moveTo' || prop === 'lineTo' || prop === 'fill' || prop === 'stroke' || prop === 'closePath') {
        return (...args: unknown[]) => { calls.push(`${String(prop)}(${args.length})`) }
      }
      const v = _t[prop]
      return typeof v === 'function' ? v.bind(_t) : v
    },
    set(_t, prop, value) { _t[prop] = value; return true },
  })
  ;(canvas as any).getContext = () => ctx
  return { canvas, ctx, calls }
}

const PACK = join(process.cwd(), 'public/templates/hand_drawn_strokes.json')

function loadGlyph(name: string, style: string): any {
  const data = JSON.parse(readFileSync(PACK, 'utf-8'))
  const g = data.stroke_glyphs.find((x: any) => x.name === name && x.style === style)
  if (!g) throw new Error(`glyph ${name}/${style} not found`)
  return g
}

describe('捺 模板1 字符侧渲染路径复现', () => {
  it.skipIf(!existsSync(PACK))('显示层筛选 + 插值结果检查', () => {
    for (const [name, style] of [['捺', '字玩手绘模板1'], ['横', '字玩手绘模板1']] as const) {
      const g = loadGlyph(name, style)
      const comps = orderedListWithItemsForGlyph(g)
      const displayUUIDs = getPreviewDisplayUUIDs(g)
      const filtered = comps.filter((c: any) => displayUUIDs.has(c.uuid))
      const interp = interpolateGlyphOutline(g as any)
      console.log(`[na] ${name}: comps=${comps.length} displayUUIDs=${displayUUIDs.size} filtered=${filtered.length} ` +
        `interp.success=${interp.success} mapSize=${interp.interpolatedComponents?.size ?? 0} ` +
        `error=${interp.error ?? '-'}`)
      for (const c of filtered) {
        const pv = c.value || {}
        console.log(`[na]   comp uuid=${c.uuid.slice(0, 8)} type=${c.type} pts=${(pv.points || []).length} closePath=${pv.closePath}`)
        if (interp.interpolatedComponents?.has(c.uuid)) {
          const ip = interp.interpolatedComponents.get(c.uuid)!
          console.log(`[na]   interp pts=${ip.points.length} box=(${ip.x.toFixed(0)},${ip.y.toFixed(0)} ${ip.w.toFixed(0)}x${ip.h.toFixed(0)})`)
        } else if (interp.success) {
          console.log('[na]   ⚠ 插值结果中没有该组件!')
        }
      }
      expect(filtered.length).toBeGreaterThan(0)
    }
  })

  it.skipIf(!existsSync(PACK))('CustomGlyph.render 实际绘制检查 (捺 vs 横)', () => {
    setActivePinia(createPinia())
    for (const [name, style] of [['捺', '字玩手绘模板1'], ['横', '字玩手绘模板1']] as const) {
      const g = loadGlyph(name, style)
      const inst = new CustomGlyph(g)
      const strokeFn = (strokeFnMap as any)[name]
      if (strokeFn?.instanceBasicGlyph) strokeFn.instanceBasicGlyph(g, inst)
      const rec = makeRecordingCanvas()
      inst.render(rec.canvas as any, true, { x: 0, y: 0 }, false, 1, '#000')
      const beziers = rec.calls.filter((c) => c.startsWith('bezierCurveTo')).length
      const moves = rec.calls.filter((c) => c.startsWith('moveTo')).length
      console.log(`[na] render ${name}: moveTo=${moves} bezierCurveTo=${beziers} totalCalls=${rec.calls.length}`)
      expect(beziers).toBeGreaterThan(0)
    }
  })

  it.skipIf(!existsSync(PACK))('导入重建绑定后, 改骨架参数轮廓跟随变化', () => {
    setActivePinia(createPinia())
    const g = loadGlyph('捺', '字玩手绘模板1')
    // 模板包已剥离绑定数据
    expect(g.skeleton.skeletonBindData).toBeUndefined()

    // 导入时重建绑定
    rebuildSkeletonBindForImportedGlyph(g)
    expect(g.skeleton.skeletonBindData).toBeDefined()

    const before = JSON.stringify((g.components[0].value as any).points)

    // 改骨架参数 (弯曲程度 → 0.3) 并应用变换
    const bendParam = (g.parameters as any[]).find((x: any) => x?.name === '弯曲程度')
    if (bendParam) bendParam.value = 0.3
    const inst = new CustomGlyph(g)
    ;(strokeFnMap as any)[g.name].instanceBasicGlyph(g, inst)
    updateSkeletonTransformation(inst)

    const after = JSON.stringify((g.components[0].value as any).points)
    console.log('[na] 改骨架参数后轮廓变化=', before !== after)
    expect(after).not.toBe(before)
  }, 30000)
})
