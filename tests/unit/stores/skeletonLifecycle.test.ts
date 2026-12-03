import { describe, it, expect, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { removeSkeletonFromGlyph, onPenComponentRemoved } from '@/features/skeletonLifecycle'
import {
  onSkeletonDragging,
  onSkeletonSelect,
  onWeightSetting,
} from '@/stores/skeletonDragger'

describe('skeletonLifecycle: 骨架删除时复位交互状态', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    onSkeletonDragging.value = true
    onSkeletonSelect.value = true
    onWeightSetting.value = true
  })

  it('删除笔画骨架: 参数清理 + 交互状态复位 (回归: 卡住的 onSkeletonDragging 会屏蔽组件点击选择)', () => {
    const glyph: any = {
      uuid: 'g1',
      skeleton: { type: '横', skeletonBindData: {}, originWeight: 50 },
      parameters: [
        { uuid: 'p1', name: '水平延伸', type: 0, value: 500 },
        { uuid: 'p2', name: '字重', type: 0, value: 50 },
        { uuid: 'p3', name: '参考位置', type: 1, value: 0 },
        { uuid: 'p4', name: '弯曲程度', type: 0, value: 1 },
      ],
    }
    removeSkeletonFromGlyph(glyph, null)
    expect(glyph.skeleton).toBeNull()
    expect(glyph.parameters.map((p: any) => p.name)).toEqual([])
    expect(onSkeletonDragging.value).toBe(false)
    expect(onSkeletonSelect.value).toBe(false)
    expect(onWeightSetting.value).toBe(false)
  })

  it('删除字形骨架: 字重参数清理 + 交互状态复位', () => {
    const glyph: any = {
      uuid: 'g2',
      skeleton: { type: 'glyphSkeleton', glyphSkeletonBindData: {} },
      parameters: [
        { uuid: 'p1', name: '字重', type: 0, value: 81 },
        { uuid: 'p2', name: '其他参数', type: 0, value: 1 },
      ],
    }
    removeSkeletonFromGlyph(glyph, null)
    expect(glyph.skeleton).toBeNull()
    expect(glyph.parameters.map((p: any) => p.name)).toEqual(['其他参数'])
    expect(onSkeletonDragging.value).toBe(false)
  })

  it('删除钢笔时: 未绑定的预绑定骨架连骨架一并删除并复位状态', () => {
    const glyph: any = {
      uuid: 'g3',
      skeleton: { type: '横', onSkeletonBind: true },
      parameters: [],
      components: [{ uuid: 'pen1', type: 'pen', value: { points: [] } }],
    }
    onPenComponentRemoved(glyph)
    expect(glyph.skeleton).toBeNull()
    expect(onSkeletonDragging.value).toBe(false)
    expect(onSkeletonSelect.value).toBe(false)
  })

  it('删除钢笔时: 已绑定且仍有钢笔 → 保留骨架 (立即重绑路径)', () => {
    const glyph: any = {
      uuid: 'g4',
      skeleton: { type: '横', skeletonBindData: { _sampleBindData: {} }, onSkeletonBind: false },
      parameters: [],
      components: [{ uuid: 'pen2', type: 'pen', value: { points: [] } }],
    }
    onPenComponentRemoved(glyph)
    // 骨架保留 (有绑定数据且仍有钢笔); 交互状态不受影响
    expect(glyph.skeleton).not.toBeNull()
  })
})
