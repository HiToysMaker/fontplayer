/**
 * 批量加工「字玩手绘笔画模板」工程 v1 → v2 (经 vitest 环境执行: jsdom + canvas 桩 + 别名 + 模块循环全支持)。
 *
 * 执行: BATCH_V2=1 npx vitest run scripts/batch-hand-drawn-template-v2.test.mts
 * 默认跳过 (全量测试套件不写用户工程文件)。
 *
 * 1. 每个笔画字形添加可变参数「样式」: 区间 0-1, 0→图层_1, 1→图层_2 (两个关键帧)
 * 2. 添加与字形名称一致的骨架 (默认位置), 勾选动态调整字重 (dynamicWeight),
 *    执行与面板一致的绑定流程 (实测字重回写 originWeight + 参数)
 * 3. 字重调整为 100 并应用变换 (与面板拖滑杆等价: 轮廓写回 100 字重形态)
 * 4. stroke_glyphs 排序: 手绘模板1 在前、手绘模板2 在后, 同一模板内按字玩标准黑体
 *    模板 (hei_strokes) 的笔画名称顺序
 * 5. 加密保存为 字玩手绘笔画模板_v2.fp 并重读验证
 */
import { describe, it } from 'vitest'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync, gunzipSync } from 'node:zlib'
import { Buffer } from 'node:buffer'
import { isEncryptedFile, getPrivateKey, getPublicKey, decryptFile, encryptFile } from '@/core/encryption'
import { parseFpBuffer, encodeFpHeaderTocPrefix } from '@/features/editor/services/projectArchive/fpProjectFormat'
import { genUUID } from '@/utils/uuid'
import { ParameterType } from '@/core/types'
import { strokeFnMap, updateSkeletonTransformation } from '@/templates/strokeFnMap'
import { skeletonToBones } from '@/features/glyphSkeletonBind'
import { measurePenComponentsWeight, syncWeightParamToMeasured } from '@/features/glyphWeight'
import { bindSkeletonForVariables } from '@/features/skeletonVariableBind'
import { CustomGlyph } from '@/core/instance/CustomGlyph'
import { instanceManager } from '@/core/instance/InstanceManager'
import { kai_strokes, hei_strokes } from '@/templates/strokes_1'

/** 解压尾部字形包 gzip (node:zlib, 与 app 的 fflate gzip 完全兼容) */
function decompressGlyphBundle(decoded: any): any | null {
  const u8full = new Uint8Array(decoded.buffer)
  const start = decoded.glyphBundleByteOffset
  if (start >= u8full.length) return null
  const json = gunzipSync(u8full.subarray(start)).toString('utf-8')
  return JSON.parse(json)
}

const DIR = '/Users/xuepei/Documents/data/字玩默认模板/工程数据'
const INPUT = join(DIR, '字玩手绘笔画模板_v1.fp')
const OUTPUT = join(DIR, '字玩手绘笔画模板_v8.fp')

const TEMPLATE_ORDER: Record<string, number> = { 字玩手绘模板1: 0, 字玩手绘模板2: 1 }
const HEI_ORDER = new Map(hei_strokes.map((s: any, i: number) => [s.name, i]))

// 私钥数据: vitest 环境无 /.keydata, 拦截 fetch 读 public/.keydata
const keydata = readFileSync(join(process.cwd(), 'public/.keydata'), 'utf-8')
const originalFetch = globalThis.fetch
globalThis.fetch = ((url: any) => {
  if (String(url) === '/.keydata') {
    return Promise.resolve(new Response(keydata, { status: 200 }))
  }
  return originalFetch(url)
}) as typeof fetch

describe('批量加工手绘笔画模板 v1 → v2', () => {
  it.skipIf(!process.env.BATCH_V2)('生成 v2 工程', async () => {
    const buf = readFileSync(INPUT)
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer

    const plain = isEncryptedFile(ab) ? await decryptFile(ab, await getPrivateKey()) : ab
    const decoded = parseFpBuffer(plain)
    const bundle = decompressGlyphBundle(decoded)
    if (!bundle) throw new Error('no glyph bundle')

    const strokes: any[] = (bundle as any).stroke_glyphs || []
    console.log(`载入 ${strokes.length} 个笔画字形`)

    // uuid 唯一性检查 (实例池按 uuid 键控)
    const seen = new Set<string>()
    for (const g of strokes) {
      if (seen.has(g.uuid)) throw new Error(`uuid 冲突: ${g.uuid} (${g.name})`)
      seen.add(g.uuid)
    }

    const warnings: string[] = []
    let processed = 0

    // v3: 风格 tag 统一加「字玩」前缀
    for (const g of strokes) {
      if (typeof g.style === 'string' && g.style && !g.style.startsWith('字玩')) {
        g.style = `字玩${g.style}`
      }
    }

    // 组件规范化: 模板数据中不允许隐藏/锁定/编辑态的笔 (历史工程可能遗留
    // visible:false 导致字符中导入后轮廓不渲染; editMode:true 携带编辑态语义)
    for (const g of strokes) {
      for (const c of g.components || []) {
        if (c?.type === 'pen') {
          c.visible = true
          c.lock = false
          if (c.value) {
            c.value.editMode = false
          }
        }
      }
    }

    for (const g of strokes) {
      const name: string = g.name
      const strokeFn = (strokeFnMap as any)[name]
      const strokeDef = kai_strokes.find((s: any) => s.name === name)

      if (!strokeFn || !strokeDef) {
        warnings.push(`[${name}] strokeFnMap 中无该笔画类型, 跳过骨架`)
        continue
      }

      // 1) 可变参数「样式」: 0→图层_1, 1→图层_2
      if (!Array.isArray(g.variables) || g.variables.length === 0) {
        g.variables = [{
          uuid: genUUID(),
          name: '样式',
          min: 0,
          max: 1,
          default: 0,
          value: 0,
          keyframes: [
            { uuid: genUUID(), value: 0, layer: '图层_1' },
            { uuid: genUUID(), value: 1, layer: '图层_2' },
          ],
        }]
      }

      // 2) 骨架 (与面板 onChangeSkeleton + bindSkeleton 一致)
      if (!g.skeleton) {
        g.skeleton = { type: name, ox: 0, oy: 0, dynamicWeight: true, onSkeletonBind: true }
      } else if (g.skeleton.dynamicWeight !== true) {
        g.skeleton.dynamicWeight = true
      }

      if (!Array.isArray(g.parameters)) g.parameters = []
      const hasWeight = (g.parameters as any[]).some((p) => p?.name === '字重')
      if (!hasWeight) {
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

      const inst = instanceManager.acquireTemporaryInstance(
        g.uuid,
        () => new CustomGlyph(g),
        'glyph',
      ) as any

      try {
        strokeFn.instanceBasicGlyph(g, inst)

        // 绑定前实测宽度 → 回写字重参数与 originWeight → 以最终字重重建骨架 → 绑定
        const penComponents = (g.components || []).filter((c: any) => c.type === 'pen')
        const measured = measurePenComponentsWeight(penComponents, skeletonToBones(inst.getSkeleton()))
        if (measured > 0) {
          const p = (g.parameters as any[]).find((x) => x?.name === '字重')
          if (p) syncWeightParamToMeasured(p, measured)
          g.skeleton.originWeight = measured
          strokeFn.instanceBasicGlyph(g, inst)
        }

        strokeFn.bindSkeletonGlyph(g)
        bindSkeletonForVariables(g)

        // 绑定后回写 (calculateGlyphWeight 等价)
        const postMeasured = measurePenComponentsWeight(
          penComponents,
          g.skeleton.skeletonBindData?.bones || [],
        )
        if (postMeasured > 0) {
          g.skeleton.originWeight = postMeasured
          const p = (g.parameters as any[]).find((x) => x?.name === '字重')
          if (p) syncWeightParamToMeasured(p, postMeasured)
        }
        g.skeleton.onSkeletonBind = false

        // 3) 字重 → 100 并应用变换 (与面板拖滑杆等价: 轮廓写回 100 字重形态)
        const wp = (g.parameters as any[]).find((x) => x?.name === '字重')
        if (wp) {
          wp.value = 100
          if (typeof wp.max === 'number' && wp.max < 100) wp.max = 100
        }
        strokeFn.instanceBasicGlyph(g, inst)
        updateSkeletonTransformation(inst)
      } finally {
        instanceManager.releaseTemporaryInstance(g.uuid)
      }

      processed++
      console.log(
        `[${name}/${g.style}] vars=${g.variables?.length} skeleton=${g.skeleton.type} ` +
        `dynamicWeight=${g.skeleton.dynamicWeight} originWeight=${g.skeleton.originWeight?.toFixed(1)} ` +
        `字重=${(g.parameters as any[]).find((x) => x?.name === '字重')?.value}`,
      )
    }

    console.log(`处理完成: ${processed}/${strokes.length} (警告 ${warnings.length})`)
    for (const w of warnings) console.log('  !', w)

    // 4) 排序: 模板一在前, 模板二在后; 同模板内按标准黑体 (hei_strokes) 名称顺序
    const withIdx = strokes.map((g, i) => ({ g, i }))
    withIdx.sort((a, b) => {
      const sa = TEMPLATE_ORDER[a.g.style] ?? 2
      const sb = TEMPLATE_ORDER[b.g.style] ?? 2
      if (sa !== sb) return sa - sb
      const ra = HEI_ORDER.get(a.g.name) ?? 9999
      const rb = HEI_ORDER.get(b.g.name) ?? 9999
      if (ra !== rb) return ra - rb
      return a.i - b.i
    })
    ;(bundle as any).stroke_glyphs = withIdx.map((x) => x.g)

    console.log('\n排序后前 6:', withIdx.slice(0, 6).map((x) => `${x.g.style}/${x.g.name}`).join(' '))
    console.log('排序后 31-36:', withIdx.slice(31, 37).map((x) => `${x.g.style}/${x.g.name}`).join(' '))

    // 5a) 模板打包: 将处理后的字形包写入 public/templates (供「字玩手绘模板（笔画）」菜单加载)。
    // 剥离运行时绑定数据 (skeletonBindData/variableKeyframeBinds 等): 轮廓点已是字重100
    // 烘焙态, 无绑定数据时重进变换为 no-op (零扭曲); 变量/图层/骨架类型/字重参数保留。
    if (process.env.PACK_HAND_DRAWN) {
      const packPath = join(process.cwd(), 'public/templates/hand_drawn_strokes.json')
      const packBundle = JSON.parse(JSON.stringify(bundle))
      for (const g of (packBundle as any).stroke_glyphs || []) {
        if (g?.skeleton) {
          delete g.skeleton.skeletonBindData
          delete g.skeleton.glyphSkeletonBindData
          delete g.skeleton.variableKeyframeBinds
          delete g.skeleton.cachedRefLines
          delete g.skeleton.cachedJoints
        }
      }
      writeFileSync(packPath, JSON.stringify(packBundle))
      console.log('已打包模板数据:', packPath, 'stroke_glyphs=', (packBundle as any).stroke_glyphs.length)
      return
    }

    // 5) 重编码: 原头部 + 原字符块 (本工程为空) + 新字形包 gzip → 加密 → 写入
    const glyphBundleJson = JSON.stringify(bundle)
    const headerWrap = {
      fpVersion: decoded.version,
      characterCount: decoded.characterCount,
      flags: decoded.flags,
      project: decoded.headerProject,
    }
    const prefix = encodeFpHeaderTocPrefix(headerWrap as any, decoded.toc)
    const glyphGzip = gzipSync(new TextEncoder().encode(glyphBundleJson))

    const u8 = new Uint8Array(plain)
    const charChunks: Uint8Array[] = []
    for (const e of decoded.toc) {
      charChunks.push(u8.slice(decoded.payloadByteOffset + e.payloadOffset, decoded.payloadByteOffset + e.payloadOffset + e.compressedLength))
    }

    const totalLen = prefix.length + charChunks.reduce((a, c) => a + c.length, 0) + glyphGzip.length
    const out = new Uint8Array(totalLen)
    let w = 0
    out.set(prefix, w); w += prefix.length
    for (const c of charChunks) { out.set(c, w); w += c.length }
    out.set(glyphGzip, w)

    // vitest 模块 vm 与 jsdom crypto 的 realm 不同, 直接传 out.buffer 会报
    // "3rd argument is not instance of ArrayBuffer"; 经主 realm Buffer 拷贝中转
    const mainRealm = Buffer.from(out)
    const mainAb = mainRealm.buffer.slice(mainRealm.byteOffset, mainRealm.byteOffset + mainRealm.byteLength) as ArrayBuffer
    const encrypted = await encryptFile(mainAb, await getPublicKey())
    writeFileSync(OUTPUT, new Uint8Array(encrypted))
    console.log(`\n已保存: ${OUTPUT}`)

    // 6) 验证: 重新解密读取, 检查结构与顺序
    const reBuf = readFileSync(OUTPUT)
    const reAb = reBuf.buffer.slice(reBuf.byteOffset, reBuf.byteOffset + reBuf.byteLength) as ArrayBuffer
    const rePlain = await decryptFile(reAb, await getPrivateKey())
    const reDecoded = parseFpBuffer(rePlain)
    const reBundle = decompressGlyphBundle(reDecoded)
    const reStrokes: any[] = (reBundle as any).stroke_glyphs || []
    console.log(`\n=== 验证 (${reStrokes.length} 字形) ===`)
    let bad = 0
    for (let i = 0; i < reStrokes.length; i++) {
      const g = reStrokes[i]
      const wp = (g.parameters || []).find((x: any) => x?.name === '字重')
      const okVar = Array.isArray(g.variables) && g.variables.length === 1 && g.variables[0].name === '样式'
      const okKf = okVar && g.variables[0].keyframes?.length === 2
      const okSkel = !!g.skeleton && g.skeleton.type === g.name && g.skeleton.dynamicWeight === true
      const okWeight = wp?.value === 100
      if (!okVar || !okKf || !okSkel || !okWeight) {
        bad++
        console.log(`  ✗ [${i}] ${g.style}/${g.name} var=${okVar} kf=${okKf} skel=${okSkel} weight=${wp?.value}`)
      }
    }
    console.log(bad === 0 ? '全部通过: 样式变量 / 关键帧 / 骨架(dynamicWeight) / 字重100 ✓' : `失败 ${bad} 项`)
    expect(bad).toBe(0)

    const t1 = reStrokes.slice(0, 32).map((g: any) => g.name)
    const t2 = reStrokes.slice(32).map((g: any) => g.name)
    const t1Ordered = t1.every((n: string, i: number) => (HEI_ORDER.get(n) ?? 9999) >= (i > 0 ? HEI_ORDER.get(t1[i - 1]!) ?? 0 : 0))
    const t2Ordered = t2.every((n: string, i: number) => (HEI_ORDER.get(n) ?? 9999) >= (i > 0 ? HEI_ORDER.get(t2[i - 1]!) ?? 0 : 0))
    console.log('手绘模板1 顺序:', t1.join(' '))
    console.log('手绘模板2 顺序:', t2.join(' '))
    expect(reStrokes.slice(0, 32).every((g: any) => TEMPLATE_ORDER[g.style] === 0)).toBe(true)
    expect(reStrokes.slice(32).every((g: any) => TEMPLATE_ORDER[g.style] === 1)).toBe(true)
    expect(t1Ordered).toBe(true)
    expect(t2Ordered).toBe(true)
  }, 600000)
})
