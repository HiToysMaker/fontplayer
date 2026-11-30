import { describe, it, expect } from 'vitest'
import {
  createDefaultManufacturerEntries,
  ensureDefaultManufacturerEntries,
  type NameTableEntry,
} from '@/ui/dialogs/fontSettings/types'

describe('生产企业（nameID 8）默认条目', () => {
  it('缺失时补入中英默认条目', () => {
    const entries: NameTableEntry[] = []
    ensureDefaultManufacturerEntries(entries)
    expect(entries.filter((e) => e.nameID === 8)).toEqual([
      expect.objectContaining({ langID: 0x804, value: '字玩' }),
      expect.objectContaining({ langID: 0x409, value: 'fontplayer' }),
    ])
    // 幂等：再次调用不重复添加
    ensureDefaultManufacturerEntries(entries)
    expect(entries.filter((e) => e.nameID === 8).length).toBe(2)
  })

  it('已有条目（含用户修改值）不覆盖', () => {
    const custom: NameTableEntry = { nameID: 8, nameLabel: 'manufacturer', platformID: 3, encodingID: 1, langID: 0x804, value: '字玩科技', default: false }
    const entries: NameTableEntry[] = [custom]
    ensureDefaultManufacturerEntries(entries)
    expect(entries).toHaveLength(1)
    expect(entries[0]!.value).toBe('字玩科技')
    expect(entries[0]!.default).toBe(false)
  })

  it('默认条目工厂输出中英两条', () => {
    const list = createDefaultManufacturerEntries()
    expect(list).toHaveLength(2)
    expect(list[0]!.langID).toBe(0x804)
    expect(list[1]!.langID).toBe(0x409)
  })
})
