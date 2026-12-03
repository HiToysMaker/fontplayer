import { describe, it, expect } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useProjectStore } from '@/stores/project'
import { useCharacterStore } from '@/stores/character'
import { useFaceBoxStore } from '@/features/faceBox/faceBoxStore'
import type { IFile } from '@/core/types'

function makeFile(): IFile {
  return {
    uuid: 'f1',
    name: 'test',
    width: 1000,
    height: 1000,
    saved: false,
    iconsCount: 0,
    characterList: [],
  }
}

describe('faceBoxStore', () => {
  it('作用于全部字符时开关/边距写入 file.faceBox 并更新渲染签名', () => {
    setActivePinia(createPinia())
    const projectStore = useProjectStore()
    const faceBoxStore = useFaceBoxStore()

    projectStore.addFile(makeFile())
    projectStore.selectFile('f1')

    expect(faceBoxStore.effective.enabled).toBe(false)

    faceBoxStore.setApplyToAll(true)
    faceBoxStore.setEnabled(true)
    expect(faceBoxStore.effective.enabled).toBe(true)
    expect(faceBoxStore.renderSignature).toBe('true|50')
    expect(projectStore.selectedFile?.faceBox).toMatchObject({ applyToAll: true, enabled: true, margin: 50 })

    faceBoxStore.setMargin(100)
    expect(faceBoxStore.renderSignature).toBe('true|100')
    expect(projectStore.selectedFile?.faceBox?.margin).toBe(100)

    faceBoxStore.setEnabled(false)
    expect(faceBoxStore.renderSignature).toBe('false|100')
  })

  it('作用于当前字符时按 editingCharacter.uuid 写入 perChar 并更新渲染签名', () => {
    setActivePinia(createPinia())
    const projectStore = useProjectStore()
    const characterStore = useCharacterStore()
    const faceBoxStore = useFaceBoxStore()

    projectStore.addFile(makeFile())
    projectStore.selectFile('f1')
    characterStore.editingCharacter = {
      uuid: 'c1',
      type: 'text',
      character: { uuid: 'ch1', text: '一', unicode: 'U+4E00' },
    } as any

    expect(faceBoxStore.effective.enabled).toBe(false)

    faceBoxStore.setEnabled(true)
    expect(faceBoxStore.effective.enabled).toBe(true)
    expect(faceBoxStore.renderSignature).toBe('true|50')
    expect(faceBoxStore.effectiveConfigFor('c1')).toEqual({ enabled: true, margin: 50 })
    // 其他字符不生效
    expect(faceBoxStore.effectiveConfigFor('c2')).toEqual({ enabled: false, margin: 50 })
    expect(projectStore.selectedFile?.faceBox?.perChar?.['c1']).toEqual({ enabled: true, margin: 50 })
  })
})
