import { describe, it, vi, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { ensureAsciiGlyphsLoaded } from '@/features/temporaryScripts/addAsciiGlyphs'
import { executeGlyphScript } from '@/core/script/ScriptExecutor'
import { instanceManager } from '@/core/instance/InstanceManager'
import { CustomGlyph } from '@/core/instance/CustomGlyph'
import { ContourConverter } from '@/core/font/converter'
import { setActivePinia, createPinia } from 'pinia'

const realFetch = vi.fn(async (url: string) => {
  const u = String(url)
  const m = u.match(/\/templates\/(.+)$/)
  if (!m) return { ok: false, status: 404, text: async () => '' } as unknown as Response
  const rel = decodeURIComponent(m[1]!)
  try {
    const text = readFileSync(`${process.cwd()}/public/templates/${rel}`, 'utf8')
    return { ok: true, status: 200, text: async () => text } as unknown as Response
  } catch {
    return { ok: false, status: 404, text: async () => '' } as unknown as Response
  }
})

describe('diag: 符号轮廓转换诊断', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.stubGlobal('fetch', realFetch)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('执行脚本并转换轮廓，对比失败/正常符号', async () => {
    const { glyphs } = await ensureAsciiGlyphsLoaded([])
    const names = ['+', ',', ':', ';', '=', '$', '!', '%']
    for (const name of names) {
      const g = glyphs.find((x) => x.name === name && x.style === '字玩符号模板')
      if (!g) { console.log(`[${name}] 未加载`); continue }
      try {
        executeGlyphScript(g, g.uuid)
        const inst = instanceManager.getPooledInstance(g.uuid) as CustomGlyph | null
        const comps = inst?._components ?? []
        const solid: boolean[] = []
        const contours = await ContourConverter.componentsToContours(
          comps as any,
          { unitsPerEm: 1000, descender: -200, advanceWidth: 1000, preview: true },
          { x: 0, y: 0 },
          solid,
        )
        let nanSeg = 0
        for (const c of contours) {
          for (const seg of c.segments ?? []) {
            for (const p of [seg.start, seg.end, seg.control, seg.control1, seg.control2]) {
              if (p && (!Number.isFinite(p.x) || !Number.isFinite(p.y))) nanSeg++
            }
          }
        }
        console.log(`[${name}] 组件=${comps.length} 轮廓=${contours.length} NaN段=${nanSeg}`)
      } catch (e) {
        console.log(`[${name}] 异常 →`, (e as Error).message)
      }
    }
  })
})
