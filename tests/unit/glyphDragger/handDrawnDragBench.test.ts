// 基准：手绘笔画（骨架绑定 + 可变参数）拖拽链路耗时分解
import { describe, it, expect, vi, beforeAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { createPinia, setActivePinia } from 'pinia'
import { useProjectStore } from '@/stores/project'
import { CustomGlyph } from '@/core/instance/CustomGlyph'
import { instanceManager } from '@/core/instance/InstanceManager'
import { executeGlyphScript } from '@/core/script/ScriptExecutor'
import { interpolateGlyphOutline } from '@/features/variableInterpolation'
import { ScriptExecutor as DraggerScriptExecutor } from '@/features/tools/glyphDragger/core/ScriptExecutor'

let naGlyph: any = null
let naInstance: any = null
let joint: any = null
const INST_KEY = 'bench-na-inst'

beforeAll(async () => {
  setActivePinia(createPinia())
  vi.stubGlobal('fetch', (input: any) => {
    const url = String(input)
    if (url.includes('hand_drawn_strokes.json')) {
      const data = readFileSync('public/templates/hand_drawn_strokes.json', 'utf-8')
      return Promise.resolve(new Response(data, { status: 200 }))
    }
    return Promise.reject(new Error('unexpected fetch: ' + url))
  })
  const store = useProjectStore()
  const lib = JSON.parse(readFileSync('public/templates/hand_drawn_strokes.json', 'utf-8'))
  const file = {
    uuid: 'bench-file',
    name: 'bench',
    width: 1000,
    height: 1000,
    saved: false,
    iconsCount: 0,
    fontSettings: { unitsPerEm: 1000, ascender: 800, descender: -200 },
    characterList: [],
    glyphs: lib.glyphs ?? [],
    stroke_glyphs: lib.stroke_glyphs ?? [],
    radical_glyphs: lib.radical_glyphs ?? [],
    comp_glyphs: lib.comp_glyphs ?? [],
    constants: [],
  } as any
  store.addFile(file)
  store.selectFile('bench-file')

  naGlyph = (lib.stroke_glyphs as any[]).find(
    (g: any) => g.name === '捺' && g.style === '字玩手绘模板1',
  )
  expect(naGlyph).toBeTruthy()

  // 完整应用路径：先导入时重建绑定（skeletonBindData + 每层绑定），
  // 再脚本执行（instanceBasicGlyph + after_bind 监听 + 初始变换）
  const { rebuildSkeletonBindForImportedGlyph } = await import('@/features/editor/menus/templatesHandlers')
  rebuildSkeletonBindForImportedGlyph(naGlyph)
  naInstance = instanceManager.acquireTemporaryInstance(
    INST_KEY,
    () => new CustomGlyph(naGlyph),
    'glyph',
  ) as any
  executeGlyphScript(naGlyph, INST_KEY)

  const joints = (naInstance.getJoints?.() ?? []) as any[]
  joint = joints.find((j: any) => j?.name === 'end') || joints[1] || joints[0]
  expect(joint).toBeTruthy()
  console.log('[bench] 骨架关键点:', joints.map((j: any) => j?.name).join(','))
  console.log('[bench] 有 onSkeletonDrag:', typeof naInstance.onSkeletonDrag === 'function')
  console.log('[bench] 绑定数据:', JSON.stringify({
    hasBindData: !!naGlyph.skeleton?.skeletonBindData,
    bones: naGlyph.skeleton?.skeletonBindData?.bones?.length,
    layers: Object.keys(naGlyph.layers ?? {}),
  }))
})

function bench(label: string, fn: () => void, n = 20): number {
  for (let i = 0; i < 3; i++) fn()
  const t0 = performance.now()
  for (let i = 0; i < n; i++) fn()
  const ms = (performance.now() - t0) / n
  console.log(`[bench] ${label}: ${ms.toFixed(2)} ms/次`)
  return ms
}

describe('手绘捺 拖拽链路基准', () => {
  it('耗时分解', () => {
    bench('interpolateGlyphOutline（渲染内插值，每次 render 都会跑）', () => {
      interpolateGlyphOutline(naGlyph)
    })

    bench('render（完整渲染）', () => {
      naInstance.render(document.createElement('canvas'))
    })

    // 拖拽开始（初始化 tempData）
    DraggerScriptExecutor.executeDragStart(naGlyph, INST_KEY, joint)
    bench('executeDrag tick（拖拽变形一步：回调+监听变换）', () => {
      DraggerScriptExecutor.executeDrag(naGlyph, INST_KEY, {
        draggingJoint: joint,
        deltaX: 10,
        deltaY: 10,
      })
    })
    DraggerScriptExecutor.executeDragEnd(naGlyph, INST_KEY, {
      draggingJoint: joint,
      deltaX: 10,
      deltaY: 10,
    })
  })
})
