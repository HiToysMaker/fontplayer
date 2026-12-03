import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createEditHandlers } from '@/features/editor/menus/editHandlers'

vi.mock('@/features/editor/actions/editActions', () => ({
  doCut: vi.fn(),
  doCopy: vi.fn(),
  doPaste: vi.fn(),
  doDelete: vi.fn(),
}))

import { doCut, doCopy, doPaste, doDelete } from '@/features/editor/actions/editActions'

describe('createEditHandlers', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('wires cut/copy/paste/delete to editActions', () => {
    const handlers = createEditHandlers({ message: { info: vi.fn() }, t: (k: string) => k } as any)
    handlers.cut()
    handlers.copy()
    handlers.paste()
    handlers.delete()
    expect(doCut).toHaveBeenCalledTimes(1)
    expect(doCopy).toHaveBeenCalledTimes(1)
    expect(doPaste).toHaveBeenCalledTimes(1)
    expect(doDelete).toHaveBeenCalledTimes(1)
  })

  it('undo/redo 点击弹提示 (暂不支持)', () => {
    const message = { info: vi.fn() }
    const handlers = createEditHandlers({ message, t: (k: string) => k } as any)
    handlers.undo()
    handlers.redo()
    expect(message.info).toHaveBeenCalledTimes(2)
    expect(message.info).toHaveBeenCalledWith('menus.edit.unsupported')
  })
})
