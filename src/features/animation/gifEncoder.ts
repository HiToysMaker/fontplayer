/**
 * 最小 GIF89a 编码器（灰度 256 色 + LZW，流式逐帧写入）
 *
 * 动效导出帧为黑色字形 + 白色背景（黑白预览风格），灰阶调色板无损失。
 * 流式接口逐帧压缩进输出缓冲，不在内存中同时保留全部原始帧，避免内存膨胀。
 */

function appendBytes(target: number[], ...values: number[]) {
  for (const v of values) target.push(v)
}

/** 小端 16 位 */
function le16(target: number[], v: number) {
  target.push(v & 0xff, (v >> 8) & 0xff)
}

/** 单帧 LZW 压缩（GIF 规范：最小码长 8，字典上限 4096，复位码 256，结束码 257） */
function lzwCompress(indices: Uint8Array, minCodeSize: number): Uint8Array {
  const clearCode = 1 << minCodeSize
  const eoiCode = clearCode + 1
  let nextCode = eoiCode + 1
  let codeSize = minCodeSize + 1

  const out: number[] = []
  let bitBuf = 0
  let bitCount = 0

  const writeCode = (code: number) => {
    bitBuf |= code << bitCount
    bitCount += codeSize
    while (bitCount >= 8) {
      out.push(bitBuf & 0xff)
      bitBuf >>= 8
      bitCount -= 8
    }
  }

  writeCode(clearCode)

  const dict = new Map<string, number>()
  let prefix = ''

  for (let i = 0; i < indices.length; i++) {
    const k = String.fromCharCode(indices[i])
    const key = prefix + k
    if (prefix !== '' && dict.has(key)) {
      prefix = key
    } else {
      if (prefix !== '') {
        writeCode(prefix.length === 1 ? prefix.charCodeAt(0) : dict.get(prefix)!)
        if (nextCode < 4096) {
          dict.set(key, nextCode++)
          if (nextCode > 1 << codeSize) codeSize++
        } else {
          // 字典满：写复位码
          writeCode(clearCode)
          dict.clear()
          nextCode = eoiCode + 1
          codeSize = minCodeSize + 1
        }
      }
      prefix = k
    }
  }
  if (prefix !== '') {
    writeCode(prefix.length === 1 ? prefix.charCodeAt(0) : dict.get(prefix)!)
  }
  writeCode(eoiCode)
  if (bitCount > 0) out.push(bitBuf & 0xff)
  return new Uint8Array(out)
}

export interface GifFrameWriter {
  /** 写入一帧：灰度（0-255，w×h）或 RGBA（w×h×4，color 模式） */
  writeFrame(data: Uint8Array): void
  /** 结束并返回完整 GIF 字节 */
  finish(): Uint8Array
}

// 6×6×6 RGB 立方调色板（216 色），每通道 6 级：0/51/102/153/204/255
// 仅作为全局调色板占位（背景索引等）；彩色帧使用逐帧局部调色板，颜色不受立方量化影响
const CUBE_LEVELS = [0, 51, 102, 153, 204, 255]
const CUBE_PALETTE: number[] = []
for (let r = 0; r < 6; r++) {
  for (let g = 0; g < 6; g++) {
    for (let b = 0; b < 6; b++) {
      CUBE_PALETTE.push(CUBE_LEVELS[r], CUBE_LEVELS[g], CUBE_LEVELS[b])
    }
  }
}
// 216 色之后的 40 个槽位补 0（像素量化钳制在 0-215，不引用尾部）
while (CUBE_PALETTE.length < 256 * 3) CUBE_PALETTE.push(0)

function rgbKey(r: number, g: number, b: number): number {
  return ((r & 0xff) << 16) | ((g & 0xff) << 8) | (b & 0xff)
}

/**
 * 由一帧 RGBA 的实际颜色构建局部调色板：
 * - 不同颜色 ≤256：全部保留，颜色完全无损；
 * - 超过 256：按出现频次保留前 256，其余颜色最近距离映射（平涂区域颜色仍精确）。
 * 返回调色板（补齐到 2 的幂）、颜色→索引映射、LZW 最小码长。
 */
export function buildFramePalette(
  rgba: Uint8Array,
  w: number,
  h: number,
): { palette: Uint8Array; indexByKey: Map<number, number>; minCodeSize: number } {
  const counts = new Map<number, number>()
  for (let p = 0; p < w * h; p++) {
    const i = p * 4
    const key = rgbKey(rgba[i], rgba[i + 1], rgba[i + 2])
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }

  const entries = [...counts.entries()]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 256)

  let size = 2
  while (size < entries.length) size <<= 1
  const palette = new Uint8Array(size * 3)
  const indexByKey = new Map<number, number>()
  entries.forEach((e, idx) => {
    palette[idx * 3] = (e.key >> 16) & 0xff
    palette[idx * 3 + 1] = (e.key >> 8) & 0xff
    palette[idx * 3 + 2] = e.key & 0xff
    indexByKey.set(e.key, idx)
  })
  // 其余槽位补黑（不会被精确索引引用；最近距离映射时参与候选）
  const minCodeSize = Math.max(2, Math.log2(size))
  return { palette, indexByKey, minCodeSize }
}

/** 最近距离取调色板索引（带缓存，仅超 256 色时被调用） */
export function nearestPaletteIndex(
  r: number,
  g: number,
  b: number,
  palette: Uint8Array,
  indexByKey: Map<number, number>,
  nearestCache: Map<number, number>,
): number {
  const key = rgbKey(r, g, b)
  const exact = indexByKey.get(key)
  if (exact !== undefined) return exact
  const cached = nearestCache.get(key)
  if (cached !== undefined) return cached
  let best = 0
  let bestDist = Infinity
  for (let i = 0; i < palette.length; i += 3) {
    const dr = r - palette[i]
    const dg = g - palette[i + 1]
    const db = b - palette[i + 2]
    const d = dr * dr + dg * dg + db * db
    if (d < bestDist) {
      bestDist = d
      best = i / 3
    }
  }
  nearestCache.set(key, best)
  return best
}

/**
 * 创建流式 GIF 写入器。
 * @param width 帧宽
 * @param height 帧高
 * @param delayCs 帧间隔（百分之一秒）
 * @param loop 是否循环播放
 * @param color true = 彩色模式（writeFrame 接收 RGBA 数据，216 色立方调色板量化）；
 *              false = 灰度模式（writeFrame 接收 0-255 灰度）
 */
export function createGifWriter(
  width: number,
  height: number,
  delayCs: number,
  loop = true,
  color = false,
): GifFrameWriter {
  const chunks: Uint8Array[] = []

  // Header + LSD + 全局调色板（彩色立方 / 灰度渐变）
  const header: number[] = []
  const ascii = (s: string) => {
    for (let i = 0; i < s.length; i++) header.push(s.charCodeAt(i))
  }
  ascii('GIF89a')
  le16(header, width)
  le16(header, height)
  header.push(0xf7) // GCT 标志 + 8bit 色深 + 256 色
  header.push(0) // 背景色索引 0
  header.push(0) // 像素纵横比
  if (color) {
    for (const v of CUBE_PALETTE) header.push(v)
  } else {
    for (let i = 0; i < 256; i++) header.push(i, i, i) // 灰度渐变
  }
  if (loop) {
    // NETSCAPE2.0 循环扩展
    header.push(0x21, 0xff, 0x0b)
    ascii('NETSCAPE2.0')
    header.push(0x03, 0x01)
    le16(header, 0)
    header.push(0x00)
  }
  chunks.push(new Uint8Array(header))

  let finished = false

  const writeFrame = (data: Uint8Array) => {
    if (finished) return
    // 彩色模式：按帧实际颜色构建局部调色板（平涂颜色完全无损），RGBA → 索引
    let localPalette: Uint8Array | null = null
    let minCodeSize = 8
    let indices: Uint8Array
    if (color) {
      const { palette, indexByKey, minCodeSize: mcs } = buildFramePalette(data, width, height)
      localPalette = palette
      minCodeSize = mcs
      const out = new Uint8Array(width * height)
      const nearestCache = new Map<number, number>()
      for (let p = 0; p < out.length; p++) {
        out[p] = nearestPaletteIndex(
          data[p * 4],
          data[p * 4 + 1],
          data[p * 4 + 2],
          palette,
          indexByKey,
          nearestCache,
        )
      }
      indices = out
    } else {
      indices = data
    }
    const frame: number[] = []
    // 图形控制扩展（无透明，延迟）
    frame.push(0x21, 0xf9, 0x04, 0x00)
    le16(frame, Math.max(1, Math.round(delayCs)))
    frame.push(0x00, 0x00)
    // 图像描述符（彩色模式使用局部色表：颜色逐帧精确；灰度使用全局调色板）
    frame.push(0x2c)
    le16(frame, 0)
    le16(frame, 0)
    le16(frame, width)
    le16(frame, height)
    if (localPalette) {
      // packed 字段的 size 位：实际表大小（≥2 色，log2≥1）；LZW 最小码长另有 ≥2 的钳制
      const sizeBits = Math.max(1, Math.round(Math.log2(localPalette.length / 3)))
      frame.push(0x80 | (sizeBits - 1))
      for (const v of localPalette) frame.push(v)
    } else {
      frame.push(0x00)
    }
    // LZW 最小码长（GIF 规范：图像数据第一字节，必须存在）
    frame.push(minCodeSize)
    // LZW 数据（子块，每块最大 255 字节）
    const compressed = lzwCompress(indices, minCodeSize)
    let pos = 0
    while (pos < compressed.length) {
      const len = Math.min(255, compressed.length - pos)
      frame.push(len)
      for (let i = 0; i < len; i++) frame.push(compressed[pos + i])
      pos += len
    }
    frame.push(0x00) // 块结束
    chunks.push(new Uint8Array(frame))
  }

  const finish = () => {
    if (!finished) {
      finished = true
      chunks.push(new Uint8Array([0x3b])) // trailer
    }
    let total = 0
    for (const c of chunks) total += c.length
    const out = new Uint8Array(total)
    let off = 0
    for (const c of chunks) {
      out.set(c, off)
      off += c.length
    }
    return out
  }

  return { writeFrame, finish }
}
