import { describe, it, expect } from 'vitest'
import {
  findClipsReferencingComponents,
  pruneComponentsFromClips,
  getStaleParams,
  findMicroInteractionsReferencingClip,
} from '@/features/animation/animationIntegrity'
import type { IAnimationClip, ICharacterFileLite, IMicroInteraction } from '@/core/types'

function makeClip(id: string, keyframes: IAnimationClip['keyframes']): IAnimationClip {
  return { id, name: id, keyframes, fps: 30, createdAt: 0, updatedAt: 0 }
}

function makeChar(components: Array<{ uuid: string; paramUuid?: string; value?: number; paramName?: string; name?: string }>): ICharacterFileLite {
  return {
    uuid: 'c1',
    type: 'text',
    character: { uuid: 'ch1', text: '天', unicode: 'U+5929' },
    components: components.map((c) => ({
      uuid: c.uuid,
      type: 'glyph',
      name: c.name ?? 'g',
      lock: false,
      visible: true,
      x: 0,
      y: 0,
      w: 1,
      h: 1,
      rotation: 0,
      flipX: false,
      flipY: false,
      usedInCharacter: true,
      value: {
        uuid: `g-${c.uuid}`,
        name: c.name ?? 'g',
        parameters: c.paramUuid
          ? [{ uuid: c.paramUuid, name: c.paramName ?? 'p', type: 0, value: c.value ?? 0, min: -1000, max: 1000 }]
          : [],
      },
    })),
    groups: [],
    orderedList: [],
    parameters: [],
  } as unknown as ICharacterFileLite
}

describe('animationIntegrity', () => {
  it('找出引用组件的动效', () => {
    const clipA = makeClip('A', [{ id: 'k0', time: 0, hidden: false, params: { comp1: { p1: 10 } } }])
    const clipB = makeClip('B', [{ id: 'k0', time: 0, hidden: false, params: { comp2: { p1: 10 } } }])
    const hit = findClipsReferencingComponents([clipA, clipB], ['comp1'])
    expect(hit.map((c) => c.id)).toEqual(['A'])
  })

  it('清除引用并标记全空动效失效', () => {
    const char = makeChar([
      { uuid: 'comp1', paramUuid: 'p1', value: 10, name: '横' },
      { uuid: 'comp2' },
    ])
    const clipA = makeClip('A', [
      { id: 'k0', time: 0, hidden: false, params: { comp1: { p1: 10 } }, positions: { comp1: { x: 1, y: 2 } }, hiddenComponents: ['comp1'] },
    ])
    const clipB = makeClip('B', [{ id: 'k0', time: 0, hidden: false, params: { comp1: { p1: 5 }, comp2: { p1: 1 } } }])
    char.animations = [clipA, clipB]
    pruneComponentsFromClips(char, ['comp1'])
    // A 已无任何现存组件引用 → invalid
    expect(clipA.invalid).toBe(true)
    expect(clipA.keyframes[0]!.params).toEqual({})
    expect(clipA.keyframes[0]!.hiddenComponents).toEqual([])
    // B 仍引用 comp2 → 不失效
    expect(clipB.invalid).toBeUndefined()
    expect(clipB.keyframes[0]!.params).toEqual({ comp2: { p1: 1 } })
  })

  it('参数过期检测：最终关键帧存储值 ≠ 字符当前值', () => {
    const char = makeChar([{ uuid: 'comp1', paramUuid: 'p1', value: 99, name: '横' }])
    const clip = makeClip('A', [{ id: 'k0', time: 0, hidden: false, params: { comp1: { p1: 10 } } }])
    const stale = getStaleParams(clip, char)
    expect(stale).toEqual(['横::p'])
    const clip2 = makeClip('A2', [{ id: 'k0', time: 0, hidden: false, params: { comp1: { p1: 99 } } }])
    expect(getStaleParams(clip2, char)).toEqual([])
  })

  it('找出引用动效的微交互', () => {
    const micros: IMicroInteraction[] = [
      {
        id: 'm1',
        name: '悬停',
        states: [{ id: 's1', name: '静态', segmentId: 'clipA', loop: false, position: { x: 0, y: 0 } }],
        inputs: [],
        transitions: [],
      },
    ]
    expect(findMicroInteractionsReferencingClip(micros, 'clipA').map((m) => m.id)).toEqual(['m1'])
    expect(findMicroInteractionsReferencingClip(micros, 'clipB')).toEqual([])
  })
})
