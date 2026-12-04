/**
 * 从加密 .fp 工程文件打包 default-template.fpz
 *
 * 用法: npx tsx scripts/pack-fpz-from-fp.mts <input.fp> [output.fpz]
 * 默认输出 src-tauri/resources/default-template.fpz
 *
 * 流程:
 *   FPE1 解密 (.keydata 私钥) → FP01 解析 (header + TOC + 字符 gzip 块 + 尾部字形 gzip)
 *   → 逐字符 gunzip → stripCharacterForTemplate → gzip (fpz 字符块)
 *   → header 保留 file.tag 等字段, 字形四集合从尾部字形包并入 header (fpz 无尾部包)
 *   → FPZ1 组装
 */

import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync, gunzipSync } from 'node:zlib'
import { stripCharacterForTemplate, unicodeToCodePoint } from '../src/features/editor/services/compressedTemplate/stripTemplateProject'
import { FPZ_MAGIC, FPZ_VERSION, type FpzTocEntry } from '../src/features/editor/services/compressedTemplate/fpzFormat'

const __dirname = dirname(fileURLToPath(import.meta.url))
const repoRoot = join(__dirname, '..')

const inputPath = process.argv[2]
const outputPath = process.argv[3] || join(repoRoot, 'src-tauri', 'resources', 'default-template.fpz')
if (!inputPath) {
  console.error('用法: npx tsx scripts/pack-fpz-from-fp.mts <input.fp> [output.fpz]')
  process.exit(1)
}

// ── 私钥 (public/.keydata, 与 src/core/encryption 相同逻辑) ──
const OBFUSCATION_SEED = 'com.fontplayer.app.encryption.v1'

async function deriveKeyMaterial(length: number): Promise<Uint8Array> {
  const seedData = new TextEncoder().encode(OBFUSCATION_SEED)
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', seedData))
  const result = new Uint8Array(length)
  for (let i = 0; i < length; i++) result[i] = hash[i % hash.length]!
  return result
}

async function loadPrivateKeyDer(): Promise<ArrayBuffer> {
  const keydataB64 = readFileSync(join(repoRoot, 'public', '.keydata'), 'utf-8').trim()
  const data = Uint8Array.from(Buffer.from(keydataB64, 'base64'))
  const keyMaterial = await deriveKeyMaterial(data.length)
  const der = new Uint8Array(data.length)
  for (let i = 0; i < data.length; i++) der[i] = data[i]! ^ keyMaterial[i]!
  return der.buffer
}

async function decryptFp(buffer: Buffer): Promise<Buffer> {
  if (buffer.subarray(0, 4).toString('latin1') !== 'FPE1') {
    throw new Error('输入不是加密 .fp (FPE1)')
  }
  let o = 4
  o += 4 // version
  o += 1 // encType (RSA-AES-GCM)
  const encKeyLen = buffer.readUInt16LE(o)
  o += 2
  const encKey = buffer.subarray(o, o + encKeyLen)
  o += encKeyLen
  const iv = buffer.subarray(o, o + 12)
  o += 12
  const ciphertext = buffer.subarray(o)

  const der = await loadPrivateKeyDer()
  const privateKey = await crypto.subtle.importKey(
    'pkcs8',
    der,
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    false,
    ['decrypt'],
  )
  const rawAesKey = await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, privateKey, encKey)
  const aesKey = await crypto.subtle.importKey(
    'raw',
    rawAesKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt'],
  )
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, aesKey, ciphertext)
  return Buffer.from(plain)
}

// ── FP01 解析 ──
function parseFp(plain: Buffer): {
  headerProject: any
  toc: FpzTocEntry[]
  payloadByteOffset: number
  glyphBundleByteOffset: number
} {
  if (plain.subarray(0, 4).toString('latin1') !== 'FP01') throw new Error('FP: bad magic')
  const headerLen = plain.readUInt32LE(12)
  let o = 16
  const headerJson = plain.subarray(o, o + headerLen).toString('utf-8')
  o += headerLen
  const headerWrap = JSON.parse(headerJson)
  const tocCount = plain.readUInt32LE(o)
  o += 4
  const toc: FpzTocEntry[] = []
  for (let i = 0; i < tocCount; i++) {
    const uuidLen = plain.readUInt16LE(o)
    o += 2
    const uuid = plain.subarray(o, o + uuidLen).toString('utf-8')
    o += uuidLen
    const unicode = plain.readUInt32LE(o)
    o += 4
    const lo = plain.readUInt32LE(o)
    const hi = plain.readUInt32LE(o + 4)
    o += 8
    const payloadOffset = lo + hi * 2 ** 32
    const compressedLength = plain.readUInt32LE(o)
    o += 4
    toc.push({ uuid, unicode, payloadOffset, compressedLength })
  }
  const payloadByteOffset = o
  // 尾部字形包起点 = 字符块区域末 (与 characterPayloadEnd 一致: base + max(offset+len))
  let end = 0
  for (const e of toc) end = Math.max(end, e.payloadOffset + e.compressedLength)
  return { headerProject: headerWrap.project, toc, payloadByteOffset, glyphBundleByteOffset: payloadByteOffset + end }
}

// ── FPZ1 组装 ──
function buildFpz(headerProject: Record<string, unknown>, chunks: Buffer[], toc: FpzTocEntry[]): Buffer {
  const headerWrap = {
    fpzVersion: FPZ_VERSION,
    characterCount: toc.length,
    project: headerProject,
  }
  const headerJson = JSON.stringify(headerWrap)
  const headerBuf = Buffer.from(headerJson, 'utf-8')

  let tocSize = 4
  for (const e of toc) {
    tocSize += 2 + Buffer.from(e.uuid, 'utf-8').length + 4 + 8 + 4
  }
  const payloadStart = 12 + headerBuf.length + tocSize
  const totalLen = payloadStart + chunks.reduce((s, c) => s + c.length, 0)
  const out = Buffer.alloc(totalLen)
  let w = 0
  for (let i = 0; i < 4; i++) out[w++] = FPZ_MAGIC[i]!
  out.writeUInt32LE(FPZ_VERSION, w)
  w += 4
  out.writeUInt32LE(headerBuf.length, w)
  w += 4
  headerBuf.copy(out, w)
  w += headerBuf.length
  out.writeUInt32LE(toc.length, w)
  w += 4
  for (const e of toc) {
    const ub = Buffer.from(e.uuid, 'utf-8')
    out.writeUInt16LE(ub.length, w)
    w += 2
    ub.copy(out, w)
    w += ub.length
    out.writeUInt32LE(e.unicode >>> 0, w)
    w += 4
    out.writeUInt32LE(Number(BigInt(e.payloadOffset) & 0xffffffffn), w)
    w += 4
    out.writeUInt32LE(Number((BigInt(e.payloadOffset) >> 32n) & 0xffffffffn), w)
    w += 4
    out.writeUInt32LE(e.compressedLength >>> 0, w)
    w += 4
  }
  if (w !== payloadStart) throw new Error(`FPZ: toc size mismatch ${w} vs ${payloadStart}`)
  for (const chunk of chunks) {
    chunk.copy(out, w)
    w += chunk.length
  }
  return out
}

// ── 主流程 ──
async function main() {
  console.log('[pack-fpz-from-fp] input:', inputPath)
  let buffer = readFileSync(inputPath)

  if (buffer.subarray(0, 4).toString('latin1') === 'FPE1') {
    console.log('[pack-fpz-from-fp] 解密 FPE1 …')
    buffer = await decryptFp(buffer)
  }

  const parsed = parseFp(buffer)
  const project = parsed.headerProject
  const file = project?.file as Record<string, unknown> | undefined
  console.log('[pack-fpz-from-fp] 工程:', file?.name, 'tag:', file?.tag, '字符数:', parsed.toc.length)

  // 尾部字形包 (fp 的 glyphs/stroke_glyphs/radical_glyphs/comp_glyphs 真正存放处)
  let bundle: Record<string, unknown[]> = {}
  if (parsed.glyphBundleByteOffset < buffer.length) {
    const tail = buffer.subarray(parsed.glyphBundleByteOffset)
    try {
      bundle = JSON.parse(gunzipSync(tail).toString('utf-8'))
    } catch (e) {
      console.warn('[pack-fpz-from-fp] 尾部字形包解析失败, 忽略:', e)
    }
  }
  console.log(
    '[pack-fpz-from-fp] 字形包:',
    Object.fromEntries(Object.entries(bundle).map(([k, v]) => [k, v?.length ?? 0])),
  )

  // header: 保留 file 全部字段 (含 tag), 字形四集合并入 header (fpz 无尾部包)
  const n = (file?.characterList as unknown[])?.length ?? 0
  const headerProject: Record<string, unknown> = {
    version: project?.version ?? '2.0',
    file: { ...(file || {}), characterList: [], iconsCount: n },
    constants: project?.constants ?? [],
    constantGlyphMap: project?.constantGlyphMap ?? {},
    glyphs: bundle.glyphs ?? [],
    stroke_glyphs: bundle.stroke_glyphs ?? [],
    radical_glyphs: bundle.radical_glyphs ?? [],
    comp_glyphs: bundle.comp_glyphs ?? [],
  }

  // 逐字符: gunzip → strip → gzip
  const chunks: Buffer[] = []
  const toc: FpzTocEntry[] = []
  let payloadOffset = 0
  for (const e of parsed.toc) {
    const start = parsed.payloadByteOffset + e.payloadOffset
    const raw = gunzipSync(buffer.subarray(start, start + e.compressedLength)).toString('utf-8')
    const charObj = JSON.parse(raw) as Record<string, unknown>
    const stripped = stripCharacterForTemplate(charObj, {
      stripGlyphParameterEnumOptions: false,
      stripTodoScript: false,
    })
    const json = JSON.stringify(stripped)
    const compressed = gzipSync(Buffer.from(json, 'utf-8'), { level: 9 })
    toc.push({
      uuid: String(stripped.uuid ?? ''),
      unicode: unicodeToCodePoint(stripped),
      payloadOffset,
      compressedLength: compressed.length,
    })
    chunks.push(compressed)
    payloadOffset += compressed.length
  }

  const fpz = buildFpz(headerProject, chunks, toc)
  mkdirSync(dirname(outputPath), { recursive: true })
  writeFileSync(outputPath, fpz)
  console.log('[pack-fpz-from-fp] 输出:', outputPath, fpz.length, 'bytes, 字符', toc.length)

  // 同步到 dev 资源目录, 避免 tauri dev 前需要手动拷贝
  const devRes = join(repoRoot, 'src-tauri', 'target', 'debug', 'resources', 'default-template.fpz')
  try {
    mkdirSync(dirname(devRes), { recursive: true })
    copyFileSync(outputPath, devRes)
    console.log('[pack-fpz-from-fp] 已同步 dev 资源:', devRes)
  } catch (e) {
    console.warn('[pack-fpz-from-fp] dev 资源同步失败 (可忽略):', e)
  }
}

main().catch((e) => {
  console.error('[pack-fpz-from-fp] 失败:', e)
  process.exit(1)
})
