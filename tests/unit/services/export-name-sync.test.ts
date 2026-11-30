import { describe, it, expect } from 'vitest'
import { create } from '@/fontManager'

/**
 * 回归测试：导出的 name 表关键字段（nameID 1/3/4/6）必须由工程名自动生成，
 * 不依赖 name 表中的历史值（旧拼音残留 / 手工编辑的乱码值都不应进入导出字库）。
 * 背景：历史工程从「字玩标准黑体」改名而来，name 表里残留 ZIWANBIAOZHUNHEITI，
 * 且出现过乱码英文名（字WANSHI验HEITI）被原样写入导出字库的问题。
 */

/** 模拟带历史残留与乱码的 name 表条目 */
function makeDirtyNameEntries() {
  return [
    { nameID: 1, nameLabel: 'fontFamily', platformID: 3, encodingID: 1, langID: 0x804, value: '字玩实验黑体', default: true },
    // 乱码英文记录（历史 bug 产物），导出时必须被拼音名覆盖
    { nameID: 1, nameLabel: 'fontFamily', platformID: 3, encodingID: 1, langID: 0x409, value: '字WANSHI验HEITI', default: false },
    { nameID: 2, nameLabel: 'fontSubfamily', platformID: 3, encodingID: 1, langID: 0x804, value: '常规体', default: true },
    { nameID: 2, nameLabel: 'fontSubfamily', platformID: 3, encodingID: 1, langID: 0x409, value: 'Regular', default: true },
    { nameID: 4, nameLabel: 'fullName', platformID: 3, encodingID: 1, langID: 0x804, value: '字玩实验黑体 常规体', default: true },
    { nameID: 4, nameLabel: 'fullName', platformID: 3, encodingID: 1, langID: 0x409, value: 'ZIWANSHIYANHEITI Regular', default: true },
    { nameID: 5, nameLabel: 'version', platformID: 3, encodingID: 1, langID: 0x804, value: 'Version 1.0', default: true },
    { nameID: 5, nameLabel: 'version', platformID: 3, encodingID: 1, langID: 0x409, value: 'Version 1.0', default: true },
    // 旧工程名拼音残留，导出时必须跟随当前工程名
    { nameID: 3, nameLabel: 'uniqueID', platformID: 3, encodingID: 1, langID: 0x804, value: 'ZIWANBIAOZHUNHEITI Regular', default: true },
    { nameID: 3, nameLabel: 'uniqueID', platformID: 3, encodingID: 1, langID: 0x409, value: 'ZIWANBIAOZHUNHEITI Regular', default: true },
    // 含中文的 PostScript 名（非法），导出时必须被净化
    { nameID: 6, nameLabel: 'postScriptName', platformID: 3, encodingID: 1, langID: 0x804, value: '字WANSHI验HEITI-Regular', default: false },
    { nameID: 6, nameLabel: 'postScriptName', platformID: 3, encodingID: 1, langID: 0x409, value: '字WANSHI验HEITI-Regular', default: false },
    // 用户自定义条目（生产企业）不受自动生成影响
    { nameID: 8, nameLabel: 'manufacturer', platformID: 3, encodingID: 1, langID: 0x804, value: '字玩科技', default: false },
  ]
}

async function buildNameRecords(nameEntries: any[]) {
  const chars = [
    { unicode: 0x4e00, name: '一', contours: [[{ start: { x: 100, y: 300 }, end: { x: 900, y: 300 }, type: 'line' }]], contourNum: 1, advanceWidth: 1000 },
  ] as any
  const font = await create(chars, {
    familyName: '字玩实验黑体',
    styleName: 'Regular',
    unitsPerEm: 1000,
    ascender: 800,
    descender: -200,
    tables: { name: nameEntries },
    contourStorage: 'cff',
  } as any)
  const nameTable = (font as any).tables?.find?.((t: any) => t.name === 'name')?.table ?? (font as any).tables?.name
  const pool = nameTable?.stringPool ?? []
  const out = new Map<string, string>()
  for (const r of nameTable?.nameRecord ?? []) {
    const bytes = pool.slice(r.stringOffset, r.stringOffset + r.length)
    let s = ''
    for (let i = 0; i + 1 < bytes.length; i += 2) s += String.fromCharCode((bytes[i] << 8) | bytes[i + 1])
    out.set(`${r.nameID}:${r.languageID}`, s)
  }
  return out
}

describe('export name sync（name 表自动生成）', () => {
  it('nameID 1/3/4/6 由工程名自动生成，覆盖乱码与旧残留；自定义条目保留', async () => {
    const rec = await buildNameRecords(makeDirtyNameEntries())
    // 乱码英文族名被覆盖为拼音
    expect(rec.get('1:1033')).toBe('ZIWANSHIYANHEITI')
    expect(rec.get('1:2052')).toBe('字玩实验黑体')
    // 旧 uniqueID 残留被覆盖
    expect(rec.get('3:1033')).toBe('ZIWANSHIYANHEITI Regular')
    expect(rec.get('3:2052')).toBe('字玩实验黑体 常规体')
    // fullName 正确
    expect(rec.get('4:1033')).toBe('ZIWANSHIYANHEITI Regular')
    expect(rec.get('4:2052')).toBe('字玩实验黑体 常规体')
    // PostScript 名 ASCII 净化
    expect(rec.get('6:1033')).toBe('ZIWANSHIYANHEITI-Regular')
    expect(rec.get('6:2052')).toBe('ZIWANSHIYANHEITI-Regular')
    // 用户自定义的 manufacturer 保留，且不追加默认条目
    expect(rec.get('8:2052')).toBe('字玩科技')
    expect(rec.has('8:1033')).toBe(false)
  })

  it('干净条目导出结果与预期一致（不引入新乱码）', async () => {
    const clean = [
      { nameID: 1, nameLabel: 'fontFamily', platformID: 3, encodingID: 1, langID: 0x804, value: '字玩实验黑体', default: true },
      { nameID: 1, nameLabel: 'fontFamily', platformID: 3, encodingID: 1, langID: 0x409, value: 'ZIWANSHIYANHEITI', default: true },
      { nameID: 2, nameLabel: 'fontSubfamily', platformID: 3, encodingID: 1, langID: 0x804, value: '常规体', default: true },
      { nameID: 2, nameLabel: 'fontSubfamily', platformID: 3, encodingID: 1, langID: 0x409, value: 'Regular', default: true },
      { nameID: 4, nameLabel: 'fullName', platformID: 3, encodingID: 1, langID: 0x804, value: '字玩实验黑体 常规体', default: true },
      { nameID: 4, nameLabel: 'fullName', platformID: 3, encodingID: 1, langID: 0x409, value: 'ZIWANSHIYANHEITI Regular', default: true },
      { nameID: 5, nameLabel: 'version', platformID: 3, encodingID: 1, langID: 0x804, value: 'Version 1.0', default: true },
      { nameID: 5, nameLabel: 'version', platformID: 3, encodingID: 1, langID: 0x409, value: 'Version 1.0', default: true },
      { nameID: 6, nameLabel: 'postScriptName', platformID: 3, encodingID: 1, langID: 0x804, value: 'ZIWANSHIYANHEITI-Regular', default: true },
      { nameID: 6, nameLabel: 'postScriptName', platformID: 3, encodingID: 1, langID: 0x409, value: 'ZIWANSHIYANHEITI-Regular', default: true },
    ]
    const rec = await buildNameRecords(clean)
    expect(rec.get('1:1033')).toBe('ZIWANSHIYANHEITI')
    expect(rec.get('6:1033')).toBe('ZIWANSHIYANHEITI-Regular')
    // 缺省 uniqueID 时由 fullName 兜底生成
    expect(rec.get('3:1033')).toBe('ZIWANSHIYANHEITI Regular')
    // 生产企业缺失时自动补入默认（中英）
    expect(rec.get('8:2052')).toBe('字玩')
    expect(rec.get('8:1033')).toBe('fontplayer')
  })
})
