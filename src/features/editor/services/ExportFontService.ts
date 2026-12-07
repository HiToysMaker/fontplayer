import * as R from 'ramda'
import { unicodeToCode } from '@/utils/unicode'
import type { IFile, ICharacterFileLite, ICharacterFileMetadata, IFontSettings, IPenComponent } from '@/core/types'
import type { IContours, IContour } from '@/core/font/types'
import { ContourConverter } from '@/core/font/converter'
import { characterDataManager } from '@/core/storage/CharacterDataManager'
import { create, toArrayBuffer, type ICharacter } from '@/fontManager'
import { loaded, total } from '@/fontManager/utils/loading'
import { setTauriBuildBusy } from '@/utils/tauri-build-busy'
import { setProgressObserver } from '@/fontManager/utils/progress'
import { removeOverlapFromContours, pathToEditingPenComponents } from '@/features/editor/services/RemoveOverlapService'
import { isTauri } from '@/utils/env'

type ProjectStore = ReturnType<typeof import('@/stores/project').useProjectStore>

export type ExportFontContourStorage = 'glyf' | 'cff'

export interface ExportFontBuildOptions {
  contourStorage: ExportFontContourStorage
  removeOverlap: boolean
}

function defaultFontSettings(): IFontSettings {
  return {
    unitsPerEm: 1000,
    ascender: 800,
    descender: -200,
  }
}

export function resolveFontSettings(file: IFile): IFontSettings {
  return file.fontSettings
    ? {
        unitsPerEm: file.fontSettings.unitsPerEm ?? 1000,
        ascender: file.fontSettings.ascender ?? 800,
        descender: file.fontSettings.descender ?? -200,
        advanceWidth: file.fontSettings.advanceWidth,
        tables: file.fontSettings.tables,
      }
    : defaultFontSettings()
}

function normalizeContours(contours: IContours): IContours {
  if (!contours || contours.length === 0) return [[]]
  return contours
}

/**
 * 计算轮廓在 Y-up 字体坐标系中的有符号面积（鞋带公式）
 * 正值 = 逆时针（CCW），负值 = 顺时针（CW）
 */
function contourSignedArea(contour: IContours[number]): number {
  if (!contour || !contour.length) return 0
  let area = 0
  for (const seg of contour) {
    area += seg.start.x * seg.end.y - seg.end.x * seg.start.y
  }
  // 隐式闭合：最后一个 end → 第一个 start
  area += contour[contour.length - 1].end.x * contour[0].start.y -
          contour[0].start.x * contour[contour.length - 1].end.y
  return area / 2
}

/**
 * 反转轮廓方向（CW ↔ CCW），仅适用于 LINE 类型轮廓（矩形/椭圆）
 */
function reverseContour(contour: IContours[number]): IContours[number] {
  return contour.slice().reverse().map(seg => ({ ...seg, start: seg.end, end: seg.start }))
}

/**
 * 确保实心轮廓（矩形、椭圆）在字体坐标系中为逆时针（CCW，正面积），
 * 避免与钢笔/多边形轮廓叠加时产生意外镂空
 */
function ensureSolidContoursAreCCW(contours: IContours, solidFlags: boolean[]): IContours {
  return contours.map((contour, i) => {
    if (!solidFlags[i]) return contour
    const area = contourSignedArea(contour)
    // 面积 < 0 说明当前为 CW（顺时针），需要反转为 CCW
    return area < 0 ? reverseContour(contour) : contour
  })
}

function applyRemoveOverlap(contours: IContours): IContours {
  const nonEmpty = contours.filter((c) => c && c.length > 0)
  if (nonEmpty.length === 0) return normalizeContours(contours)

  const result = removeOverlapFromContours(nonEmpty)
  if (!result) return normalizeContours(contours)

  const { path, pathsToRemove } = result
  try {
    const pens = pathToEditingPenComponents(path)
    const out: IContours = []
    for (const p of pens) {
      const c = (p.value as IPenComponent).contour as IContour | undefined
      if (c?.length) out.push(c)
    }
    return out.length > 0 ? out : normalizeContours(contours)
  } finally {
    pathsToRemove.forEach((p) => p.remove())
    path.remove()
  }
}

/**
 * 导出换算的 advanceWidth：
 * - 导入字符（info.imported）：坐标按 metrics.advanceWidth 居中存放，须用同一值还原
 *   （formatPoints 的 (upm-advance)/2 项与导入时的居中项严格互逆）
 * - 工程自身字符：保持既有行为（advanceWidth = unitsPerEm，x 方向零居中）
 */
export function resolveContourAdvanceWidth(char: ICharacterFileLite, fs: IFontSettings): number {
  if (char.info?.imported === true) {
    return char.info?.metrics?.advanceWidth ?? fs.unitsPerEm
  }
  return fs.unitsPerEm
}

export function contoursForCharacterFile(
  char: ICharacterFileLite,
  file: IFile,
  fs: IFontSettings,
  removeOverlap: boolean
): IContours {
  const components = ContourConverter.getComponentsForCharacter(char)
  // 非破坏式布局变换：与字符编辑器/列表预览一致，从 info.gridSettings 构建布局数据并在轮廓计算时应用
  const gs = char.info?.gridSettings
  const layoutGrid =
    gs?.initialGrid && gs?.currentGrid
      ? {
          initialGrid: gs.initialGrid,
          currentGrid: gs.currentGrid,
          gridEditTarget: 'currentGrid' as const,
        }
      : undefined
  const solidFlags: boolean[] = []
  let contours = ContourConverter.componentsToContours(
    components,
    {
      unitsPerEm: fs.unitsPerEm,
      descender: fs.descender,
      advanceWidth: resolveContourAdvanceWidth(char, fs),
      preview: false,
      forceUpdate: true,
      grid: layoutGrid,
      useSkeletonGrid: char.info?.useSkeletonGrid ?? false,
    },
    { x: 0, y: 0 },
    solidFlags
  )

  // 确保矩形/椭圆（solid）轮廓在字体坐标系中为逆时针（CCW），保证导出时填充正确
  contours = ensureSolidContoursAreCCW(contours, solidFlags)

  if (removeOverlap) {
    contours = applyRemoveOverlap(contours)
  } else {
    contours = normalizeContours(contours)
  }
  return contours
}

/** 导出/可变字体：从 IDB 或当前编辑态加载字符 lite（供 ExportVarFontService 复用） */
export async function loadCharacterLiteForExport(
  file: IFile,
  metaUuid: string,
  editingUUID: string,
  editing: ICharacterFileLite | null
): Promise<ICharacterFileLite | null> {
  if (editingUUID === metaUuid && editing) {
    return R.clone(editing) as ICharacterFileLite
  }
  return characterDataManager.loadCharacter(file.uuid, metaUuid)
}

export type ExportFontMessageApi = { success: (s: string) => void; error: (s: string) => void; warning: (s: string) => void }

/**
 * 构建 OTF 二进制(带 Tauri 忙标志: 构建期间白屏恢复的存活检测不 reload)
 */
export async function buildExportFontBuffer(
  file: IFile,
  ctx: {
    editingCharacterUUID: string
    editingCharacter: ICharacterFileLite | null
    onProgress?: (done: number, total: number) => void
    onGenerating?: () => void
    /** 每个字符重活（脚本执行/轮廓计算）开始前回调，供 UI 显示「正在处理字符「X」」 */
    onCharStart?: (text: string) => void
    /** 封装期进度（CFF/表组装等）：done/total 为 fontManager 内部计数，调用方按阶段重置展示 */
    onAssembling?: (done: number, total: number) => void
  },
  options: ExportFontBuildOptions
): Promise<ArrayBuffer> {
  await setTauriBuildBusy(true)
  try {
    return await buildExportFontBufferInner(file, ctx, options)
  } finally {
    await setTauriBuildBusy(false)
  }
}

async function buildExportFontBufferInner(
  file: IFile,
  ctx: {
    editingCharacterUUID: string
    editingCharacter: ICharacterFileLite | null
    onProgress?: (done: number, total: number) => void
    onGenerating?: () => void
    /** 每个字符重活（脚本执行/轮廓计算）开始前回调，供 UI 显示「正在处理字符「X」」 */
    onCharStart?: (text: string) => void
    /** 封装期进度（CFF/表组装等）：done/total 为 fontManager 内部计数，调用方按阶段重置展示 */
    onAssembling?: (done: number, total: number) => void
  },
  options: ExportFontBuildOptions
): Promise<ArrayBuffer> {
  const fs = resolveFontSettings(file)
  const { unitsPerEm, ascender, descender } = fs
  const list = file.characterList
  const totalSteps = list.length
  let notdefMeta: (typeof list)[0] | null = null
  for (const meta of list) {
    if (meta.character.text === '.notdef') {
      notdefMeta = meta
      break
    }
  }

  const fontChars: ICharacter[] = []

  if (notdefMeta) {
    const ch = await loadCharacterLiteForExport(
      file,
      notdefMeta.uuid,
      ctx.editingCharacterUUID,
      ctx.editingCharacter
    )
    let contours: IContours = [[]]
    if (ch) {
      contours = contoursForCharacterFile(ch, file, fs, options.removeOverlap)
    }
    const ndMetrics = ch?.info?.metrics
    // file.width/height 缺失时回退 unitsPerEm，避免 Math.max(undefined, undefined) 产生 NaN 导致字库无效
    const defaultAdvanceWidth = Math.max(file.width ?? unitsPerEm, file.height ?? unitsPerEm)
    fontChars.push({
      unicode: 0,
      name: '.notdef',
      contours: contours as ICharacter['contours'],
      contourNum: contours.length,
      advanceWidth: ndMetrics?.advanceWidth ?? defaultAdvanceWidth,
      leftSideBearing: ndMetrics?.lsb ?? 0,
    })
  } else {
    fontChars.push({
      unicode: 0,
      name: '.notdef',
      contours: [[]],
      contourNum: 0,
      advanceWidth: Math.max(file.width ?? unitsPerEm, file.height ?? unitsPerEm),
      leftSideBearing: 0,
    })
  }

  let containSpace = false
  let idx = 0
  for (const meta of list) {
    ctx.onProgress?.(idx + 1, totalSteps)
    idx++
    // 让出主线程：逐字符的脚本执行/轮廓计算是长同步任务，不让步进度条不会重绘。
    // 注意必须用 setTimeout（宏任务）而非 requestAnimationFrame：应用/排版预览在
    // 独立窗口中，后台或未聚焦时 rAF 会被浏览器节流到几乎不触发，让步全部失效
    await new Promise((resolve) => setTimeout(resolve, 0))

    if (meta.character.text === '.notdef') continue

    ctx.onCharStart?.(meta.character.text)
    const ch = await loadCharacterLiteForExport(
      file,
      meta.uuid,
      ctx.editingCharacterUUID,
      ctx.editingCharacter
    )
    if (!ch) continue

    const contours = contoursForCharacterFile(ch, file, fs, options.removeOverlap)
    const { text, unicode } = meta.character
    const uc = unicodeToCode(unicode)

    fontChars.push({
      name: text,
      unicode: uc,
      advanceWidth: ch.info?.metrics?.advanceWidth ?? unitsPerEm,
      leftSideBearing: ch.info?.metrics?.lsb,
      contours: contours as ICharacter['contours'],
      contourNum: contours.length,
    })

    if (text === ' ') containSpace = true
  }

  if (!containSpace) {
    fontChars.push({
      name: ' ',
      unicode: 0x20,
      advanceWidth: unitsPerEm,
      leftSideBearing: 0,
      contours: [[]],
      contourNum: 0,
    })
  }

  fontChars.sort((a, b) => a.unicode - b.unicode)

  ctx.onGenerating?.()

  // 封装期进度桥接：fontManager 内部已有 loaded/total 计数与让步点，
  // 通过观察者转发给调用方（进度条从封装期 0 重新走，不再停在 100%）
  if (ctx.onAssembling) {
    loaded.value = 0
    total.value = 0
    setProgressObserver((done, totalDone) => {
      ctx.onAssembling?.(done, totalDone)
    })
  }
  try {
    const font = await create(fontChars, {
      familyName: file.name,
      styleName: 'Regular',
      unitsPerEm,
      ascender,
      descender,
      tables: file.fontSettings?.tables ?? null,
      contourStorage: options.contourStorage,
    })

    return (await toArrayBuffer(font)) as ArrayBuffer
  } finally {
    setProgressObserver(null)
  }
}

async function resolveTauriSavePath(defaultName: string): Promise<string | null> {
  const { save } = await import('@tauri-apps/plugin-dialog')
  const path = await save({
    defaultPath: defaultName,
    filters: [{ name: 'OpenType', extensions: ['otf'] }],
  })
  if (path == null) return null
  return typeof path === 'string' ? path : (path as { path: string }).path
}

function downloadBuffer(buffer: ArrayBuffer, filename: string) {
  const blob = new Blob([buffer], { type: 'font/otf' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

export async function exportFontLibrary(params: {
  file: IFile
  editingCharacterUUID: string
  editingCharacter: ICharacterFileLite | null
  options: ExportFontBuildOptions
  message: ExportFontMessageApi
  t: (k: string) => string
  projectStore: ProjectStore
}): Promise<boolean> {
  const { file, editingCharacterUUID, editingCharacter, options, message, t, projectStore } = params
  const defaultFileName = `${file.name}.otf`

  // 先让用户选择保存路径（Tauri）：取消则直接返回，不再浪费构建时间
  let filePath: string | null = null
  if (isTauri()) {
    filePath = await resolveTauriSavePath(defaultFileName)
    if (!filePath) {
      message.warning(t('dialogs.exportFontDialog.cancelled'))
      return false
    }
  }

  projectStore.loading = true
  projectStore.loadingTotal = file.characterList.length
  projectStore.loadingProgress = 0
  projectStore.loadingMessage = t('dialogs.exportFontDialog.exportingProgress')

  try {
    const buffer = await buildExportFontBuffer(
      file,
      {
        editingCharacterUUID,
        editingCharacter,
        onProgress: (done, total) => {
          projectStore.loadingProgress = done
          projectStore.loadingTotal = total
        },
        onGenerating: () => {
          projectStore.loadingMessage = t('dialogs.exportFontDialog.generating')
        },
        onAssembling: (done, total) => {
          projectStore.loadingProgress = done
          projectStore.loadingTotal = total
        },
      },
      options
    )

    if (isTauri()) {
      const { writeFile } = await import('@tauri-apps/plugin-fs')
      await writeFile(filePath!, new Uint8Array(buffer))
    } else {
      downloadBuffer(buffer, defaultFileName)
    }

    message.success(t('dialogs.exportFontDialog.exportSuccess'))
    return true
  } catch (e) {
    console.error('export font failed', e)
    message.error(t('dialogs.exportFontDialog.exportFailed'))
    return false
  } finally {
    projectStore.loading = false
    projectStore.loadingProgress = 0
    projectStore.loadingTotal = 0
    projectStore.loadingMessage = ''
  }
}

/**
 * 预览专用：为单个字符构建 OTF ArrayBuffer（信息面板「预览」使用）。
 * - 复用 buildExportFontBuffer 的完整管线，与最终导出的字库效果一致
 * - characterList 仅含目标字符（.notdef/空格由 buildExportFontBuffer 自动补齐）
 * - familyName 用 ASCII 合成名，避免中文名每次构建触发拼音转换开销
 * - 构建期间临时静音 console.log（fontManager 内部大量日志，Tauri webview 输出慢）
 * - 纯内存操作，无磁盘/Tauri 依赖，web 端同样可用
 */
export async function buildCharacterPreviewFontBuffer(
  file: IFile,
  meta: ICharacterFileMetadata,
  editingCharacter: ICharacterFileLite | null,
  removeOverlap: boolean,
): Promise<ArrayBuffer> {
  const unicodeRaw = meta.character?.unicode ?? ''
  const unicode = parseInt(unicodeRaw.replace(/^U\+/i, ''), 16)
  if (!unicodeRaw || Number.isNaN(unicode)) {
    throw new Error('Character has no valid unicode')
  }

  const previewFile: IFile = {
    ...file,
    name: 'FPPreview',
    characterList: [meta],
  }

  const originalLog = console.log
  console.log = () => { /* 静音 fontManager 构建日志 */ }
  try {
    return await buildExportFontBuffer(
      previewFile,
      {
        editingCharacterUUID: meta.uuid,
        editingCharacter,
      },
      {
        contourStorage: 'cff',
        removeOverlap,
      },
    )
  } finally {
    console.log = originalLog
  }
}

/** Tauri 原生菜单：默认 cff、不去重叠，直接弹出保存路径后导出 */
export async function exportFontLibraryNativeDefaults(params: {
  file: IFile
  editingCharacterUUID: string
  editingCharacter: ICharacterFileLite | null
  message: ExportFontMessageApi
  t: (k: string) => string
  projectStore: ProjectStore
}): Promise<boolean> {
  return exportFontLibrary({
    ...params,
    options: { contourStorage: 'cff', removeOverlap: false },
  })
}
