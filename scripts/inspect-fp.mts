/**
 * 检查 .fp 工程文件结构 (解密 + 解析 + 打印字形包摘要)
 * 用法: npx tsx scripts/inspect-fp.mts <path/to/file.fp>
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isEncryptedFile, getPrivateKey, decryptFile } from '../src/core/encryption/index.ts'
import { parseFpBuffer, decompressGlyphBundleIfPresent } from '../src/features/editor/services/projectArchive/fpProjectFormat.ts'

const input = process.argv[2]
if (!input) {
  console.error('usage: npx tsx scripts/inspect-fp.mts <file.fp>')
  process.exit(1)
}

// Node 环境下 keyStore 通过 fetch('/.keydata') 读私钥数据, 这里拦截并改为读 public/.keydata
const keydata = readFileSync(join(process.cwd(), 'public/.keydata'), 'utf-8')
const originalFetch = globalThis.fetch
globalThis.fetch = ((url: any) => {
  if (String(url) === '/.keydata') {
    return Promise.resolve(new Response(keydata, { status: 200 }))
  }
  return originalFetch(url)
}) as typeof fetch

const buf = readFileSync(input)
const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer

console.log('isEncrypted:', isEncryptedFile(ab))
let plain: ArrayBuffer
if (isEncryptedFile(ab)) {
  const privateKey = await getPrivateKey()
  plain = await decryptFile(ab, privateKey)
} else {
  plain = ab
}

const decoded = parseFpBuffer(plain)
console.log('fpVersion:', decoded.version, 'flags:', decoded.flags)
console.log('characterCount:', decoded.characterCount, 'toc entries:', decoded.toc.length)
console.log('headerProject keys:', Object.keys(decoded.headerProject))

const bundle = await decompressGlyphBundleIfPresent(decoded)
if (!bundle) {
  console.error('NO GLYPH BUNDLE')
  process.exit(1)
}

for (const key of ['glyphs', 'stroke_glyphs', 'radical_glyphs', 'comp_glyphs'] as const) {
  const list = (bundle as any)[key] || []
  console.log(`${key}: ${list.length}`)
}

const strokes = (bundle as any).stroke_glyphs || []
console.log('\n--- stroke_glyphs 摘要 ---')
for (let i = 0; i < strokes.length; i++) {
  const g: any = strokes[i]
  const layers = g.layers ? Object.keys(g.layers) : []
  const pensPerLayer = layers.map((l: string) => `${l}:${(g.layers[l] || []).length}`).join(' ')
  const paramNames = (g.parameters || []).map((p: any) => p.name).join(',')
  console.log(
    `[${i}] name=${g.name} style=${g.style ?? ''} uuid=${g.uuid?.slice(0, 8)} ` +
    `pens=${(g.components || []).filter((c: any) => c.type === 'pen').length} ` +
    `layers={${pensPerLayer}} vars=${(g.variables || []).length} skeleton=${g.skeleton?.type ?? 'none'} ` +
    `params=[${paramNames}]`
  )
}

// 样式分布
const styles = new Map<string, number>()
for (const g of strokes) styles.set(g.style ?? '', (styles.get(g.style ?? '') || 0) + 1)
console.log('\nstyle 分布:', [...styles.entries()])

// 首个字形的完整结构落到 /tmp 供细看
const sample: any = strokes[0]
if (sample) {
  writeFileSync('/tmp/fp-v1-sample-glyph.json', JSON.stringify(sample, null, 2))
  console.log('\n首个字形完整 JSON 已写入 /tmp/fp-v1-sample-glyph.json')
  console.log('sample keys:', Object.keys(sample).join(', '))
  if (sample.components?.[0]) {
    console.log('sample component keys:', Object.keys(sample.components[0]).join(', '))
    console.log('sample pen value keys:', Object.keys(sample.components[0].value || {}).join(', '))
  }
}
