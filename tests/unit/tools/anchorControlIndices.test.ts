import { describe, it, expect } from 'vitest'
import { anchorControlIndices } from '@/features/tools/select/penPathEdit'
import type { IPoint } from '@/core/script/types'

let seq = 0
function pt(type: 'anchor' | 'control', x: number, y: number): IPoint {
  return { uuid: `p${seq++}`, type, x, y, origin: null, isShow: type === 'anchor' }
}

describe('anchorControlIndices 闭合路径首锚点入控制点 (布局1/2/3)', () => {
  it('布局1 (PenTool 鼠标闭合): [..., cInN, aN(==a0), cOutN] → left = len-3', () => {
    const a0 = pt('anchor', 0, 0)
    const points = [
      a0,
      pt('control', 10, 0), // cOut0
      pt('control', -10, 0), // cIn1 (镜像)
      pt('anchor', 0, 0), // aN == a0
      pt('control', 10, 0), // cOutN (悬空, 与 cOut0 重合)
    ]
    const { left, right } = anchorControlIndices(points, 0, true)
    expect(left).toBe(2) // cInN
    expect(right).toBe(1) // cOut0
  })

  it('布局2 (PenTool Enter 闭合): [..., cInDup, aDup(==a0), cOutDup] → left = len-3 (cInDup)', () => {
    const points = [
      pt('anchor', 0, 0), // a0
      pt('control', 10, 0), // cOut0
      pt('control', 5, 5), // cIn1
      pt('anchor', 50, 50), // a1
      pt('control', 60, 50), // cOut1
      pt('control', 0, 0), // cInDup
      pt('anchor', 0, 0), // aDup == a0
      pt('control', 0, 0), // cOutDup
    ]
    const { left, right } = anchorControlIndices(points, 0, true)
    expect(left).toBe(5) // cInDup
    expect(right).toBe(1) // cOut0
  })

  it('布局3 (insertClosingLineSplit 显式收尾): [..., c2b, a0dup] → left = len-2', () => {
    const points = [
      pt('anchor', 0, 0), // a0
      pt('control', 10, 0), // cOut0
      pt('control', 5, 5), // cIn1
      pt('anchor', 50, 50), // a1
      pt('control', 40, 40), // c2b (a0 的入控制点)
      pt('anchor', 0, 0), // a0dup
    ]
    const { left, right } = anchorControlIndices(points, 0, true)
    expect(left).toBe(4) // c2b
    expect(right).toBe(1) // cOut0
  })

  it('末尾重合锚点与首锚点共享右控制点 (镜像方向)', () => {
    const points = [
      pt('anchor', 0, 0), // a0
      pt('control', 10, 0), // cOut0
      pt('control', 5, 5), // cIn1
      pt('anchor', 50, 50), // a1
      pt('control', 40, 40), // c2b
      pt('anchor', 0, 0), // a0dup
    ]
    const { left, right } = anchorControlIndices(points, 5, true)
    expect(left).toBe(4)
    expect(right).toBe(1)
  })

  it('开放路径首锚点无入控制点 (有意设计)', () => {
    const points = [
      pt('anchor', 0, 0), // a0
      pt('control', 10, 0), // cOut0
      pt('control', 5, 5), // cIn1
      pt('anchor', 50, 50), // a1
    ]
    const { left, right } = anchorControlIndices(points, 0, false)
    expect(left).toBe(-1)
    expect(right).toBe(1)
  })

  it('中间锚点不受闭合尾部影响', () => {
    const points = [
      pt('anchor', 0, 0), // a0
      pt('control', 10, 0),
      pt('control', 5, 5),
      pt('anchor', 50, 50), // a1
      pt('control', 60, 50),
      pt('control', 0, 0), // cInDup
      pt('anchor', 0, 0), // aDup
      pt('control', 0, 0), // cOutDup
    ]
    const { left, right } = anchorControlIndices(points, 3, true)
    expect(left).toBe(2)
    expect(right).toBe(4)
  })
})
