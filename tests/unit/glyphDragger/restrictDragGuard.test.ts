import { describe, it, expect, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import {
  snapshotRestrictedParams,
  restoreRestrictedParams,
} from '@/features/tools/glyphDragger/core/ScriptExecutor'
import { getRestrictLockedRange, paramRestrictEnabled } from '@/templates/config/restrict'
import { useProjectStore } from '@/stores/project'
import type { ICustomGlyph } from '@/core/types'

function makeGlyph(overrides: Partial<ICustomGlyph> = {}): ICustomGlyph {
  return {
    uuid: 'g1',
    name: '横',
    type: 'system',
    style: '字玩标准黑体',
    components: [],
    parameters: [
      { uuid: 'p1', name: '竖直延伸', type: 0, value: 0, min: -150, max: 150, default: 0 },
      { uuid: 'p2', name: '水平延伸', type: 0, value: 500, min: 50, max: 1000 },
    ],
    ...overrides,
  } as ICustomGlyph
}

describe('骨架拖拽参数约束 (锁定范围 + 快照恢复)', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    useProjectStore().addFile({
      uuid: 'f1',
      name: 'test',
      width: 1000,
      height: 1000,
      saved: false,
      iconsCount: 0,
      characterList: [],
    } as any)
    useProjectStore().selectFile('f1')
    paramRestrictEnabled.value = true
  })

  describe('getRestrictLockedRange', () => {
    it('约束开启 + 作用域 + 命中规则：返回锁定范围（min=max=烤入默认值）', () => {
      const glyph = makeGlyph()
      const p = (glyph.parameters as any[])[0]
      expect(getRestrictLockedRange(undefined, '字玩标准黑体', '横', '竖直延伸', p)).toEqual({
        min: 0,
        max: 0,
      })
    })

    it('无烤入默认值：锁定值为参数当前值', () => {
      const glyph = makeGlyph()
      const p = (glyph.parameters as any[])[0]
      p.default = undefined
      p.value = 30
      expect(getRestrictLockedRange(undefined, '字玩标准黑体', '横', '竖直延伸', p)).toEqual({
        min: 30,
        max: 30,
      })
    })

    it('约束关闭：返回 null（使用规则范围 ±150）', () => {
      paramRestrictEnabled.value = false
      const p = (makeGlyph().parameters as any[])[0]
      expect(getRestrictLockedRange(undefined, '字玩标准黑体', '横', '竖直延伸', p)).toBeNull()
    })

    it('非约束作用域 / 未命中规则：返回 null', () => {
      const p = (makeGlyph({ style: '手绘模板1' }).parameters as any[])[0]
      expect(getRestrictLockedRange(undefined, '手绘模板1', '横', '竖直延伸', p)).toBeNull()
      const p2 = (makeGlyph().parameters as any[])[1]
      expect(getRestrictLockedRange(undefined, '字玩标准黑体', '横', '水平延伸', p2)).toBeNull()
    })
  })

  describe('snapshotRestrictedParams / restoreRestrictedParams', () => {
    it('约束开启 + 约束作用域：快照命中规则的参数值', () => {
      const glyph = makeGlyph()
      const snap = snapshotRestrictedParams(glyph)
      expect(snap).not.toBeNull()
      expect(snap!.get('竖直延伸')).toBe(0)
      expect(snap!.has('水平延伸')).toBe(false)
    })

    it('恢复：脚本改写后的约束参数被写回快照值，非约束参数不受影响', () => {
      const glyph = makeGlyph()
      const snap = snapshotRestrictedParams(glyph)!
      // 模拟脚本 onSkeletonDragEnd 通过 setParam 改写
      ;(glyph.parameters as any[]).find((p: any) => p.name === '竖直延伸').value = 120
      ;(glyph.parameters as any[]).find((p: any) => p.name === '水平延伸').value = 600
      restoreRestrictedParams(glyph, snap)
      expect((glyph.parameters as any[]).find((p: any) => p.name === '竖直延伸').value).toBe(0)
      expect((glyph.parameters as any[]).find((p: any) => p.name === '水平延伸').value).toBe(600)
    })

    it('约束关闭：不做快照，拖拽可以改写参数', () => {
      paramRestrictEnabled.value = false
      expect(snapshotRestrictedParams(makeGlyph())).toBeNull()
    })

    it('非约束作用域（其他风格）：不做快照', () => {
      expect(snapshotRestrictedParams(makeGlyph({ style: '手绘模板1' }))).toBeNull()
    })

    it('默认模板工程 tag 下任意风格字形同样受保护', () => {
      const file = useProjectStore().selectedFile as any
      file.tag = '字玩默认模板工程'
      const snap = snapshotRestrictedParams(makeGlyph({ style: '测试手绘风格' }))
      expect(snap).not.toBeNull()
      expect(snap!.get('竖直延伸')).toBe(0)
    })

    it('未命中规则的字形不做快照', () => {
      expect(snapshotRestrictedParams(makeGlyph({ name: '撇' }))).toBeNull()
    })
  })
})
