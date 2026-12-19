/**
 * 工程文件加载器
 * 负责加载和解析工程文件，支持7000+字符的大型工程
 */

import type {
  IFile,
  ICharacterFileLite,
  ICharacterFileMetadata,
  IComponent,
  ICustomGlyph,
  IFontSettings,
} from '@/core/types'
import { indexedDBManager, IndexedDBManager } from '@/core/storage/IndexedDBManager'
import { characterDataManager } from '@/core/storage/CharacterDataManager'
import { CanvasManager } from '@/core/canvas/CanvasManager'
import { useProjectStore } from '@/stores/project'
import { clearProjectApplicationCaches } from '@/features/applications/applicationStorage'
import { i18n } from '@/i18n'
import { clearTypesettingContentCache } from '@/features/typesettingPreview/typesettingPreviewBridge'
import { projectMigrator, ProjectMigrator } from './ProjectMigrator'
import { instanceManager } from '@/core/instance/InstanceManager'
import { CustomGlyph } from '@/core/instance/CustomGlyph'
import { executeGlyphScript, setGlyphScriptLookupExtras } from '@/core/script/ScriptExecutor'
import { ContourConverter } from '@/core/font/converter'
import {
  buildDecompositionForOpenedProjectCharacters,
  loadDecompositionData,
  mergeProjectStrokeGlyphsWithTemplatePack,
  replaceTemplateComponentsForOpenedProject,
  tryEnsureDecompositionLookup,
} from '@/features/decomposition/processing'
import { isTauri } from '@/utils/env'
import { decompressCharacterAt, parseFpzBuffer, type DecodedFpz } from '@/features/editor/services/compressedTemplate/fpzFormat'
import { decompressGlyphBundleIfPresent, parseFpBufferSafe } from '@/features/editor/services/projectArchive/fpProjectFormat'
import { hydrateGlyphComponentEnumOptionsFromLibrary } from '@/features/editor/services/glyphParameterHydration'
import {
  replaceGlyphScript_private_v1,
  replaceGlyphScript_templates2,
  replaceCharacterComponentsGlyphScriptRefs_private_v1,
  buildStrokeGlyphNameToUuid,
  addDianGlyphParams_private_v1,
  fixDaoZhiJiaoPieJianTouOptionValue_private_v1,
  widenShiYanGlyphNumberParamBoundsInCharacterComponents,
  syncShiYanCharacterComponentParamsToLatest_private_v1,
  syncShiYanGlyphParamsToLatest_private_v1,
  widenAiTestNumberParamBoundsInCharacterComponents,
  widenAiTestNumberParamBoundsInGlyphDefinitions,
  expandShiYanGlyphEnumOptionsInCharacterComponents,
  expandShiYanGlyphEnumOptionsForGlyphs,
  renameTestStrokeTemplateToShiYan,
  renameShiYanStyleInCharacterComponents,
  dedupAllParameterOptions,
  dedupCharacterComponentOptions,
  migrateHengZheWanGouParamsInGlyphDefinitions_private_v1,
  migrateHengZheWanGouParamsInCharacterComponents_private_v1,
} from '@/features/temporaryScripts/fileProcessing'
import { addMissingShiYanStrokes } from '@/features/temporaryScripts/addMissingShiYanStrokes'
import { mergeShiYanStrokePairsInCharacter } from '@/features/temporaryScripts/shiYanStrokePairMerge'
import { ensureAsciiGlyphsLoaded, introduceAsciiGlyphComponentForCharacter, type AsciiGlyphLookup } from '@/features/temporaryScripts/addAsciiGlyphs'

/** 带此 tag 的工程在加载完成后会为字符列表补全部件分解数据（高级编辑「脚本」Tab 亦仅在此 tag 下显示）。
 *  常量定义在 templates/config/restrict.ts（约束规则共享配置），此处仅转发保持既有导入路径。 */
import { DEFAULT_TEMPLATE_PROJECT_TAG, applyRestrictOverrideToComponentTree } from '@/templates/config/restrict'
export { DEFAULT_TEMPLATE_PROJECT_TAG }

/** 带此 tag 的工程加载完成后同样补全部件分解数据，用于 AI 功能测试场景 */
export const AI_FEATURE_TEST_TAG = 'AI功能测试'

/** 需要补全部件分解数据的 tag 集合 */
const DECOMPOSITION_TAGS = new Set([DEFAULT_TEMPLATE_PROJECT_TAG, AI_FEATURE_TEST_TAG])

/** 临时代码：打开 .fp 时对此 tag 同步 `public/templates/private/v1` 笔画脚本（与 loadProject 内 replaceGlyphScript 注释块同类，后续可整段注释） */
// const TEMP_FP_SHIYAN_CUSTOM1_SCRIPT_TAG = '字玩实验黑体'

export interface LoadProgress {
  loaded: number
  total: number
  message: string
}

export class ProjectLoader {
  private onProgress?: (progress: LoadProgress) => void

  /**
   * 获取 projectStore（延迟获取，避免在模块加载时调用）
   */
  private get projectStore() {
    return useProjectStore()
  }

  /**
   * 设置进度回调
   */
  setProgressCallback(callback: (progress: LoadProgress) => void) {
    this.onProgress = callback
  }

  /** 部分工程 tag 只在根上，补到 file.tag，供字符处理与实验黑体临时脚本判断 */
  private normalizeProjectTagOnFile(data: any): void {
    const f = data?.file
    if (!f || typeof f !== 'object') return
    if (typeof f.tag === 'string') return
    const rt = data?.tag
    if (typeof rt === 'string') f.tag = rt
  }

  /**
   * 打开工程前的初始化清理：旧字符 IDB 记录 + 渲染缓存（内存 + IDB）。
   * 此阶段在 loadingTotal 设置之前执行，可能耗时（数千条记录删除，此前只有无百分比 spinner），
   * 因此先统计两段清理的记录总数作为进度总量，删除过程中按记录数上报百分比进度。
   */
  private async clearStaleDataForOpen(fileUuid: string): Promise<void> {
    const charTotal = await characterDataManager.countFileCharacters(fileUuid)
    // 预览渲染缓存按字符 uuid 键控（不区分工程），模板派生工程共享字符 uuid
    // 会恢复出其它工程的旧预览；打开工程时整体清空（内存 + IDB），列表重算
    const cacheTotal = await CanvasManager.countCachedRecords()
    // 跨工程清理也要计入进度，否则进度条走完后还会卡在「清其它工程/轮廓缓存」上
    const previewTotal = await indexedDBManager.countByPrefix('preview_')
    const contourTotal = await indexedDBManager.countByPrefix('contour_')
    // 其它工程的字符数据 = 全部 character_* 减去当前工程（两者都是 O(1) 索引计数，避免全量游标扫描）
    const allCharTotal = await indexedDBManager.countByPrefix('character_')
    const otherCharTotal = Math.max(0, allCharTotal - charTotal)
    const initTotal = charTotal + cacheTotal + previewTotal + contourTotal + otherCharTotal
    if (initTotal > 0) {
      const store = this.projectStore
      store.loadingTotal = initTotal
      store.loadingProgress = 0
    }
    const t = i18n.global.t
    let done = 0
    await characterDataManager.clearFileCharacters(fileUuid, (d, total) => {
      if (initTotal > 0 && total > 0) {
        this.updateProgress(done + d, t('panels.loading.clearingCache', { done: d, total }))
      }
    })
    done += charTotal
    await CanvasManager.clearAllCaches((d, total) => {
      if (initTotal > 0 && total > 0) {
        this.updateProgress(done + d, t('panels.loading.clearingCache', { done: d, total }))
      }
    })
    done += cacheTotal
    // 清理跨工程遗留数据：
    // 1. 轮廓/预览缓存（preview_/contour_）按字符 uuid 键控、不区分工程，模板派生工程共享 uuid，
    //    会错恢复出其它工程的旧预览，打开工程时整体清空；
    // 2. 其它工程的字符数据（character_<otherFileUUID>_*），避免多工程编辑时 IndexedDB 无限增长。
    await indexedDBManager.removeByPrefix('preview_', (d, total) => {
      if (initTotal > 0 && total > 0) {
        this.updateProgress(done + d, t('panels.loading.clearingCache', { done: d, total }))
      }
    })
    done += previewTotal
    await indexedDBManager.removeByPrefix('contour_', (d, total) => {
      if (initTotal > 0 && total > 0) {
        this.updateProgress(done + d, t('panels.loading.clearingCache', { done: d, total }))
      }
    })
    done += contourTotal
    await indexedDBManager.removeByPrefixExcept('character_', `character_${fileUuid}_`, (d, total) => {
      if (initTotal > 0 && total > 0) {
        this.updateProgress(done + d, t('panels.loading.clearingCache', { done: d, total }))
      }
    })
    done += otherCharTotal
    // 打开工程一律不读应用缓存：清掉本工程的应用快照/字体副本/草稿，
    // 应用列表只以工程文件内保存的 applications 为准
    await clearProjectApplicationCaches(fileUuid)
  }

  /**
   * 字符已写入 IDB 后补全 decomposition 数据。
   * 在需要此逻辑的 tag（DECOMPOSITION_TAGS）下自动触发。
   *
   * @param fileUuid 工程 uuid
   * @param metaList 字符元数据列表
   * @param opts.withReplaceTemplate 是否同时执行「替换部件」（仅 Web 端生效）
   * @param opts.replaceOpts replaceTemplateComponents 所需的额外参数（仅在 withReplaceTemplate 时需要）
   */
  private async runDecompositionAfterCharacterLoad(
    fileUuid: string,
    metaList: ICharacterFileMetadata[],
    opts?: {
      withReplaceTemplate?: boolean
      replaceOpts?: {
        projectGlyphsForScriptLookup: ICustomGlyph[]
        projectConstants: any[]
        fontSettings: IFontSettings | undefined
      }
    },
  ): Promise<void> {
    if (import.meta.env.DEV) {
      console.log(`[decomposition] runDecompositionAfterCharacterLoad: fileUuid=${fileUuid}, metaList.length=${metaList.length}, withReplaceTemplate=${!!opts?.withReplaceTemplate}`)
    }
    if (metaList.length === 0) {
      if (import.meta.env.DEV) { console.log('[decomposition] runDecompositionAfterCharacterLoad: metaList is empty, skip') }
      return
    }

    const store = this.projectStore
    const map = await tryEnsureDecompositionLookup()
    if (!map) {
      if (import.meta.env.DEV) { console.warn('[decomposition] runDecompositionAfterCharacterLoad: tryEnsureDecompositionLookup returned null — 字典未加载，分解跳过！请检查 IDB 中是否有 decomposition_character_list_v3 数据，或 public/data/character_list_final_v2.json 是否存在') }
      return
    }
    if (import.meta.env.DEV) { console.log(`[decomposition] runDecompositionAfterCharacterLoad: map ready, size=${map.size}`) }

    // 部件分解
    {
      const extra = metaList.length
      store.loadingTotal += extra
      const progressBase = store.loadingProgress
      await buildDecompositionForOpenedProjectCharacters(fileUuid, metaList, {
        map,
        onProgress: (done, total) => {
          this.updateProgress(progressBase + done, `部件分解 (${done}/${total})`)
        },
        yieldToMain: () => this.yieldToMainThread(),
      })
      // 临时诊断：验证 decomposition 后 IDB 中参数未被覆盖
      if (import.meta.env.DEV && metaList.length > 0) {
        const verifyCh = await characterDataManager.loadCharacter(fileUuid, metaList[0]!.uuid)
        if (verifyCh) {
          for (const comp of verifyCh.components || []) {
            if (comp.type !== 'glyph') continue
            const gv = comp.value as any
            const params = Array.isArray(gv?.parameters)
              ? gv.parameters
              : gv?.parameters?.parameters
            if (!Array.isArray(params)) continue
            for (const p of params) {
              if (p.type === 0 || p.type === 'Number' || p.type === 'number') {
                if (import.meta.env.DEV) { console.log(`[aiWiden] decomp后IDB确认 — 字符「${verifyCh.character?.text}」参数 "${p.name}": min=${p.min} max=${p.max}`) }
              }
            }
          }
        }
      }
    }

    // 替换部件（仅 Web 端，默认模板工程 JSON 加载路径）
    if (opts?.withReplaceTemplate && !isTauri()) {
      const extraReplace = metaList.length
      store.loadingTotal += extraReplace
      const progressBaseReplace = store.loadingProgress
      await replaceTemplateComponentsForOpenedProject(fileUuid, metaList, {
        map,
        projectGlyphsForScriptLookup: opts.replaceOpts?.projectGlyphsForScriptLookup ?? [],
        projectConstants: opts.replaceOpts?.projectConstants ?? [],
        fontSettings: opts.replaceOpts?.fontSettings,
        onProgress: (done, total) => {
          this.updateProgress(progressBaseReplace + done, `替换部件 (${done}/${total})`)
        },
        yieldToMain: () => this.yieldToMainThread(),
      })
    }
  }

  /**
   * 加载工程文件
   */
  async loadProject(data: any): Promise<IFile> {
    try {
      const store = this.projectStore
      store.loading = true

      try {
        await loadDecompositionData()
      } catch (e) {
        console.error('[decomposition] project open prewarm failed', e)
      }

      // 检查是否需要迁移
      if (ProjectMigrator.needsMigration(data)) {
        this.updateProgress(0, '正在迁移工程文件格式...')
        data = await projectMigrator.migrate(data)
      }

      this.normalizeProjectTagOnFile(data)
      // 打开工程先清掉该 file uuid 的旧 IDB 字符记录 + 渲染缓存，避免旧会话遗留数据先渲染成旧预览
      if (data.file?.uuid) {
        await this.clearStaleDataForOpen(data.file.uuid)
      }
      const projectTag = typeof data.file?.tag === 'string' ? data.file.tag : undefined

      // MARK 临时脚本（已注释）
      // // 对齐 legacy：将 字玩标准黑体_组件_v3.json 中全部笔画字形并入工程（须在 processGlyphs 之前）
      // if (projectTag === DEFAULT_TEMPLATE_PROJECT_TAG) {
      //   try {
      //     data.stroke_glyphs = await mergeProjectStrokeGlyphsWithTemplatePack(data.stroke_glyphs || [])
      //   } catch (e) {
      //     console.error('[ProjectLoader] merge template stroke_glyphs failed', e)
      //   }
      // }

      store.loadingTotal = this.calculateTotal(data)
      store.loadingProgress = 0

      // // MARK: 替换笔画模板脚本
      // if (projectTag === DEFAULT_TEMPLATE_PROJECT_TAG && data.stroke_glyphs?.length) {
      //   this.updateProgress(0, '同步笔画模板脚本...')
      //   try {
      //     await replaceGlyphScript(data.stroke_glyphs)
      //   } catch (e) {
      //     console.error('[ProjectLoader] replaceGlyphScript failed', e)
      //   }
      //   await this.yieldToMainThread()
      // }

      // 1. 处理字形数据
      await this.processGlyphs(data)
      
      // 2. 处理字符数据
      await this.processCharacters(data.file, this.collectGlyphLibraryFromProjectData(data))

      // 2b. 字符已入 IDB 后补全 decomposition（仅此时增加 loadingTotal）
      if (projectTag !== undefined && DECOMPOSITION_TAGS.has(projectTag)) {
        const fileForDecomp = data.file
        const metaListAfterChars = (fileForDecomp.characterList || []) as ICharacterFileMetadata[]
        await this.runDecompositionAfterCharacterLoad(fileForDecomp.uuid, metaListAfterChars, {
          withReplaceTemplate: true,
          replaceOpts: {
            projectGlyphsForScriptLookup: [
              ...(data.glyphs || []),
              ...(data.stroke_glyphs || []),
              ...(data.radical_glyphs || []),
              ...(data.comp_glyphs || []),
            ],
            projectConstants: data.constants || [],
            fontSettings: data.file?.fontSettings,
          },
        })
      }

      // 3. 处理常量数据
      const constants = data.constants || []
      if (constants.length > 0) {
        this.updateProgress(0, `加载全局常量: ${constants.length} 个`)
      }

      // 让出主线程，确保UI能够响应
      await this.yieldToMainThread()

      // 4. 创建文件对象
      const file: IFile = {
        uuid: data.file.uuid,
        name: data.file.name,
        tag: typeof data.file.tag === 'string' ? data.file.tag : undefined,
        width: data.file.width,
        height: data.file.height,
        saved: false,
        iconsCount: data.file.characterList?.length || 0,
        fontSettings: data.file.fontSettings,
        characterList: data.file.characterList || [],
        glyphs: data.glyphs || [],
        stroke_glyphs: data.stroke_glyphs || [],
        radical_glyphs: data.radical_glyphs || [],
        comp_glyphs: data.comp_glyphs || [],
        constants: constants,
        variants: data.file.variants,
        applications: data.file.applications ?? { card: [], logo: [], avatar: [] },
        faceBox: data.file.faceBox,
      }

      // 再次让出主线程，确保文件对象创建后UI能够更新
      await this.yieldToMainThread()

      // 清理内存：移除组件中的 contour 和 preview 数据（这些可以从组件数据重新计算）
      this.updateProgress(store.loadingTotal - 1, '清理内存...')
      await this.cleanupMemory(file)

      this.updateProgress(store.loadingTotal, '工程加载完成')
      
      // 延迟设置 loading = false，确保进度条能够显示完成状态
      await this.yieldToMainThread()
      store.loading = false

      // 重开工程：清除排版预览的会话级内容缓存（字号/颜色/字符设置不跨会话恢复）
      void clearTypesettingContentCache(file.uuid)
      return file
    } catch (error) {
      const store = this.projectStore
      store.loading = false
      console.error('Failed to load project:', error)
      throw error
    }
  }

  /**
   * 从打包的 .fpz（默认模板）加载工程；字符自压缩块流式解压并写入 IDB，避免整份 characterList 驻留内存。
   */
  async loadProjectFromFpzArrayBuffer(buffer: ArrayBuffer, progressMsg?: string): Promise<IFile> {
    const decoded = parseFpzBuffer(buffer)
    const header = decoded.headerProject as any
    let data: any = {
      ...header,
      file: {
        ...(header.file || {}),
        characterList: new Array(decoded.characterCount).fill(null),
      },
    }

    try {
      const store = this.projectStore
      store.loading = true

      try {
        await loadDecompositionData()
      } catch (e) {
        console.error('[decomposition] project open prewarm failed', e)
      }

      if (ProjectMigrator.needsMigration(data)) {
        this.updateProgress(0, '正在迁移工程文件格式...')
        data = await projectMigrator.migrate(data)
      }

      this.normalizeProjectTagOnFile(data)
      // 打开工程先清掉该 file uuid 的旧 IDB 字符记录 + 渲染缓存，避免旧会话遗留数据先渲染成旧预览
      if (data.file?.uuid) {
        await this.clearStaleDataForOpen(data.file.uuid)
      }

      store.loadingTotal = this.calculateTotal(data)
      store.loadingProgress = 0

      const projectTag = typeof data.file?.tag === 'string' ? data.file.tag : undefined

      await this.processGlyphs(data)
      await this.processCharactersFromFpz(
        data.file,
        decoded,
        this.collectGlyphLibraryFromProjectData(data),
        progressMsg,
      )

      if (projectTag !== undefined && DECOMPOSITION_TAGS.has(projectTag)) {
        const fileForDecomp = data.file
        const metaListAfterChars = (fileForDecomp.characterList || []) as ICharacterFileMetadata[]
        await this.runDecompositionAfterCharacterLoad(fileForDecomp.uuid, metaListAfterChars)
      }

      const constants = data.constants || []
      if (constants.length > 0) {
        this.updateProgress(0, `加载全局常量: ${constants.length} 个`)
      }

      await this.yieldToMainThread()

      const file: IFile = {
        uuid: data.file.uuid,
        name: data.file.name,
        tag: typeof data.file.tag === 'string' ? data.file.tag : undefined,
        width: data.file.width,
        height: data.file.height,
        saved: false,
        iconsCount: data.file.characterList?.length || 0,
        fontSettings: data.file.fontSettings,
        characterList: data.file.characterList || [],
        glyphs: data.glyphs || [],
        stroke_glyphs: data.stroke_glyphs || [],
        radical_glyphs: data.radical_glyphs || [],
        comp_glyphs: data.comp_glyphs || [],
        constants: constants,
        variants: data.file.variants,
        applications: data.file.applications ?? { card: [], logo: [], avatar: [] },
        faceBox: data.file.faceBox,
      }

      await this.yieldToMainThread()

      this.updateProgress(store.loadingTotal - 1, '清理内存...')
      await this.cleanupMemory(file)

      this.updateProgress(store.loadingTotal, '工程加载完成')
      await this.yieldToMainThread()
      store.loading = false

      // 重开工程：清除排版预览的会话级内容缓存（字号/颜色/字符设置不跨会话恢复）
      void clearTypesettingContentCache(file.uuid)
      return file
    } catch (error) {
      const store = this.projectStore
      store.loading = false
      console.error('Failed to load fpz project:', error)
      throw error
    }
  }

  /**
   * 从字玩 .fp 工程文件加载（FP01 + 分块 gzip + 尾部字形 gzip）
   */
  async loadProjectFromFpArrayBuffer(buffer: ArrayBuffer, progressMsg?: string): Promise<IFile> {
    const decodedFp = await parseFpBufferSafe(buffer)
    const bundle = await decompressGlyphBundleIfPresent(decodedFp)
    const header = decodedFp.headerProject as any
    let data: any = {
      ...header,
      file: {
        ...(header.file || {}),
        characterList: new Array(decodedFp.characterCount).fill(null),
      },
    }
    if (bundle) {
      data.glyphs = bundle.glyphs ?? []
      data.stroke_glyphs = bundle.stroke_glyphs ?? []
      data.radical_glyphs = bundle.radical_glyphs ?? []
      data.comp_glyphs = bundle.comp_glyphs ?? []
    }

    try {
      const store = this.projectStore
      store.loading = true

      try {
        await loadDecompositionData()
      } catch (e) {
        console.error('[decomposition] project open prewarm failed', e)
      }

      if (ProjectMigrator.needsMigration(data)) {
        this.updateProgress(0, '正在迁移工程文件格式...')
        data = await projectMigrator.migrate(data)
      }

      this.normalizeProjectTagOnFile(data)
      // 打开工程先清掉该 file uuid 的旧 IDB 字符记录 + 渲染缓存，避免旧会话遗留数据先渲染成旧预览
      if (data.file?.uuid) {
        await this.clearStaleDataForOpen(data.file.uuid)
      }

      store.loadingTotal = this.calculateTotal(data)
      store.loadingProgress = 0

      const projectTag = typeof data.file?.tag === 'string' ? data.file.tag : undefined

      // MARK: 临时代码 — 实验黑体 .fp：将风格为"字玩实验黑体"的笔画字形脚本替换为 public/templates/private/v1 同名 .js
      // 仅 dev 模式生效；后续需整段移除（已整段注释）
      // if (import.meta.env.DEV && projectTag === TEMP_FP_SHIYAN_CUSTOM1_SCRIPT_TAG && data.stroke_glyphs?.length) {
      //   this.updateProgress(0, '同步笔画模板脚本 (private/v1)…')
      //   try {
      //     // 先去重：清除多次打开累积的重复 options
      //     dedupAllParameterOptions(data)
      //     // 先将各字形列表中的历史风格标签（测试笔画模板 / 字玩方圆黑体）重命名为"字玩实验黑体"
      //     renameTestStrokeTemplateToShiYan(data.stroke_glyphs as ICustomGlyph[])
      //     renameTestStrokeTemplateToShiYan(data.glyphs as ICustomGlyph[] | undefined)
      //     renameTestStrokeTemplateToShiYan(data.radical_glyphs as ICustomGlyph[] | undefined)
      //     renameTestStrokeTemplateToShiYan(data.comp_glyphs as ICustomGlyph[] | undefined)
      //     const shiYanGlyphs = (data.stroke_glyphs as ICustomGlyph[]).filter(
      //       (g) => g.style === TEMP_FP_SHIYAN_CUSTOM1_SCRIPT_TAG,
      //     )
      //     if (shiYanGlyphs.length) {
      //       await replaceGlyphScript_private_v1(shiYanGlyphs)
      //       expandShiYanGlyphEnumOptionsForGlyphs(shiYanGlyphs)
      //     }
      //   } catch (e) {
      //     console.error('[ProjectLoader] replaceGlyphScript_private/v1 failed', e)
      //   }
      //   await this.yieldToMainThread()
      // }
      // END 临时代码

      // MARK: 临时代码 — 补全缺失的"字玩实验黑体"笔画字形（已整段注释）
      // if (import.meta.env.DEV && projectTag === TEMP_FP_SHIYAN_CUSTOM1_SCRIPT_TAG) {
      //   this.updateProgress(0, '补全缺失的实验黑体笔画…')
      //   try {
      //     data.stroke_glyphs = await addMissingShiYanStrokes(
      //       data.stroke_glyphs as ICustomGlyph[] | undefined,
      //       (msg) => this.updateProgress(0, msg),
      //     )
      //   } catch (e) {
      //     console.error('[ProjectLoader] addMissingShiYanStrokes failed', e)
      //   }
      //   await this.yieldToMainThread()
      // }
      // END 临时代码

      // MARK: 临时代码 — 将 stroke_glyphs 参数同步为最新笔画规则（补全缺失参数 + 合并最新 Enum options）（已整段注释）
      // if (import.meta.env.DEV && projectTag === TEMP_FP_SHIYAN_CUSTOM1_SCRIPT_TAG && data.stroke_glyphs?.length) {
      //   try {
      //     syncShiYanGlyphParamsToLatest_private_v1(data.stroke_glyphs as ICustomGlyph[])
      //   } catch (e) {
      //     console.error('[ProjectLoader] syncShiYanGlyphParamsToLatest failed', e)
      //   }
      // }
      // END 临时代码

      // MARK: 临时代码 — "横折弯钩"：迁移为新脚本对应的参数设置（脚本已由 replaceGlyphScript_private/v1 同步）（已整段注释）
      // 仅 dev 模式、tag 为字玩实验黑体 时生效；后续需整段移除
      // if (import.meta.env.DEV && projectTag === TEMP_FP_SHIYAN_CUSTOM1_SCRIPT_TAG && data.stroke_glyphs?.length) {
      //   try {
      //     migrateHengZheWanGouParamsInGlyphDefinitions_private_v1(data.stroke_glyphs as ICustomGlyph[])
      //   } catch (e) {
      //     console.error('[ProjectLoader] migrateHengZheWanGouParamsInGlyphDefinitions failed', e)
      //   }
      // }
      // END 临时代码

      // MARK: 临时代码 — 将风格为"字玩标准黑体"的 stroke_glyphs 脚本替换为 public/templates/templates2/${name}.js（已整段注释）
      // 仅 dev 模式生效；后续需整段移除
      // if (import.meta.env.DEV && projectTag === TEMP_FP_SHIYAN_CUSTOM1_SCRIPT_TAG && data.stroke_glyphs?.length) {
      //   this.updateProgress(0, '同步笔画模板脚本 (templates2)…')
      //   try {
      //     const heitiGlyphs = (data.stroke_glyphs as ICustomGlyph[]).filter(
      //       (g) => g.style === '字玩标准黑体',
      //     )
      //     if (heitiGlyphs.length) {
      //       await replaceGlyphScript_templates2(heitiGlyphs)
      //     }
      //   } catch (e) {
      //     console.error('[ProjectLoader] replaceGlyphScript_templates2 failed', e)
      //   }
      //   await this.yieldToMainThread()
      // }
      // END 临时代码

      // MARK: 临时代码 — 为"字玩实验黑体"的"点"字形按 importTemplateTest 设定补全参数（已整段注释）
      // if (import.meta.env.DEV && projectTag === TEMP_FP_SHIYAN_CUSTOM1_SCRIPT_TAG) {
      //   try {
      //     addDianGlyphParams_private_v1(data.stroke_glyphs as ICustomGlyph[] | undefined)
      //     fixDaoZhiJiaoPieJianTouOptionValue_private_v1(data.stroke_glyphs as ICustomGlyph[] | undefined)
      //   } catch (e) {
      //     console.error('[ProjectLoader] addDianGlyphParams/fixDaoZhiJiaoPie failed', e)
      //   }
      // }
      // END 临时代码

      // MARK: 临时代码 — ASCII 字形：加载全部字母/数字/符号字形（默认参数），并为工程内 ASCII 字符引入对应组件（已整段注释）
      // 仅 dev 模式、tag 为字玩实验黑体 时生效；后续需整段移除
      let asciiGlyphLookup: AsciiGlyphLookup | undefined
      // if (import.meta.env.DEV && projectTag === TEMP_FP_SHIYAN_CUSTOM1_SCRIPT_TAG) {
      //   this.updateProgress(0, '加载 ASCII 字形组件…')
      //   try {
      //     const res = await ensureAsciiGlyphsLoaded(data.glyphs as ICustomGlyph[] | undefined)
      //     data.glyphs = res.glyphs
      //     asciiGlyphLookup = res.lookup
      //   } catch (e) {
      //     console.error('[ProjectLoader] ensureAsciiGlyphsLoaded failed', e)
      //   }
      //   await this.yieldToMainThread()
      // }
      // END 临时代码

      await this.processGlyphs(data)

      // MARK: 临时代码 — AI 功能测试：放宽字形定义的 Number 参数（在字符处理之前，确保实例也继承放宽后的值）（已整段注释）
      // if (import.meta.env.DEV && projectTag === AI_FEATURE_TEST_TAG) {
      //   widenAiTestNumberParamBoundsInGlyphDefinitions(data.stroke_glyphs as ICustomGlyph[] | undefined)
      //   widenAiTestNumberParamBoundsInGlyphDefinitions(data.glyphs as ICustomGlyph[] | undefined)
      //   widenAiTestNumberParamBoundsInGlyphDefinitions(data.radical_glyphs as ICustomGlyph[] | undefined)
      //   widenAiTestNumberParamBoundsInGlyphDefinitions(data.comp_glyphs as ICustomGlyph[] | undefined)
      // }
      // END 临时代码

      const decoded = decodedFp as unknown as DecodedFpz

      // MARK: 临时代码 — 构建 stroke_glyphs name→uuid 映射，供字符组件脚本引用（优先带脚本的定义）（已整段注释）
      let strokeGlyphNameToUuid: Map<string, string> | undefined
      // if (import.meta.env.DEV && projectTag === TEMP_FP_SHIYAN_CUSTOM1_SCRIPT_TAG && data.stroke_glyphs?.length) {
      //   strokeGlyphNameToUuid = buildStrokeGlyphNameToUuid(data.stroke_glyphs as ICustomGlyph[])
      // }
      // END 临时代码

      await this.processCharactersFromFpz(
        data.file,
        decoded,
        this.collectGlyphLibraryFromProjectData(data),
        progressMsg,
        strokeGlyphNameToUuid,
        asciiGlyphLookup,
      )

      if (projectTag !== undefined && DECOMPOSITION_TAGS.has(projectTag)) {
        const fileForDecomp = data.file
        const metaListAfterChars = (fileForDecomp.characterList || []) as ICharacterFileMetadata[]
        await this.runDecompositionAfterCharacterLoad(fileForDecomp.uuid, metaListAfterChars)
      }

      const constants = data.constants || []
      if (constants.length > 0) {
        this.updateProgress(0, `加载全局常量: ${constants.length} 个`)
      }

      await this.yieldToMainThread()

      const file: IFile = {
        uuid: data.file.uuid,
        name: data.file.name,
        tag: typeof data.file.tag === 'string' ? data.file.tag : undefined,
        width: data.file.width,
        height: data.file.height,
        saved: false,
        iconsCount: data.file.characterList?.length || 0,
        fontSettings: data.file.fontSettings,
        characterList: data.file.characterList || [],
        glyphs: data.glyphs || [],
        stroke_glyphs: data.stroke_glyphs || [],
        radical_glyphs: data.radical_glyphs || [],
        comp_glyphs: data.comp_glyphs || [],
        constants: constants,
        variants: data.file.variants,
        applications: data.file.applications ?? { card: [], logo: [], avatar: [] },
        faceBox: data.file.faceBox,
      }

      await this.yieldToMainThread()

      this.updateProgress(store.loadingTotal - 1, '清理内存...')
      await this.cleanupMemory(file)

      this.updateProgress(store.loadingTotal, '工程加载完成')
      await this.yieldToMainThread()
      store.loading = false

      // 重开工程：清除排版预览的会话级内容缓存（字号/颜色/字符设置不跨会话恢复）
      void clearTypesettingContentCache(file.uuid)
      return file
    } catch (error) {
      const store = this.projectStore
      store.loading = false
      console.error('Failed to load fp project:', error)
      throw error
    }
  }

  /**
   * 逐块从 .fpz 读取字符并写入 IndexedDB（不经由完整 characterList 数组）
   */
  private async processCharactersFromFpz(
    file: any,
    decoded: DecodedFpz,
    glyphLibrary: ICustomGlyph[] = [],
    progressMsg?: string,
    strokeGlyphNameToUuid?: Map<string, string>,
    asciiGlyphLookup?: AsciiGlyphLookup,
  ): Promise<void> {
    // 临时代码已注释：原为实验黑体 tag 判断（TEMP_FP_SHIYAN_CUSTOM1_SCRIPT_TAG）
    const shiYanWiden = false
    // MARK: 临时代码 — AI 功能测试：放宽 Number 参数范围 >20 的为 -1000~1000（已整段注释）
    const aiWiden = false
    // if (import.meta.env.DEV && typeof file?.tag === 'string' && file.tag === AI_FEATURE_TEST_TAG) {
    //   if (import.meta.env.DEV) { console.log('[aiWiden] processCharactersFromFpz: AI功能测试 tag 检测到，将放宽 Number 参数范围') }
    // }
    // END 临时代码
    const fontSettings = file.fontSettings
    const fileUUID = file.uuid
    const total = decoded.toc.length
    const metadataList: ICharacterFileMetadata[] = []

    // 临时代码已注释：注册字形库解析 script_reference（供笔画组合合并执行脚本用）
    // if (strokeGlyphNameToUuid && strokeGlyphNameToUuid.size > 0 && import.meta.env.DEV) {
    //   if (import.meta.env.DEV) { console.log('[ProjectLoader] 同步字符列表中字形组件脚本引用 (private/v1)…') }
    //   setGlyphScriptLookupExtras(glyphLibrary)
    // }

    for (let i = 0; i < total; i++) {
      const character = await decompressCharacterAt(decoded, i)
      const characterLite = await this.convertToCharacterLite(
        character,
        fontSettings,
        glyphLibrary,
        shiYanWiden,
        aiWiden,
        asciiGlyphLookup,
      )

      // MARK: 临时代码 — 将字符组件树中所有字形组件的内联脚本清除，改为引用 stroke_glyphs 中对应脚本（已整段注释）
      // if (strokeGlyphNameToUuid && strokeGlyphNameToUuid.size > 0 && import.meta.env.DEV) {
      //   replaceCharacterComponentsGlyphScriptRefs_private_v1(characterLite.components, strokeGlyphNameToUuid)
      // }
      // END 临时代码

      // MARK: 临时代码 — 笔画组合替换（直角捺+横→平捺 等 6 条规则），仅 .fp + 字玩实验黑体 tag
      // if (import.meta.env.DEV && strokeGlyphNameToUuid && strokeGlyphNameToUuid.size > 0) {
      //   try {
      //     mergeShiYanStrokePairsInCharacter(characterLite, strokeGlyphNameToUuid)
      //   } catch (e) {
      //     console.error('[ProjectLoader] mergeShiYanStrokePairsInCharacter failed', e)
      //   }
      // }
      // END 临时代码

      // 临时诊断：第一个字符写入 IDB 前确认参数值（已整段注释）
      // if (aiWiden && i === 0 && import.meta.env.DEV) {
      //   for (const comp of characterLite.components) {
      //     if (comp.type !== 'glyph') continue
      //     const gv = comp.value as any
      //     const params = Array.isArray(gv?.parameters)
      //       ? gv.parameters
      //       : gv?.parameters?.parameters
      //     if (!Array.isArray(params)) continue
      //     for (const p of params) {
      //       if (p.type === 0 || p.type === 'Number' || p.type === 'number') {
      //         if (import.meta.env.DEV) { console.log(`[aiWiden] 写入IDB前确认 — 字符「${characterLite.character?.text}」参数 "${p.name}": min=${p.min} max=${p.max}`) }
      //       }
      //     }
      //   }
      // }

      const key = `character_${fileUUID}_${characterLite.uuid}`
      await indexedDBManager.set(key, characterLite)

      metadataList.push({
        uuid: characterLite.uuid,
        type: characterLite.type,
        character: characterLite.character,
      })

      if ((i + 1) % 10 === 0 || i + 1 === total) {
        const ch = character as { character?: { text?: string }; uuid?: string }
        const msg = progressMsg
          ? `${progressMsg} ${i + 1}/${total}`
          : `处理字符: ${ch.character?.text || ch.uuid} (${i + 1}/${total})`
        this.updateProgress(i + 1, msg)
      }
      if ((i + 1) % 50 === 0) {
        await this.yieldToMainThread()
      }
    }

    this.updateProgress(total, progressMsg || '存储字符数据到IndexedDB...')
    file.characterList = metadataList

    // MARK: 临时代码 — 释放 script_reference 解析用字形库（已整段注释）
    // if (import.meta.env.DEV && strokeGlyphNameToUuid && strokeGlyphNameToUuid.size > 0) {
    //   setGlyphScriptLookupExtras(null)
    // }
    // END 临时代码
  }

  /**
   * 处理字形数据
   */
  private async processGlyphs(data: any): Promise<void> {
    const glyphTypes: Array<keyof IFile> = [
      'glyphs',
      'stroke_glyphs',
      'radical_glyphs',
      'comp_glyphs',
    ]

    let processed = 0
    const total = glyphTypes.reduce((sum, type) => {
      return sum + (data[type]?.length || 0)
    }, 0)

    // 获取字体设置（用于轮廓计算）
    const fontSettings: IFontSettings = data.file?.fontSettings || {
      unitsPerEm: 1000,
      ascender: 800,
      descender: -200,
    }

    for (const type of glyphTypes) {
      const glyphs = data[type] || []
      
      for (const glyph of glyphs) {
        // 处理字形数据
        await this.processSingleGlyph(glyph, fontSettings)
        processed++
        
        // 减少进度更新频率，每10个字形更新一次
        if (processed % 10 === 0 || processed === total) {
          this.updateProgress(processed, `处理字形: ${glyph.name || glyph.uuid} (${processed}/${total})`)
        }
        
        // 每处理50个字形，让出主线程
        if (processed % 50 === 0) {
          await this.yieldToMainThread()
        }
      }
    }
  }

  /**
   * 处理单个字形
   * 1. 创建临时实例
   * 2. 执行脚本（生成组件）
   * 3. 计算轮廓和预览
   * 4. 存储到 IndexedDB
   * 5. 保存引用到字形
   * 6. 释放实例（清理 _o）
   */
  private async processSingleGlyph(glyph: ICustomGlyph, fontSettings: IFontSettings): Promise<void> {
    try {
      // 如果已经有 contourRef 和 previewRef，说明已经处理过，跳过
      if (glyph.contourRef && glyph.previewRef) {
        return
      }

      // 1. 创建临时实例（用于脚本执行和轮廓计算）
      const instanceKey = glyph.uuid
      const glyphInstance = instanceManager.acquireTemporaryInstance(
        instanceKey,
        () => new CustomGlyph(glyph),
        'glyph'
      )

      try {
        // 2. 执行脚本（生成组件）
        executeGlyphScript(glyph, instanceKey)

        // 3. 获取执行脚本后的组件（从实例中获取）
        const components = glyphInstance.components || glyph.components || []
        
        if (components.length === 0) {
          // 没有组件，不需要计算轮廓
          return
        }

        // 4. 计算轮廓和预览
        const unitsPerEm = fontSettings.unitsPerEm || 1000
        const descender = fontSettings.descender || -200

        // 计算轮廓（非预览）
        const contours = ContourConverter.componentsToContours(
          components as any,
          {
            unitsPerEm,
            descender,
            advanceWidth: unitsPerEm,
            preview: false,
            forceUpdate: true, // 强制更新，确保计算最新的轮廓
          },
          { x: 0, y: 0 }
        )

        // 计算预览
        const previews = ContourConverter.componentsToContours(
          components as any,
          {
            unitsPerEm,
            descender,
            advanceWidth: unitsPerEm,
            preview: true,
            forceUpdate: true, // 强制更新，确保计算最新的预览
          },
          { x: 0, y: 0 }
        )

        // 5. 存储到 IndexedDB（并行存储，提高性能）
        const indexedDBPromises: Promise<void>[] = []

        if (contours.length > 0) {
          const contourKey = IndexedDBManager.generateContourKey(glyph.uuid)
          indexedDBPromises.push(
            indexedDBManager.set(contourKey, contours).then(() => {
              glyph.contourRef = contourKey
            })
          )
        }

        if (previews.length > 0) {
          const previewKey = IndexedDBManager.generatePreviewKey(glyph.uuid)
          indexedDBPromises.push(
            indexedDBManager.set(previewKey, previews).then(() => {
              glyph.previewRef = previewKey
            })
          )
        }

        // 等待所有 IndexedDB 操作完成
        if (indexedDBPromises.length > 0) {
          await Promise.all(indexedDBPromises)
        }
      } finally {
        // 6. 释放临时实例（清理 _o 引用）
        instanceManager.releaseTemporaryInstance(instanceKey)
      }
    } catch (error) {
      console.error(`Error processing glyph ${glyph.uuid}:`, error)
      // 即使出错，也要确保释放实例
      const instanceKey = glyph.uuid
      if (instanceManager.isTemporary(instanceKey)) {
        instanceManager.releaseTemporaryInstance(instanceKey)
      }
      // 不再维护 glyph._o，统一从 InstanceManager 管理
      // 不抛出错误，继续处理其他字形
    }
  }

  /**
   * 处理字符数据
   * 将完整字符数据存储到IndexedDB，只保留元数据在内存中
   */
  private async processCharacters(file: any, glyphLibrary: ICustomGlyph[] = []): Promise<void> {
    // 临时代码已注释：原为实验黑体 tag 判断（TEMP_FP_SHIYAN_CUSTOM1_SCRIPT_TAG）
    const shiYanWiden = false
    const characters = file.characterList || []
    const fontSettings = file.fontSettings
    const fileUUID = file.uuid
    let processed = 0
    const total = characters.length

    // 存储完整字符数据的数组（批量存储到IndexedDB）
    const fullCharacters: ICharacterFileLite[] = []
    // 存储元数据的数组（保留在内存中）
    const metadataList: ICharacterFileMetadata[] = []

    // 使用索引遍历，避免 indexOf 的性能问题
    for (let i = 0; i < characters.length; i++) {
      const character = characters[i]
      
      // 转换为轻量版字符文件
      // 注意：工程文件中不包含 contour/preview，需要后续按需计算
      const characterLite: ICharacterFileLite = await this.convertToCharacterLite(
        character,
        fontSettings,
        glyphLibrary,
        shiYanWiden,
      )
      
      // 保存完整数据（稍后存储到IndexedDB）
      fullCharacters.push(characterLite)
      
      // 只保留元数据在内存中
      const metadata: ICharacterFileMetadata = {
        uuid: characterLite.uuid,
        type: characterLite.type,
        character: characterLite.character,
      }
      metadataList.push(metadata)
      
      processed++
      
      // 减少进度更新频率，每10个字符更新一次，避免UI阻塞
      if (processed % 10 === 0 || processed === total) {
        this.updateProgress(processed, `处理字符: ${character.character?.text || character.uuid} (${processed}/${total})`)
      }
      
      // 每处理50个字符，让出主线程（更频繁地让出，提高响应性）
      if (processed % 50 === 0) {
        await this.yieldToMainThread()
      }
    }

    // 批量存储完整字符数据到IndexedDB
    this.updateProgress(processed, '存储字符数据到IndexedDB...')
    await characterDataManager.storeCharacters(fileUUID, fullCharacters)
    
    // 替换为元数据列表
    file.characterList = metadataList
  }

  /**
   * 转换为轻量版字符文件
   * 注意：工程文件中不包含 contour/preview 数据（导出时已删除），需要重新计算
   */
  private async convertToCharacterLite(
    character: any,
    fontSettings?: any,
    glyphLibrary?: ICustomGlyph[],
    shiYanWidenParams = false,
    aiWidenParams = false,
    asciiGlyphLookup?: AsciiGlyphLookup,
  ): Promise<ICharacterFileLite> {
    const raw = character.components
    const hasComponents = Array.isArray(raw) && raw.length > 0
    const doHydrate = !!glyphLibrary?.length && hasComponents
    const needClone = doHydrate || shiYanWidenParams || aiWidenParams

    let components: IComponent[] = raw || []
    if (needClone && hasComponents) {
      components = JSON.parse(JSON.stringify(raw)) as IComponent[]
      if (doHydrate) {
        hydrateGlyphComponentEnumOptionsFromLibrary(components, glyphLibrary)
      }
    }
    if (hasComponents) {
      // 字符组件内嵌字形数据的延伸参数同样应用 restrict 规则
      // （仅约束模板风格字形：min/max 覆盖 + 约束默认值烤入，幂等），
      // 与渲染层 getRestrictRuleMinMax 的覆盖及 stroke_glyphs 侧的导入迁移保持一致
      applyRestrictOverrideToComponentTree(components)
    }
    // MARK: 临时代码 — 实验黑体字符组件参数处理（已整段注释）：
    // 历史风格标签重命名 / 参数同步最新笔画规则 / 横折弯钩迁移 / Number 范围放宽 / 参数去重 + Enum options 扩展
    // if (shiYanWidenParams) {
    //   // 先重命名历史风格标签（测试笔画模板 / 字玩方圆黑体 → 字玩实验黑体），
    //   // 必须放在 sync / 横折弯钩迁移 / expand 之前，否则旧标签组件会被这些按风格过滤的步骤跳过
    //   if (import.meta.env.DEV) {
    //     renameShiYanStyleInCharacterComponents(components)
    //   }
    //   // 将字符组件参数同步为最新笔画规则；
    //   // 必须在 widen 之前执行，保证新增参数的 min/max 也会被正常放宽
    //   if (import.meta.env.DEV) {
    //     syncShiYanCharacterComponentParamsToLatest_private_v1(components)
    //     // "横折弯钩"：迁移为新脚本对应的参数设置（与 stroke_glyphs 侧一致）
    //     migrateHengZheWanGouParamsInCharacterComponents_private_v1(components)
    //   }
    //   widenShiYanGlyphNumberParamBoundsInCharacterComponents(components)
    //   // 参数去重 + 扩展 Enum 参数 options
    //   if (import.meta.env.DEV) {
    //     dedupCharacterComponentOptions(components)
    //     expandShiYanGlyphEnumOptionsInCharacterComponents(components)
    //   }
    // }
    // MARK: 临时代码 — ASCII 字符：引入一个使用默认参数的对应 ASCII 字形组件（去重后追加）（已整段注释）
    // if (import.meta.env.DEV && asciiGlyphLookup) {
    //   introduceAsciiGlyphComponentForCharacter(components, character?.character?.text, asciiGlyphLookup)
    // }
    // END 临时代码
    // MARK: 临时代码 — AI 功能测试：放宽 Number 参数范围（已整段注释）
    // if (aiWidenParams) {
    //   widenAiTestNumberParamBoundsInCharacterComponents(components)
    // }
    // END 临时代码

    const characterLite: ICharacterFileLite = {
      uuid: character.uuid,
      type: character.type,
      character: character.character,
      components,
      groups: character.groups || [],
      orderedList: character.orderedList || [],
      view: character.view || { zoom: 100, translateX: 0, translateY: 0 },
      info: character.info,
      selectedComponentsTree: character.selectedComponentsTree,
      selectedComponentsUUIDs: character.selectedComponentsUUIDs,
      script: character.script,
      parameters: character.parameters || [],
      glyph_script: character.glyph_script,
      decomposition: character.decomposition,
      matches: character.matches,
      // 动效与微交互：随工程保存/导出后，重新打开时必须保留（此前在此被丢弃）
      animations: character.animations,
      microInteractions: character.microInteractions,
    }

    // 工程文件中不包含 contour/preview（导出时已删除），需要重新计算
    // 轮廓计算逻辑已在 ContourConverter.componentsToContours 中实现
    // 计算会在渲染时按需进行，避免加载时阻塞
    
    // 如果有轮廓或预览数据（旧格式工程文件），存储到 IndexedDB
    // 注意：由于工程文件中通常不包含这些数据，这里主要是为了兼容旧格式
    // 使用 Promise.all 并行处理，提高性能
    const indexedDBPromises: Promise<void>[] = []
    
    if (character.contour) {
      const contourKey = IndexedDBManager.generateContourKey(character.uuid)
      indexedDBPromises.push(
        indexedDBManager.set(contourKey, character.contour).then(() => {
          characterLite.contourRef = contourKey
        })
      )
    }

    if (character.preview) {
      const previewKey = IndexedDBManager.generatePreviewKey(character.uuid)
      indexedDBPromises.push(
        indexedDBManager.set(previewKey, character.preview).then(() => {
          characterLite.previewRef = previewKey
        })
      )
    }
    
    // 等待所有 IndexedDB 操作完成
    if (indexedDBPromises.length > 0) {
      await Promise.all(indexedDBPromises)
    }

    // TODO: 如果需要预计算轮廓（提升首次渲染性能），可以在这里调用轮廓计算
    // 但需要注意：轮廓计算需要完整的工具函数（genPenContour, formatPoints, transformPoints 等）
    // 这些函数需要从原代码迁移到重构代码中
    // 
    // 当前策略：按需计算
    // - 组件中的 contour/preview 字段保留，用于运行时计算的临时缓存
    // - 字符级别的 contourRef/previewRef 用于持久化（如果计算过）
    // - 渲染时，如果组件没有 contour/preview，会触发计算（需要实现计算逻辑）

    return characterLite
  }

  /** 合并工程内各类字形表，供从库定义补全字符上字形组件的 enum.options */
  private collectGlyphLibraryFromProjectData(data: any): ICustomGlyph[] {
    return [
      ...(data.glyphs || []),
      ...(data.stroke_glyphs || []),
      ...(data.radical_glyphs || []),
      ...(data.comp_glyphs || []),
    ]
  }

  /**
   * 计算总工作量
   */
  private calculateTotal(data: any): number {
    let total = 0
    
    // 字符数量
    total += data.file?.characterList?.length || 0
    
    // 字形数量（每种类型）
    total += data.glyphs?.length || 0
    total += data.stroke_glyphs?.length || 0
    total += data.radical_glyphs?.length || 0
    total += data.comp_glyphs?.length || 0
    
    return total
  }

  /**
   * 更新进度
   * 使用节流机制，避免频繁更新导致UI阻塞
   */
  private lastUpdateTime = 0
  private readonly UPDATE_THROTTLE = 50 // 最多每50ms更新一次

  private updateProgress(loaded: number, message: string): void {
    const now = Date.now()
    
    // 节流：如果距离上次更新不足50ms，跳过本次更新（除非是最后一次）
    if (now - this.lastUpdateTime < this.UPDATE_THROTTLE && loaded < this.projectStore.loadingTotal) {
      return
    }
    
    this.lastUpdateTime = now
    
    const store = this.projectStore
    store.loadingProgress = loaded
    store.loadingMessage = message
    
    // 触发进度回调
    if (this.onProgress) {
      this.onProgress({
        loaded,
        total: store.loadingTotal,
        message,
      })
    }
  }

  /**
   * 让出主线程
   * 使用 requestAnimationFrame 确保UI能够更新
   */
  private yieldToMainThread(): Promise<void> {
    return new Promise(resolve => {
      // 使用 requestAnimationFrame 确保浏览器有机会更新UI
      requestAnimationFrame(() => {
        // 再使用 setTimeout 确保事件循环能够处理其他任务
        setTimeout(() => resolve(), 0)
      })
    })
  }

  /**
   * 清理内存：移除组件中的 contour 和 preview 数据
   * 这些数据可以从组件数据重新计算，不需要一直保存在内存中
   * 注意：字符数据已存储在IndexedDB中，这里只需要清理字形数据
   */
  private async cleanupMemory(file: IFile): Promise<void> {
    // 字符数据已经存储在IndexedDB中，不需要清理
    // 只需要清理字形组件

    // 清理字形组件
    const glyphTypes: Array<keyof IFile> = [
      'glyphs',
      'stroke_glyphs',
      'radical_glyphs',
      'comp_glyphs',
    ]

    for (const type of glyphTypes) {
      const glyphs = file[type] || []
      for (const glyph of glyphs) {
        if (glyph.components) {
          this.cleanupComponents(glyph.components)
        }
      }
    }
  }

  /**
   * 清理组件数组中的 contour 和 preview 数据
   */
  private cleanupComponents(components: any[]): void {
    for (const component of components) {
      if (!component || !component.value) continue

      const value = component.value

      // 清理各种组件类型的 contour 和 preview
      if (value.contour !== undefined) {
        delete value.contour
      }
      if (value.preview !== undefined) {
        delete value.preview
      }
      if (value.contour2 !== undefined) {
        delete value.contour2
      }

      // 如果是 glyph 组件，递归清理子组件
      if (component.type === 'glyph' && value.components) {
        this.cleanupComponents(value.components)
      }
    }
  }
}

// 导出单例
export const projectLoader = new ProjectLoader()
