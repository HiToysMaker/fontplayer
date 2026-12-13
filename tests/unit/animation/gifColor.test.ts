import { describe, it, expect } from 'vitest'
import { createGifWriter, buildFramePalette, nearestPaletteIndex } from '@/features/animation/gifEncoder'

function parseHeader(bytes: Uint8Array): { palette: Array<[number, number, number]> } {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  // GIF89a(6) + LSD(7) = 13 字节后是 GCT
  const palette: Array<[number, number, number]> = []
  for (let i = 0; i < 256; i++) {
    palette.push([dv.getUint8(13 + i * 3), dv.getUint8(13 + i * 3 + 1), dv.getUint8(13 + i * 3 + 2)])
  }
  return { palette }
}

describe('彩色 GIF 编码器', () => {
  it('彩色模式使用 216 色立方调色板（含红绿蓝）', () => {
    const writer = createGifWriter(2, 1, 10, false, true)
    const bytes = writer.finish()
    const { palette } = parseHeader(bytes)
    // 首 216 色为 6×6×6 立方：索引 0 = 黑，索引 215 = 白
    expect(palette[0]).toEqual([0, 0, 0])
    expect(palette[215]).toEqual([255, 255, 255])
    // 纯红 (255,0,0) → rl=5,gl=0,bl=0 → 索引 5*36=180
    expect(palette[180]).toEqual([255, 0, 0])
    // 纯绿 → gl=5 → 索引 5*6=30
    expect(palette[30]).toEqual([0, 255, 0])
    // 纯蓝 → bl=5 → 索引 5
    expect(palette[5]).toEqual([0, 0, 255])
  })

  it('灰度模式保持灰度渐变调色板', () => {
    const writer = createGifWriter(2, 1, 10, false, false)
    const bytes = writer.finish()
    const { palette } = parseHeader(bytes)
    expect(palette[0]).toEqual([0, 0, 0])
    expect(palette[255]).toEqual([255, 255, 255])
    expect(palette[128]).toEqual([128, 128, 128])
  })

  it('彩色模式 writeFrame 接收 RGBA 并完成编码（不抛错、含 trailer）', () => {
    const writer = createGifWriter(2, 1, 10, false, true)
    writer.writeFrame(new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255])) // 红 + 绿
    const bytes = writer.finish()
    expect(bytes[0]).toBe(0x47) // 'G'
    expect(bytes[bytes.length - 1]).toBe(0x3b) // trailer
  })
})

describe('彩色 GIF 逐帧局部调色板（颜色精确）', () => {
  /** 解析首个图像描述符的局部色表（跳过扩展块） */
  function parseFrameLct(bytes: Uint8Array): { palette: Array<[number, number, number]>; minCodeSize: number } {
    let off = 6 // GIF89a
    const packedLsd = bytes[off + 4]
    off += 7
    if (packedLsd & 0x80) off += (1 << ((packedLsd & 0x07) + 1)) * 3 // 全局色表
    // 跳过扩展块（0x21 标签 + 子块直到 0x00）
    while (bytes[off] === 0x21) {
      off += 2
      let len = bytes[off]
      while (len > 0) {
        off += 1 + len
        len = bytes[off]
      }
      off += 1
    }
    expect(bytes[off]).toBe(0x2c) // 图像描述符
    const packed = bytes[off + 9]
    expect(packed & 0x80).toBe(0x80) // 局部色表标志
    const size = 1 << ((packed & 0x07) + 1)
    const palette: Array<[number, number, number]> = []
    for (let i = 0; i < size; i++) {
      palette.push([bytes[off + 10 + i * 3], bytes[off + 10 + i * 3 + 1], bytes[off + 10 + i * 3 + 2]])
    }
    const minCodeSize = bytes[off + 10 + size * 3]
    return { palette, minCodeSize }
  }

  it('帧内平涂颜色完全精确（非立方色 #FF8800 不被移位）', () => {
    const writer = createGifWriter(2, 1, 10, false, true)
    // 白背景 + 一个 #FF8800 像素（216 立方调色板下会移位成 #FF6633 附近的立方色）
    writer.writeFrame(new Uint8Array([255, 136, 0, 255, 255, 255, 255, 255]))
    const bytes = writer.finish()
    const { palette, minCodeSize } = parseFrameLct(bytes)
    const colors = palette.map((c) => `${c[0]},${c[1]},${c[2]}`)
    expect(colors).toContain('255,136,0')
    expect(colors).toContain('255,255,255')
    expect(minCodeSize).toBe(2) // 2 色 → 2 位表
  })

  it('buildFramePalette：≤256 色全部保留且按频次排序', () => {
    // 2 个 #FF8800 + 1 个白
    const rgba = new Uint8Array([255, 136, 0, 255, 255, 255, 255, 255, 255, 136, 0, 255])
    const { palette, indexByKey, minCodeSize } = buildFramePalette(rgba, 3, 1)
    expect(palette.length / 3).toBe(2)
    expect([palette[0], palette[1], palette[2]]).toEqual([255, 136, 0]) // 高频在前
    expect([palette[3], palette[4], palette[5]]).toEqual([255, 255, 255])
    expect(indexByKey.get((255 << 16) | (136 << 8) | 0)).toBe(0)
    expect(minCodeSize).toBe(2)
  })

  it('buildFramePalette：超 256 色保留高频 256 色', () => {
    // 256 种颜色各出现 2 次 + 44 种各 1 次 → 高频 256 色全部保留
    const total = 256 * 2 + 44
    const data = new Uint8Array(total * 4)
    let p = 0
    const put = (r: number) => {
      data[p * 4] = r
      data[p * 4 + 3] = 255
      p++
    }
    for (let c = 0; c < 256; c++) {
      put(c)
      put(c)
    }
    for (let c = 0; c < 44; c++) put(c)
    const { palette, indexByKey, minCodeSize } = buildFramePalette(data, total, 1)
    expect(palette.length / 3).toBe(256)
    expect(minCodeSize).toBe(8)
    // 高频色（出现 2 次）全部保留
    for (let c = 0; c < 256; c++) {
      expect(indexByKey.has(c << 16)).toBe(true)
    }
  })

  it('nearestPaletteIndex：精确命中优先，缺失走最近距离', () => {
    const palette = new Uint8Array([255, 136, 0, 255, 255, 255])
    const indexByKey = new Map<number, number>()
    indexByKey.set((255 << 16) | (136 << 8) | 0, 0)
    indexByKey.set((255 << 16) | (255 << 8) | 255, 1)
    const cache = new Map<number, number>()
    expect(nearestPaletteIndex(255, 136, 0, palette, indexByKey, cache)).toBe(0)
    expect(nearestPaletteIndex(250, 130, 10, palette, indexByKey, cache)).toBe(0) // 最近是 #FF8800
    expect(nearestPaletteIndex(255, 255, 255, palette, indexByKey, cache)).toBe(1)
  })
})
