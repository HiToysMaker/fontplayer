/**
 * 复现: 钢笔编辑后未退出编辑模式 → 添加骨架绑定 → 该组件被拉宽变形(变粗)。
 *
 * 根因: 编辑模式下组件的 x/y/w/h 是编辑期固定参考框 (editModeFixedBounds);
 * 绑定骨架时 bakePenComponentTransformsIntoPoints 把「固定框 ≠ 点包围盒」误判为
 * 组件变换, 按 transformPoints 语义把编辑后的轮廓重映射进旧固定框 → 放大变形。
 *
 * 修复: 绑定前 finalizePenEditMode 按关闭编辑模式的同款公式归一化包围盒并退出编辑模式。
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { editModeFixedBounds } from '@/features/tools/select/PenSelectTool'
import { finalizePenEditMode } from '@/features/tools/select/penLayoutSync'
import { bakeComponentTransformIntoPoints, getBound } from '@/core/utils/math'

/** 编辑期固定框 100x100; 编辑后锚点缩小到 25..75 (实际包围盒 50x50) */
function makeEditPen(): any {
  return {
    uuid: 'pen-edit',
    type: 'pen',
    value: {
      points: [
        { x: 25, y: 25 }, { x: 25, y: 25 }, { x: 75, y: 25 }, { x: 75, y:25 },
        { x: 75, y: 75 }, { x: 75, y: 75 }, { x: 25, y: 75 }, { x: 25, y: 75 },
        { x: 25, y: 25 },
      ],
      closePath: true,
      editMode: true,
    },
    x: 0, y: 0, w: 100, h: 100, rotation: 0, flipX: false, flipY: false,
  }
}

describe('编辑模式钢笔绑定前收尾 (修复绑定后变粗)', () => {
  beforeEach(() => { editModeFixedBounds.clear() })
  afterEach(() => { editModeFixedBounds.clear() })

  it('finalizePenEditMode: 归一化包围盒为点包围盒并退出编辑模式', () => {
    const pen = makeEditPen()
    editModeFixedBounds.set('pen-edit', { x: 0, y: 0, w: 100, h: 100 })

    const changed = finalizePenEditMode(pen)
    expect(changed).toBe(true)
    expect(pen.value.editMode).toBe(false)
    expect(editModeFixedBounds.has('pen-edit')).toBe(false)
    // 归一化后盒 == 点包围盒 → 绑定烘焙判定"无变换"跳过
    const bound = getBound(pen.value.points)
    expect(pen.x).toBeCloseTo(bound.x, 1)
    expect(pen.y).toBeCloseTo(bound.y, 1)
    expect(pen.w).toBeCloseTo(bound.w, 1)
    expect(pen.h).toBeCloseTo(bound.h, 1)
  })

  it('未收尾时绑定烘焙会把固定框误当变换重映射 (复现变粗)', () => {
    const pen = makeEditPen()
    // 旧行为: 不做 finalize 直接烘焙 (编辑模式未关, 盒仍是 100x100 固定框)
    const baked = bakeComponentTransformIntoPoints(pen.value.points, {
      x: pen.x, y: pen.y, w: pen.w, h: pen.h,
      rotation: pen.rotation, flipX: pen.flipX, flipY: pen.flipY,
    })
    expect(baked).not.toBeNull()
    // 烘焙后轮廓被放大到 100x100 框内 (原 50x50 → 变粗)
    const bound = getBound(baked!.points)
    expect(Math.abs(bound.w - 100)).toBeLessThan(1e-6)
    expect(Math.abs(bound.h - 100)).toBeLessThan(1e-6)
  })

  it('收尾后绑定烘焙跳过 (盒与点包围盒一致, 零变形)', () => {
    const pen = makeEditPen()
    editModeFixedBounds.set('pen-edit', { x: 0, y: 0, w: 100, h: 100 })
    finalizePenEditMode(pen)
    const baked = bakeComponentTransformIntoPoints(pen.value.points, {
      x: pen.x, y: pen.y, w: pen.w, h: pen.h,
      rotation: pen.rotation, flipX: pen.flipX, flipY: pen.flipY,
    })
    expect(baked).toBeNull() // 无有效变换 → 跳过, 轮廓不动
  })
})
