/**
 * 组件锁定保护: 锁定的组件拒绝一切修改 (仅 lock/visible 本身允许)。
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useGlyphStore } from '@/stores/glyph'
import { useCharacterStore } from '@/stores/character'

describe('组件锁定 (lock) 修改守卫', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('字形: 锁定组件拒绝移动/编辑, 允许解锁与显隐', () => {
    const store: any = useGlyphStore()
    const comp = { uuid: 'p1', type: 'pen', lock: true, visible: true, x: 0, y: 0, value: { points: [], editMode: false } }
    store.editingGlyph = { components: [comp], orderedList: [{ type: 'component', uuid: 'p1' }] }

    expect(store.modifyComponent('p1', { x: 100 })).toBe(false)
    expect(comp.x).toBe(0)
    expect(store.modifyComponent('p1', { value: { points: [{ x: 1, y: 1 }] } })).toBe(false)

    // 解锁与显隐允许
    expect(store.modifyComponent('p1', { lock: false })).toBe(true)
    expect(comp.lock).toBe(false)
    comp.lock = true
    expect(store.modifyComponent('p1', { visible: false })).toBe(true)
    expect(comp.visible).toBe(false)
  })

  it('字符: 锁定组件拒绝修改', () => {
    const store: any = useCharacterStore()
    const comp = { uuid: 'c1', type: 'pen', lock: true, x: 0, value: { points: [] } }
    store.editingCharacter = { components: [comp], orderedList: [{ type: 'component', uuid: 'c1' }] }

    expect(store.modifyComponent('c1', { x: 50 })).toBe(false)
    expect(comp.x).toBe(0)
    expect(store.modifyComponent('c1', { lock: false })).toBe(true)
    expect(comp.lock).toBe(false)
  })

  it('未锁定组件正常修改', () => {
    const store: any = useGlyphStore()
    const comp = { uuid: 'p2', type: 'pen', lock: false, x: 0, value: { points: [] } }
    store.editingGlyph = { components: [comp], orderedList: [{ type: 'component', uuid: 'p2' }] }
    expect(store.modifyComponent('p2', { x: 80 })).toBe(true)
    expect(comp.x).toBe(80)
  })
})
