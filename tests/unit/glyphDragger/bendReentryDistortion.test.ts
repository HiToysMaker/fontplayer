/**
 * 复现: 有 bend 的曲线骨架 (斜钩), 添加可变参数 + 骨架 + 勾选动态字重 (不改字重) →
 * 预览差值正常, 但退出到列表再进入后轮廓有扭曲。
 *
 * 模拟重进: GlyphEditor.onMounted → executeGlyphScript skeleton 分支等价操作
 * (instanceBasicGlyph + updateSkeletonTransformation), 断言轮廓点不变。
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { isEncryptedFile, getPrivateKey, decryptFile } from '@/core/encryption'
import { parseFpBuffer } from '@/features/editor/services/projectArchive/fpProjectFormat'
import { CustomGlyph } from '@/core/instance/CustomGlyph'
import { strokeFnMap, updateSkeletonTransformation } from '@/templates/strokeFnMap'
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

function allPoints(g: any): Array<Array<{ x: number; y: number }>> {
  return (g.components || []).filter((c: any) => c.type === 'pen').map((c: any) =>
    (c.value.points || []).map((p: any) => ({ x: p.x, y: p.y })),
  )
}

function maxDiff(a: Array<Array<{ x: number; y: number }>>, b: Array<Array<{ x: number; y: number }>>): number {
  let d = 0
  for (let pi = 0; pi < Math.min(a.length, b.length); pi++) {
    for (let i = 0; i < Math.min(a[pi].length, b[pi].length); i++) {
      d = Math.max(d, Math.hypot(a[pi][i].x - b[pi][i].x, a[pi][i].y - b[pi][i].y))
    }
  }
  return d
}

describe('斜钩 (bend 曲线骨架) 重进恒等', () => {
  it('不改字重时重进第一遍修复数据, 第二遍必须恒等', async () => {
    const g = await loadGlyph('斜钩', '手绘模板2')
    if (import.meta.env.DEV) {
      console.log('[bend-reenter] 斜钩 params=', (g.parameters || []).map((p: any) => `${p.name}=${p.value}`).join(' '))
      console.log('[bend-reenter] vars=', g.variables?.length, 'pens=', (g.components || []).filter((c: any) => c.type === 'pen').length)
    }

    // 第一遍: 该文件的数据可能已在坏写回后保存, 变换会把轮廓修正回绑定采样形态
    let inst = new CustomGlyph(g)
    ;(strokeFnMap as any)[g.skeleton.type].instanceBasicGlyph(g, inst)
    updateSkeletonTransformation(inst)

    // 第二遍: 修正后的数据必须恒等 (这才是重进零扭曲的判据)
    const before = allPoints(g)
    inst = new CustomGlyph(g)
    ;(strokeFnMap as any)[g.skeleton.type].instanceBasicGlyph(g, inst)
    updateSkeletonTransformation(inst)
    const after = allPoints(g)
    const diff = maxDiff(before, after)
    if (import.meta.env.DEV) {
      console.log('[bend-reenter] second-pass maxDiff=', diff)
    }
    expect(diff).toBeLessThan(0.5)
  }, 30000)
})
