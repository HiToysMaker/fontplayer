/**
 * 文件处理服务
 * 处理工程文件的打开、保存等操作
 */

import { projectLoader } from '../services/ProjectLoader'
import { projectCreator } from '../services/ProjectCreator'
import { useProjectStore } from '@/stores/project'
import { useCharacterStore } from '@/stores/character'
import type { ICharacterFileLite } from '@/core/types'
import { isTauri } from '@/utils/env'
import type { ProjectConfig } from '../services/ProjectCreator'
import localForage from 'localforage'
import type { IFile, ICustomGlyph, IGlyphComponent } from '@/core/types'
import { characterDataManager } from '@/core/storage/CharacterDataManager'
import {
  encodeFpFile,
  gzipCompressBytes,
  buildFpTocEntries,
  encodeFpHeaderTocPrefix,
  isFpProjectFile,
  FP_FLAG_SEMANTIC_STRIP,
  type FpHeaderWrap,
  type EncodeFpTocMeta,
} from '@/features/editor/services/projectArchive/fpProjectFormat'
import { encryptFile, getPublicKey } from '@/core/encryption'
import { stripGlyphArray, stripGlyphComponents } from '@/features/sessionSnapshot/snapshotSerializer'
import { genUUID } from '@/utils/uuid'
import * as R from 'ramda'
import {
  buildFpzHeaderProject,
  stripCharacterForTemplate,
  unicodeToCodePoint,
} from '@/features/editor/services/compressedTemplate/stripTemplateProject'

/** localForage: `.fp` ArrayBuffer */
const PROJECT_CACHE_FP_KEY = 'project_cache_v3_fp'
const PROJECT_CACHE_TS_KEY = 'project_cache_v3_timestamp'
const LEGACY_PROJECT_CACHE_JSON_KEY = 'project_cache_v2'
const LEGACY_PROJECT_CACHE_TS_KEY = 'project_cache_v2_timestamp'

// 临时调试：扫描字符列表中包含指定笔画组件的字符
async function scanProblemGlyphs(file: IFile) {
  const PROBLEM_NAMES = new Set(['竖撇', '挑捺', '斜钩', '横钩', '横弯钩'])
  const charList = file.characterList ?? []
  if (!charList.length) return
  if (import.meta.env.DEV) { console.log(`[scanProblemGlyphs] 开始扫描 ${charList.length} 个字符...`) }
  const results: Array<{ charText: string; charUuid: string; glyphNames: string[] }> = []
  let lastYield = performance.now()
  for (let i = 0; i < charList.length; i++) {
    const meta = charList[i]
    const ch = await characterDataManager.loadCharacter(file.uuid, meta.uuid)
    if (!ch) continue
    const found: string[] = []
    for (const comp of ch.components) {
      if (comp.type !== 'glyph') continue
      const gc = comp as IGlyphComponent
      const glyph = gc.value as ICustomGlyph
      if (glyph.style !== '字玩标准黑体') continue
      if (PROBLEM_NAMES.has(glyph.name)) found.push(glyph.name)
    }
    if (found.length) {
      results.push({ charText: meta.character.text, charUuid: meta.uuid, glyphNames: found })
      if (import.meta.env.DEV) { console.log(`[scanProblemGlyphs] [${i + 1}/${charList.length}] 找到: "${meta.character.text}" -> ${found.join(', ')}`) }
    }
    const now = performance.now()
    if (now - lastYield >= 16) {
      await new Promise<void>((r) => setTimeout(r, 0))
      lastYield = performance.now()
    }
  }
  if (import.meta.env.DEV) {
    console.log(`[scanProblemGlyphs] 扫描完成，共 ${charList.length} 个字符，找到 ${results.length} 个包含问题笔画的字符:`)
    for (const r of results) {
      console.log(`  字符: "${r.charText}" (${r.charUuid}) -> 笔画: ${r.glyphNames.join(', ')}`)
    }
  }
}

/**
 * 保存/导出时加载字符：优先使用正在编辑的字符（内存中，含最新动效/微交互），
 * 否则读 IndexedDB。修复「编辑中直接导出/保存，动效丢失」问题。
 */
function loadCharacterForSave(file: IFile, metaUuid: string): Promise<ICharacterFileLite | null> {
  const characterStore = useCharacterStore()
  if (characterStore.editingCharacterUUID === metaUuid && characterStore.editingCharacter) {
    return Promise.resolve(characterStore.editingCharacter)
  }
  return characterDataManager.loadCharacter(file.uuid, metaUuid)
}

export class FileHandler {
  /** 记住上一次保存路径（Tauri 环境） */
  private lastSavedPath: string | null = null

  /**
   * 保存 / 另存为 / 导出前：弹出标签输入，取消则中止
   * @returns null 表示用户取消；否则返回 tag 和可选的部分字符过滤列表
   */
  private async ensureProjectTagBeforeSave(): Promise<{ tag: string | null; selectedChars: string[] } | null> {
    const file = this.projectStore.selectedFile
    if (!file) return null
    if (!import.meta.env.DEV) return { tag: file.tag ?? null, selectedChars: [] }
    const { useDialogsStore } = await import('@/stores/dialogs')
    const dialogs = useDialogsStore()
    const result = await dialogs.openProjectTagPrompt(file.tag ?? '')
    if (result === null) return null
    if (result.tag !== null) {
      this.projectStore.updateFile(file.uuid, { tag: result.tag })
    }
    return result
  }

  /**
   * 根据选中的字符列表过滤文件中的 characterList
   */
  private applyCharacterFilter(file: IFile, selectedChars: string[]): IFile {
    if (selectedChars.length === 0) return file
    const charSet = new Set(selectedChars)
    const filtered = R.clone(file)
    filtered.characterList = (file.characterList || []).filter(
      (m) => charSet.has(m.character?.text || ''),
    )
    return filtered
  }

  /**
   * 获取 projectStore（延迟获取，避免在模块加载时调用）
   */
  private get projectStore() {
    return useProjectStore()
  }

  /**
   * 打开工程文件（Web）
   */
  async openFileWeb(): Promise<void> {
    return new Promise((resolve, reject) => {
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = '.fp,.json'
      input.style.display = 'none'

      input.addEventListener('change', async (e: Event) => {
        const target = e.target as HTMLInputElement
        const files = target.files
        if (!files || files.length === 0) {
          reject(new Error('No file selected'))
          return
        }

        const file = files[0]
        const reader = new FileReader()

        reader.onload = async () => {
          try {
            const buf = reader.result as ArrayBuffer
            let projectFile: IFile
            if (isFpProjectFile(buf)) {
              projectFile = await projectLoader.loadProjectFromFpArrayBuffer(buf)
            } else {
              const text = new TextDecoder('utf-8').decode(buf)
              const data = JSON.parse(text)
              projectFile = await projectLoader.loadProject(data)
            }
            
            // 确保 loading 状态已清除
            await new Promise(resolve => {
              requestAnimationFrame(() => {
                setTimeout(() => resolve(undefined), 0)
              })
            })
            
            // 添加到项目列表
            const success = this.projectStore.addFile(projectFile)
            if (success) {
              // 延迟选择文件，确保UI能够响应
              await new Promise(resolve => {
                requestAnimationFrame(() => {
                  setTimeout(() => resolve(undefined), 0)
                })
              })
              
              this.projectStore.selectFile(projectFile.uuid)

              // 临时调试：扫描哪些字符包含了问题笔画组件
              if (import.meta.env.DEV) {
                scanProblemGlyphs(projectFile).catch(console.error)
              }

              resolve()
            } else {
              reject(new Error('Failed to add file'))
            }
          } catch (error) {
            reject(error)
          }
        }

        reader.onerror = () => {
          document.body.removeChild(input)
          reject(new Error('Failed to read file'))
        }

        reader.readAsArrayBuffer(file)
      })

      input.addEventListener('cancel', () => {
        document.body.removeChild(input)
        reject(new Error('File selection cancelled'))
      })

      document.body.appendChild(input)
      input.click()
    })
  }

  /**
   * 打开工程文件（Tauri）
   */
  async openFileTauri(): Promise<void> {
    if (!isTauri()) {
      throw new Error('Not in Tauri environment')
    }

    try {
      const { open } = await import('@tauri-apps/plugin-dialog')
      const file = await open({
        filters: [
          { name: '字玩工程', extensions: ['fp', 'json'] },
          { name: 'JSON', extensions: ['json'] },
        ],
        multiple: false,
      })

      if (!file) {
        throw new Error('No file selected')
      }

      const filePath = typeof file === 'string' ? file : (file as any).path || file
      if (!filePath) {
        throw new Error('No file path available')
      }

      const { readFile } = await import('@tauri-apps/plugin-fs')
      const bytes = await readFile(filePath)
      const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)

      let projectFile: IFile
      if (isFpProjectFile(buf)) {
        projectFile = await projectLoader.loadProjectFromFpArrayBuffer(buf)
      } else {
        const text = new TextDecoder('utf-8').decode(bytes)
        const data = JSON.parse(text)
        projectFile = await projectLoader.loadProject(data)
      }
      
      // 确保 loading 状态已清除
      await new Promise(resolve => {
        requestAnimationFrame(() => {
          setTimeout(() => resolve(undefined), 0)
        })
      })
      
      const success = this.projectStore.addFile(projectFile)
      
      if (success) {
        // 延迟选择文件，确保UI能够响应
        await new Promise(resolve => {
          requestAnimationFrame(() => {
            setTimeout(() => resolve(undefined), 0)
          })
        })
        
        this.projectStore.selectFile(projectFile.uuid)
      } else {
        throw new Error('Failed to add file')
      }
    } catch (error) {
      console.error('Failed to open file:', error)
      throw error
    }
  }

  /**
   * 打开工程文件（自动选择Web或Tauri）
   */
  async openFile(): Promise<void> {
    if (isTauri()) {
      return this.openFileTauri()
    } else {
      return this.openFileWeb()
    }
  }

  /**
   * 从 ArrayBuffer 加载工程（Web 端专用，供 WelcomeLayout 在 user activation 内同步打开文件对话框后调用）。
   * 自动检测 .fp / .json 格式并加载，完成后添加到 projectStore 并选中。
   */
  async loadFromArrayBuffer(buf: ArrayBuffer): Promise<void> {
    let projectFile: IFile
    if (isFpProjectFile(buf)) {
      projectFile = await projectLoader.loadProjectFromFpArrayBuffer(buf)
    } else {
      const text = new TextDecoder('utf-8').decode(buf)
      const data = JSON.parse(text)
      projectFile = await projectLoader.loadProject(data)
    }

    // 确保 loading 状态已清除
    await new Promise((resolve) => {
      requestAnimationFrame(() => {
        setTimeout(() => resolve(undefined), 0)
      })
    })

    const success = this.projectStore.addFile(projectFile)
    if (!success) {
      throw new Error('Failed to add file')
    }

    // 延迟选择文件，确保 UI 响应
    await new Promise((resolve) => {
      requestAnimationFrame(() => {
        setTimeout(() => resolve(undefined), 0)
      })
    })

    this.projectStore.selectFile(projectFile.uuid)

    // 临时调试
    if (import.meta.env.DEV) {
      scanProblemGlyphs(projectFile).catch(console.error)
    }
  }

  /**
   * 保存工程文件（Web）
   */
  async saveFileWeb(): Promise<void> {
    const file = this.projectStore.selectedFile
    if (!file) {
      throw new Error('No file selected')
    }

    // 1. 收集所有数据（带进度条）
    const store = this.projectStore
    const total = file.characterList?.length || 0
    store.loadingMessage = '正在保存工程...'
    store.loadingTotal = total
    store.loadingProgress = 0
    store.loading = true

    try {
      const buf = await this.encodeCurrentProjectToFpBuffer(file, (index) => {
        store.loadingProgress = index
      })
      const blob = new Blob([buf], { type: 'application/octet-stream' })
      const url = URL.createObjectURL(blob)

      const a = document.createElement('a')
      a.href = url
      a.download = `${file.name}.fp`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      
      URL.revokeObjectURL(url)
      
      // 3. 标记为已保存
      this.projectStore.markFileSaved(file.uuid)
    } finally {
      store.loading = false
      try {
        const { characterDataManager } = await import('@/core/storage/CharacterDataManager')
        characterDataManager.forceCleanupAllCache()
      } catch (e) {
        if (import.meta.env.DEV) { console.warn('[saveFileWeb] failed to cleanup character cache:', e) }
      }
    }
  }

  /**
   * 保存工程文件（Tauri）
   */
  async saveFileTauri(): Promise<void> {
    if (!isTauri()) {
      throw new Error('Not in Tauri environment')
    }

    const file = this.projectStore.selectedFile
    if (!file) {
      throw new Error('No file selected')
    }

    try {
      const { save } = await import('@tauri-apps/plugin-dialog')
      const filePath = await save({
        defaultPath: `${file.name}.fp`,
        filters: [{ name: '字玩工程', extensions: ['fp'] }],
      })

      if (!filePath) {
        throw new Error('No file path selected')
      }

      await this.writeProjectFpFile(file, filePath)
      this.projectStore.markFileSaved(file.uuid)
    } catch (error) {
      console.error('Failed to save file:', error)
      throw error
    }
  }

  /**
   * Tauri：保存工程（记忆上一次保存路径，直接覆盖；首次保存时弹出对话框）
   * 注意：对话框必须在 JS 侧调用，不能在 Tauri command 线程中调用原生对话框（macOS 会崩溃）
   */
  async saveProjectTauriRememberPath(): Promise<void> {
    if (!isTauri()) {
      throw new Error('Not in Tauri environment')
    }

    const file = this.projectStore.selectedFile
    if (!file) {
      throw new Error('No file selected')
    }

    const tagResult = await this.ensureProjectTagBeforeSave()
    if (!tagResult) return
    const workingFile = this.applyCharacterFilter(file, tagResult.selectedChars)

    let filePath = this.lastSavedPath

    if (!filePath) {
      // 还没有保存路径，弹出对话框让用户选择
      const { save } = await import('@tauri-apps/plugin-dialog')
      const result = await save({
        defaultPath: `${workingFile.name}.fp`,
        filters: [{ name: '字玩工程', extensions: ['fp'] }],
      })
      if (!result) return // 用户取消
      filePath = result
      this.lastSavedPath = filePath
    }

    await this.writeProjectFpFile(workingFile, filePath)
    this.projectStore.markFileSaved(workingFile.uuid)
  }

  /**
   * Tauri：另存为（每次弹出保存对话框，并更新记忆路径）
   * 注意：对话框必须在 JS 侧调用，不能在 Tauri command 线程中调用原生对话框（macOS 会崩溃）
   */
  async saveProjectTauriAs(): Promise<void> {
    if (!isTauri()) {
      throw new Error('Not in Tauri environment')
    }

    const file = this.projectStore.selectedFile
    if (!file) {
      throw new Error('No file selected')
    }

    const tagResult = await this.ensureProjectTagBeforeSave()
    if (!tagResult) return
    const workingFile = this.applyCharacterFilter(file, tagResult.selectedChars)

    const { save } = await import('@tauri-apps/plugin-dialog')
    const filePath = await save({
      defaultPath: `${workingFile.name}.fp`,
      filters: [{ name: '字玩工程', extensions: ['fp'] }],
    })
    if (!filePath) return // 用户取消

    this.lastSavedPath = filePath

    await this.writeProjectFpFile(workingFile, filePath)
    this.projectStore.markFileSaved(workingFile.uuid)
  }

  /**
   * 保存工程文件（自动选择Web或Tauri）
   */
  async saveFile(): Promise<void> {
    if (isTauri()) {
      return this.saveFileTauri()
    } else {
      return this.saveFileWeb()
    }
  }

  /**
   * 将当前工程缓存到 Web（localForage），用于“缓存工程”功能
   */
  async cacheProjectToWeb(): Promise<void> {
    const file = this.projectStore.selectedFile
    if (!file) {
      throw new Error('No file selected')
    }

    const store = this.projectStore
    const total = file.characterList?.length || 0
    store.loadingMessage = '正在缓存工程...'
    store.loadingTotal = total
    store.loadingProgress = 0
    store.loading = true

    try {
      const buf = await this.encodeCurrentProjectToFpBuffer(file, (index) => {
        store.loadingProgress = index
      })
      await localForage.setItem(PROJECT_CACHE_FP_KEY, buf)
      await localForage.setItem(PROJECT_CACHE_TS_KEY, Date.now())
      await localForage.removeItem(LEGACY_PROJECT_CACHE_JSON_KEY)
      await localForage.removeItem(LEGACY_PROJECT_CACHE_TS_KEY)
    } finally {
      store.loading = false
      try {
        const { characterDataManager } = await import('@/core/storage/CharacterDataManager')
        characterDataManager.forceCleanupAllCache()
      } catch (e) {
        if (import.meta.env.DEV) { console.warn('[cacheProjectToWeb] failed to cleanup character cache:', e) }
      }
    }
  }

  /**
   * 清空工程缓存（Web）
   */
  async clearProjectCache(): Promise<void> {
    await localForage.removeItem(PROJECT_CACHE_FP_KEY)
    await localForage.removeItem(PROJECT_CACHE_TS_KEY)
    await localForage.removeItem(LEGACY_PROJECT_CACHE_JSON_KEY)
    await localForage.removeItem(LEGACY_PROJECT_CACHE_TS_KEY)
  }

  /**
   * 从 Web 缓存同步工程（如果当前没有打开工程）
   */
  async syncProjectFromCache(): Promise<void> {
    if (this.projectStore.hasFiles) {
      throw new Error('当前已存在打开的工程，请先关闭工程再同步缓存。')
    }

    const fpBuf = await localForage.getItem<ArrayBuffer | null>(PROJECT_CACHE_FP_KEY)
    let file: IFile
    if (fpBuf && fpBuf.byteLength > 0) {
      file = await projectLoader.loadProjectFromFpArrayBuffer(fpBuf)
    } else {
      const json = await localForage.getItem<string | null>(LEGACY_PROJECT_CACHE_JSON_KEY)
      if (!json) {
        throw new Error('暂无可用的工程缓存。')
      }
      const data = JSON.parse(json)
      file = await projectLoader.loadProject(data)
    }
    const success = this.projectStore.addFile(file)
    if (success) {
      this.projectStore.selectFile(file.uuid)
    } else {
      throw new Error('Failed to add file from cache')
    }
  }

  /**
   * 导出工程（左侧”导出工程”按钮）
   * - Web：触发浏览器下载（先全量序列化，小工程可接受）
   * - Tauri：流式写入文件（逐字符序列化，避免大工程 OOM 崩溃）
   */
  async exportProject(): Promise<void> {
    const file = this.projectStore.selectedFile
    if (!file) {
      throw new Error('No file selected')
    }

    const tagResult = await this.ensureProjectTagBeforeSave()
    if (!tagResult) return
    const workingFile = this.applyCharacterFilter(file, tagResult.selectedChars)

    if (isTauri()) {
      const { save } = await import('@tauri-apps/plugin-dialog')
      const filePath = await save({
        defaultPath: `${workingFile.name}.fp`,
        filters: [{ name: '字玩工程', extensions: ['fp'] }],
      })
      if (!filePath) return
      await this.writeProjectFpFile(workingFile, filePath)
    } else {
      const store = this.projectStore
      const total = workingFile.characterList?.length || 0
      store.loadingMessage = '正在导出工程...'
      store.loadingTotal = total
      store.loadingProgress = 0
      store.loading = true

      try {
        const buf = await this.encodeCurrentProjectToFpBuffer(workingFile, (index) => {
          store.loadingProgress = index
        })
        const blob = new Blob([buf], { type: 'application/octet-stream' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `${workingFile.name}.fp`
        document.body.appendChild(a)
        a.click()
        document.body.removeChild(a)
        URL.revokeObjectURL(url)
      } finally {
        store.loading = false
        try {
          const { characterDataManager } = await import('@/core/storage/CharacterDataManager')
          characterDataManager.forceCleanupAllCache()
        } catch (e) {
          if (import.meta.env.DEV) { console.warn('[exportProject] failed to cleanup character cache:', e) }
        }
      }
    }
  }

  /**
   * 导出为 JSON（流式/全量，备用互通或调试；主「导出工程」使用 `.fp`）
   */
  async exportProjectAsJson(): Promise<void> {
    const file = this.projectStore.selectedFile
    if (!file) {
      throw new Error('No file selected')
    }

    const tagResult = await this.ensureProjectTagBeforeSave()
    if (!tagResult) return
    const workingFile = this.applyCharacterFilter(file, tagResult.selectedChars)

    if (isTauri()) {
      const { save } = await import('@tauri-apps/plugin-dialog')
      const filePath = await save({
        defaultPath: `${workingFile.name}.json`,
        filters: [{ name: 'JSON', extensions: ['json'] }],
      })
      if (!filePath) return
      await this.writeProjectStream(workingFile, filePath)
    } else {
      const store = this.projectStore
      const total = workingFile.characterList?.length || 0
      store.loadingMessage = '正在导出 JSON...'
      store.loadingTotal = total
      store.loadingProgress = 0
      store.loading = true
      try {
        const projectData = await this.serializeProjectData(workingFile, (index) => {
          store.loadingProgress = index
        })
        this.logProjectDataSummary(projectData)
        const json = JSON.stringify(projectData)
        const blob = new Blob([json], { type: 'application/json' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `${workingFile.name}.json`
        document.body.appendChild(a)
        a.click()
        document.body.removeChild(a)
        URL.revokeObjectURL(url)
      } finally {
        store.loading = false
        try {
          const { characterDataManager } = await import('@/core/storage/CharacterDataManager')
          characterDataManager.forceCleanupAllCache()
        } catch (e) {
          if (import.meta.env.DEV) { console.warn('[exportProjectAsJson] failed to cleanup character cache:', e) }
        }
      }
    }
  }

  /** 与 encodeFpFile / 流式保存共用的工程头（buildFpzHeaderProject） */
  private buildFpHeaderWrapForSave(file: IFile): FpHeaderWrap {
    const list = file.characterList || []
    const fullProjectForHeader: Record<string, unknown> = {
      version: '2.0',
      file: {
        uuid: file.uuid,
        name: file.name,
        tag: file.tag ?? '',
        width: file.width,
        height: file.height,
        saved: true,
        iconsCount: file.iconsCount,
        fontSettings: file.fontSettings,
        characterList: list,
        variants: file.variants,
        applications: file.applications,
        // 背景字面框配置持久化（背景字体提示为纯内存，绝不写入工程文件）
        faceBox: file.faceBox,
      },
      glyphs: file.glyphs,
      stroke_glyphs: file.stroke_glyphs,
      radical_glyphs: file.radical_glyphs,
      comp_glyphs: file.comp_glyphs,
      constants: file.constants || [],
    }
    const headerProject = buildFpzHeaderProject(fullProjectForHeader)
    return {
      fpVersion: 1,
      characterCount: list.length,
      flags: FP_FLAG_SEMANTIC_STRIP,
      project: headerProject,
    }
  }

  private createGlyphBundleJsonForSave(file: IFile): string {
    return JSON.stringify({
      glyphs: this.cleanupGlyphArray(file.glyphs),
      stroke_glyphs: this.cleanupGlyphArray(file.stroke_glyphs),
      radical_glyphs: this.cleanupGlyphArray(file.radical_glyphs),
      comp_glyphs: this.cleanupGlyphArray(file.comp_glyphs),
    })
  }

  /**
   * 编码当前工程为 `.fp`（语义裁剪 + gzip 分块 + 尾部字形 gzip）
   * Web / 导出下载等：仍整包进内存；Tauri 主保存请用 writeProjectFpFileToPathStreaming。
   */
  private async encodeCurrentProjectToFpBuffer(
    file: IFile,
    onCharacterProgress?: (index: number) => void,
  ): Promise<ArrayBuffer> {
    const { characterDataManager } = await import('@/core/storage/CharacterDataManager')
    const list = file.characterList || []
    const headerWrap = this.buildFpHeaderWrapForSave(file)
    const characterChunks: Uint8Array[] = []
    const tocMeta: EncodeFpTocMeta[] = []
    for (let i = 0; i < list.length; i++) {
      const metadata = list[i]!
      const char = await loadCharacterForSave(file, metadata.uuid)
      const plain = char ? this.plainCharacter(char) : metadata
      const stripped = stripCharacterForTemplate(plain as Record<string, unknown>, {
        stripGlyphParameterEnumOptions: false,
        stripTodoScript: false,
      })
      const json = JSON.stringify(stripped)
      const gz = await gzipCompressBytes(new TextEncoder().encode(json))
      characterChunks.push(gz)
      tocMeta.push({
        uuid: String(stripped.uuid ?? ''),
        unicode: unicodeToCodePoint(stripped),
      })
      if (onCharacterProgress) onCharacterProgress(i + 1)
    }
    const glyphBundleJson = this.createGlyphBundleJsonForSave(file)
    const fpBuffer = await encodeFpFile({ headerWrap, characterChunks, tocMeta, glyphBundleJson })
    const publicKey = await getPublicKey()
    return encryptFile(fpBuffer, publicKey)
  }

  /**
   * Tauri：流式写入 `.fp`——逐字 gzip 写入临时载荷文件，组装后加密写入目标。
   */
  private async writeProjectFpFileToPathStreaming(
    file: IFile,
    filePath: string,
    onCharacterProgress?: (index: number) => void,
  ): Promise<void> {
    const t0 = performance.now()
    const log = async (msg: string) => {
      try {
        const { invoke } = await import('@tauri-apps/api/core')
        await invoke('log_diagnostic', { msg: `[SAVE] ${msg}` })
      } catch {}
    }
    await log(`start save, chars=${file.characterList?.length || 0} path=${filePath}`)

    const { open, remove, writeFile, mkdir } = await import('@tauri-apps/plugin-fs')
    const { join, appLocalDataDir } = await import('@tauri-apps/api/path')
    const { characterDataManager } = await import('@/core/storage/CharacterDataManager')

    const headerWrap = this.buildFpHeaderWrapForSave(file)
    const glyphBundleJson = this.createGlyphBundleJsonForSave(file)
    const list = file.characterList || []

    if (list.length === 0) {
      const toc = buildFpTocEntries([], [])
      const prefix = encodeFpHeaderTocPrefix(headerWrap, toc)
      const glyphGzip = await gzipCompressBytes(new TextEncoder().encode(glyphBundleJson))
      const out = new Uint8Array(prefix.length + glyphGzip.length)
      out.set(prefix, 0)
      out.set(glyphGzip, prefix.length)
      const publicKey = await getPublicKey()
      const encrypted = await encryptFile(out.buffer, publicKey)
      await writeFile(filePath, new Uint8Array(encrypted))
      return
    }

    // 必须与保存路径同卷的逻辑去掉：同目录往往在 Downloads 等位置，Tauri `$DOWNLOAD` 与真实绝对路径不一致会导致 fs:scope 拒绝 `open`。
    // 放到 AppLocalData（$APPDATA）下，与 capabilities 中的 `$APPDATA/**` 一致。
    const appData = await appLocalDataDir()
    const payloadDir = await join(appData, 'fp-save-payload')
    await mkdir(payloadDir, { recursive: true })
    const payloadTempPath = await join(payloadDir, `payload-${genUUID()}.tmp`)

    let payloadOut: Awaited<ReturnType<typeof open>> | null = null
    try {
      payloadOut = await open(payloadTempPath, { write: true, create: true, truncate: true })
      const compressedLengths: number[] = []
      const tocMeta: EncodeFpTocMeta[] = []

      for (let i = 0; i < list.length; i++) {
        const metadata = list[i]!
        const char = await loadCharacterForSave(file, metadata.uuid)
        const plain = char ? this.plainCharacter(char) : metadata
        const stripped = stripCharacterForTemplate(plain as Record<string, unknown>, {
          stripGlyphParameterEnumOptions: false,
          stripTodoScript: false,
        })
        const json = JSON.stringify(stripped)
        const gz = await gzipCompressBytes(new TextEncoder().encode(json))
        const written = await payloadOut.write(gz)
        // 每 50 个字符 yield 一次，防止事件队列饿死
        if (i % 50 === 49) {
          await new Promise(resolve => setTimeout(resolve, 0))
        }
        if (written !== gz.byteLength) {
          throw new Error(`FP streaming save: short write on payload (${written}/${gz.byteLength})`)
        }
        compressedLengths.push(gz.length)
        tocMeta.push({
          uuid: String(stripped.uuid ?? ''),
          unicode: unicodeToCodePoint(stripped),
        })
        if (onCharacterProgress) onCharacterProgress(i + 1)
      }
      await payloadOut.close()
      payloadOut = null

      await log(`payload done: ${list.length} chars, ${((performance.now() - t0) / 1000).toFixed(1)}s elapsed`)

      const toc = buildFpTocEntries(tocMeta, compressedLengths)
      const prefix = encodeFpHeaderTocPrefix(headerWrap, toc)
      const glyphGzip = await gzipCompressBytes(new TextEncoder().encode(glyphBundleJson))

      // Read temp payload file and assemble full FP binary
      const { readFile } = await import('@tauri-apps/plugin-fs')
      const tRead = performance.now()
      const payloadBytes = await readFile(payloadTempPath)
      await log(`read payload: ${(payloadBytes.length / 1024 / 1024).toFixed(1)}MB, ${((performance.now() - tRead) / 1000).toFixed(1)}s`)

      const totalLen = prefix.length + payloadBytes.length + glyphGzip.length
      const fullFp = new Uint8Array(totalLen)
      fullFp.set(prefix, 0)
      fullFp.set(payloadBytes, prefix.length)
      fullFp.set(glyphGzip, prefix.length + payloadBytes.length)

      // Encrypt and write — yield before heavy crypto to prevent main thread beachball
      await new Promise(resolve => setTimeout(resolve, 0))
      const publicKey = await getPublicKey()
      const tEncrypt = performance.now()
      await log(`encrypt start: ${(fullFp.length / 1024 / 1024).toFixed(1)}MB`)
      const encrypted = await encryptFile(fullFp.buffer, publicKey)
      await log(`encrypt done: ${((performance.now() - tEncrypt) / 1000).toFixed(1)}s`)
      await new Promise(resolve => setTimeout(resolve, 0))
      const tWrite = performance.now()
      await writeFile(filePath, new Uint8Array(encrypted))
      await log(`write done: ${((performance.now() - tWrite) / 1000).toFixed(1)}s, total: ${((performance.now() - t0) / 1000).toFixed(1)}s`)
    } finally {
      if (payloadOut) {
        try {
          await payloadOut.close()
        } catch {
          /* ignore */
        }
      }
      try {
        await remove(payloadTempPath)
      } catch {
        /* ignore: may not exist */
      }
    }
  }

  /** Tauri：将 `.fp` 二进制写入磁盘 */
  private async writeProjectFpFile(file: IFile, filePath: string): Promise<void> {
    const store = this.projectStore
    store.loadingMessage = '正在保存工程...'
    store.loadingProgress = 0
    store.loadingTotal = file.characterList?.length || 0
    store.loading = true
    try {
      await this.writeProjectFpFileToPathStreaming(file, filePath, (i) => {
        store.loadingProgress = i
      })
    } finally {
      store.loading = false
    }
  }

  /**
   * Tauri 专用：流式写入工程 JSON
   *
   * 大工程（7000字+）序列化为一个完整 JSON 字符串会消耗数百 MB 内存，
   * 导致 WKWebView 进程 OOM 崩溃。此方法逐字符从 IndexedDB 读取并写入文件，
   * 内存中同时只有一个字符的数据，彻底避免 OOM。
   *
   * 使用 invoke('write_file_chunk') Rust 命令，该命令内部使用 write_all
   * 保证每个 chunk 完整写入，避免 plugin-fs FileHandle.write() 可能的部分写入。
   */
  private async writeProjectStream(file: any, filePath: string): Promise<void> {
    const { characterDataManager } = await import('@/core/storage/CharacterDataManager')
    const { writeTextFile } = await import('@tauri-apps/plugin-fs')
    const store = this.projectStore

    const characterList: any[] = file.characterList || []
    const total = characterList.length

    // 显示进度条
    store.loadingMessage = '正在保存工程...'
    store.loadingProgress = 0
    store.loadingTotal = total
    store.loading = true

    // 缓冲区：积累到 64KB 再 flush，减少 IPC 往返次数
    // 第一次写入截断创建文件，后续 append: true 追加
    // writeTextFile 内部使用 write_all，保证不会发生部分写入导致 JSON 损坏
    const FLUSH_SIZE = 64 * 1024
    let pending = ''
    let firstChunk = true

    const flush = async () => {
      if (pending.length === 0) return
      if (firstChunk) {
        await writeTextFile(filePath, pending)
        firstChunk = false
      } else {
        await writeTextFile(filePath, pending, { append: true })
      }
      pending = ''
    }

    const write = async (s: string) => {
      pending += s
      if (pending.length >= FLUSH_SIZE) {
        await flush()
      }
    }

    try {
      // 字形数组（通常远少于字符数，一次性序列化即可）
      const glyphs = this.cleanupGlyphArray(file.glyphs)
      const strokeGlyphs = this.cleanupGlyphArray(file.stroke_glyphs)
      const radicalGlyphs = this.cleanupGlyphArray(file.radical_glyphs)
      const compGlyphs = this.cleanupGlyphArray(file.comp_glyphs)

      // 写入 JSON 头部：顶层对象和 file 对象
      await write('{"version":"2.0","file":{')
      await write('"uuid":' + JSON.stringify(file.uuid) + ',')
      await write('"name":' + JSON.stringify(file.name) + ',')
      await write('"width":' + JSON.stringify(file.width ?? null) + ',')
      await write('"height":' + JSON.stringify(file.height ?? null) + ',')
      await write('"saved":true,')
      await write('"iconsCount":' + JSON.stringify(file.iconsCount ?? 0) + ',')
      await write('"fontSettings":' + JSON.stringify(file.fontSettings ?? null) + ',')
      await write('"variants":' + JSON.stringify(file.variants ?? null) + ',')
      await write('"tag":' + JSON.stringify(file.tag ?? '') + ',')
      await write('"characterList":[')

      // 逐字符流式写入（核心：每个字符序列化后立即写入并释放内存）
      let firstChar = true
      for (let i = 0; i < characterList.length; i++) {
        const metadata = characterList[i]
        const char = await loadCharacterForSave(file, metadata.uuid)
        if (!firstChar) await write(',')
        firstChar = false
        if (char) {
          await write(JSON.stringify(this.plainCharacter(char)))
        } else {
          if (import.meta.env.DEV) { console.warn(`[writeProjectStream] missing character ${metadata.uuid}, using metadata`) }
          await write(JSON.stringify(metadata))
        }

        // 更新进度
        store.loadingProgress = i + 1
      }

      // 关闭 characterList 和 file 对象，并准备写顶层其他字段
      await write(']},')

      // 写入字形数组（逐条写入，防止字形数组也过大）
      const glyphGroups: [string, any[]][] = [
        ['glyphs', glyphs],
        ['stroke_glyphs', strokeGlyphs],
        ['radical_glyphs', radicalGlyphs],
        ['comp_glyphs', compGlyphs],
      ]

      for (let gi = 0; gi < glyphGroups.length; gi++) {
        const [key, arr] = glyphGroups[gi]
        await write(`"${key}":[`)
        let firstGlyph = true
        for (const g of arr) {
          if (!firstGlyph) await write(',')
          firstGlyph = false
          await write(JSON.stringify(g))
        }
        await write('],')
      }

      // constants，最后闭合根对象
      await write('"constants":' + JSON.stringify(file.constants ?? []) + '}')

      await flush()
    } finally {
      store.loading = false
    }
  }

  /**
   * 序列化工程数据（适用于小工程或 Web 环境）
   * 大工程在 Tauri 端请改用 writeProjectStream，避免全量 JSON 导致 OOM。
   */
  private async serializeProjectData(
    file: any,
    onCharacterProgress?: (index: number) => void,
  ): Promise<any> {
    const { characterDataManager } = await import('@/core/storage/CharacterDataManager')

    const characterList: any[] = []
    const list: any[] = file.characterList || []
    for (let i = 0; i < list.length; i++) {
      const metadata = list[i]
      const character = await loadCharacterForSave(file, metadata.uuid)
      if (character) {
        characterList.push(this.plainCharacter(character))
      } else {
        if (import.meta.env.DEV) { console.warn(`Failed to load character ${metadata.uuid} from IndexedDB`) }
      }
      if (onCharacterProgress) {
        onCharacterProgress(i + 1)
      }
    }

    return {
      version: '2.0',
      file: {
        uuid: file.uuid,
        name: file.name,
        tag: file.tag ?? '',
        width: file.width,
        height: file.height,
        saved: true,
        iconsCount: file.iconsCount,
        fontSettings: file.fontSettings,
        characterList,
        variants: file.variants,
        applications: file.applications,
      },
      glyphs: this.cleanupGlyphArray(file.glyphs),
      stroke_glyphs: this.cleanupGlyphArray(file.stroke_glyphs),
      radical_glyphs: this.cleanupGlyphArray(file.radical_glyphs),
      comp_glyphs: this.cleanupGlyphArray(file.comp_glyphs),
      constants: file.constants || [],
    }
  }

  /** 清理组件运行时缓存字段（contour / preview 等）——共享实现见 snapshotSerializer */
  private cleanupGlyphComponents(components: any[]): any[] {
    return stripGlyphComponents(components)
  }

  /** 清理字形数组运行时缓存字段——共享实现见 snapshotSerializer */
  private cleanupGlyphArray(glyphs: any[] | undefined): any[] {
    return stripGlyphArray(glyphs)
  }

  /**
   * 调试用：输出工程数据的概要信息（不会打印完整数据）
   */
  private logProjectDataSummary(projectData: any): void {
    try {
      const file = projectData?.file || {}
      const glyphs = projectData?.glyphs || []
      const strokeGlyphs = projectData?.stroke_glyphs || []
      const radicalGlyphs = projectData?.radical_glyphs || []
      const compGlyphs = projectData?.comp_glyphs || []
      const constants = projectData?.constants || []

      const characterList = file.characterList || []

      // 找一个有真实文字的字符（跳过 .notdef / space 等空字符）
      const meaningfulChar = characterList.find((ch: any) => {
        const text = ch?.character?.text
        return text && text.trim() !== '' && text !== '.notdef'
      })
      const sampleGlyph = glyphs[0]

      console.log('[FileHandler.exportProject] project summary:', {
        version: projectData?.version,
        file: {
          uuid: file.uuid,
          name: file.name,
          width: file.width,
          height: file.height,
          iconsCount: file.iconsCount,
          characterCount: characterList.length,
        },
        glyphCounts: {
          glyphs: glyphs.length,
          stroke_glyphs: strokeGlyphs.length,
          radical_glyphs: radicalGlyphs.length,
          comp_glyphs: compGlyphs.length,
        },
        constantsCount: constants.length,
        sampleCharacterText: meaningfulChar?.character?.text,
        sampleCharacterKeys: meaningfulChar ? Object.keys(meaningfulChar) : [],
        sampleGlyphKeys: sampleGlyph ? Object.keys(sampleGlyph) : [],
      })

      // 估算一个小样本 JSON 的长度，帮助判断整体规模
      const sampleData = {
        version: projectData?.version,
        file: {
          ...file,
          characterList: characterList.slice(0, 3),
        },
        glyphs: glyphs.slice(0, 3),
        stroke_glyphs: strokeGlyphs.slice(0, 3),
        radical_glyphs: radicalGlyphs.slice(0, 3),
        comp_glyphs: compGlyphs.slice(0, 3),
        constants: constants.slice(0, 10),
      }
      const sampleJson = JSON.stringify(sampleData)
      if (import.meta.env.DEV) { console.log('[FileHandler.exportProject] sample JSON length (3 chars / 3 glyphs):', sampleJson.length) }
    } catch (e) {
      if (import.meta.env.DEV) { console.warn('[FileHandler.exportProject] logProjectDataSummary failed:', e) }
    }
  }

  /**
   * 调试用：更细致地检查是否还残留 contour / preview / _o 等大字段
   * 只抽样前若干个字符和字形，避免再次触发性能问题
   */
  private logProjectDataDetails(projectData: any): void {
    try {
      const file = projectData?.file || {}
      const characterList = file.characterList || []
      const glyphs = projectData?.glyphs || []

      const checkComponents = (components: any[]) => {
        let hasContour = false
        let hasPreview = false
        let hasO = false

        for (const comp of components || []) {
          if (!comp || !comp.value) continue
          const v = comp.value
          if (v.contour !== undefined) hasContour = true
          if (v.preview !== undefined) hasPreview = true
          if (v.contour2 !== undefined) hasPreview = true
          if ('_o' in comp) hasO = true
          if (comp.type === 'glyph' && v.components) {
            const nested = checkComponents(v.components)
            hasContour = hasContour || nested.hasContour
            hasPreview = hasPreview || nested.hasPreview
            hasO = hasO || nested.hasO
          }
        }

        return { hasContour, hasPreview, hasO }
      }

      // 抽样前若干字符（优先找有文字内容的，例如“测”等）
      const charSampleSize = Math.min(20, characterList.length)
      let charHasContour = false
      let charHasPreview = false
      const charSamples: Array<{ text: string; keys: string[] }> = []
      for (let i = 0; i < charSampleSize; i++) {
        const ch = characterList[i]
        const text = ch?.character?.text
        if (text) {
          charSamples.push({
            text,
            keys: Object.keys(ch),
          })
        }
        if (!ch?.components) continue
        const res = checkComponents(ch.components)
        charHasContour = charHasContour || res.hasContour
        charHasPreview = charHasPreview || res.hasPreview
      }

      // 抽样前若干字形
      const glyphSampleSize = Math.min(20, glyphs.length)
      let glyphHasContour = false
      let glyphHasPreview = false
      let glyphHasO = false
      const glyphSamples: Array<{ name: string; keys: string[] }> = []
      for (let i = 0; i < glyphSampleSize; i++) {
        const g = glyphs[i]
        if (g?.name) {
          glyphSamples.push({
            name: g.name,
            keys: Object.keys(g),
          })
        }
        if (!g?.components) continue
        const res = checkComponents(g.components)
        glyphHasContour = glyphHasContour || res.hasContour
        glyphHasPreview = glyphHasPreview || res.hasPreview
        glyphHasO = glyphHasO || res.hasO
      }

      console.log('[FileHandler.exportProject] detail check:', {
        sampledCharacters: charSampleSize,
        sampledGlyphs: glyphSampleSize,
        characterSamples: charSamples.slice(0, 5),
        glyphSamples: glyphSamples.slice(0, 5),
        characterSampleHasContourField: charHasContour,
        characterSampleHasPreviewField: charHasPreview,
        glyphSampleHasContourField: glyphHasContour,
        glyphSampleHasPreviewField: glyphHasPreview,
        glyphSampleHasOField: glyphHasO,
      })
    } catch (e) {
      if (import.meta.env.DEV) { console.warn('[FileHandler.exportProject] logProjectDataDetails failed:', e) }
    }
  }

  /**
   * 清理字符数据中的运行时缓存（contour/preview）和 IndexedDB 引用
   * 
   * 注意：
   * 1. 调用此方法时，character 参数应该是完整的 ICharacterFileLite（已从 IndexedDB 加载）
   * 2. ICharacterFileLite 包含所有必要数据：components, groups, orderedList, view, info, script 等
   * 3. 但组件中可能包含运行时计算的 contour/preview 缓存（临时数据，不应保存）
   * 4. contourRef/previewRef 是 IndexedDB 引用，不应保存到工程文件
   * 
   * @param character 完整的 ICharacterFileLite（从 IndexedDB 加载）
   * @returns 清理后的字符数据（可序列化）
   */
  private plainCharacter(character: any): any {
    // 深拷贝字符数据，避免修改原始数据
    const data: any = {
      uuid: character.uuid,
      type: character.type,
      character: character.character,
      components: (character.components || []).map((component: any) => {
        // 清理组件中的运行时缓存数据
        const cleanComponent = { ...component }
        
        // 清理组件 value 中的 contour 和 preview（运行时计算的缓存）
        if (cleanComponent.value) {
          const cleanValue = { ...cleanComponent.value }
          
          // 移除所有组件类型中可能存在的 contour/preview
          if ('contour' in cleanValue) {
            delete cleanValue.contour
          }
          if ('preview' in cleanValue) {
            delete cleanValue.preview
          }
          
          // 对于图片组件，移除运行时数据
          if (cleanValue.img) {
            delete cleanValue.img
          }
          if (cleanValue.originImg) {
            delete cleanValue.originImg
          }
          if (cleanValue.pixels) {
            delete cleanValue.pixels
          }
          
          cleanComponent.value = cleanValue
        }
        
        return cleanComponent
      }),
      groups: character.groups || [],
      orderedList: character.orderedList || [],
      view: character.view || { zoom: 100, translateX: 0, translateY: 0 },
      selectedComponentsUUIDs: character.selectedComponentsUUIDs || [],
    }

    // 可选字段
    if (character.script) {
      data.script = character.script
    }
    if (character.parameters && character.parameters.length > 0) {
      data.parameters = character.parameters
    }
    if (character.info) {
      data.info = character.info
    }
    if (character.glyph_script) {
      data.glyph_script = character.glyph_script
    }
    if (character.selectedComponentsTree) {
      data.selectedComponentsTree = character.selectedComponentsTree
    }
    // 动效与微交互：随工程保存/导出（JSON 安全），丢失会导致动效数据无法随工程携带
    if (character.animations && character.animations.length > 0) {
      data.animations = character.animations
    }
    if (character.microInteractions && character.microInteractions.length > 0) {
      data.microInteractions = character.microInteractions
    }

    // 注意：不保存 contourRef/previewRef，这些是 IndexedDB 的引用
    // 保存时，工程文件应该只包含可序列化的数据，不包含 IndexedDB 引用

    return data
  }

  /**
   * 创建新工程
   * @param config 工程配置
   * @returns 创建的工程文件
   */
  async createProject(config: ProjectConfig) {
    // 检查是否已有工程打开
    if (this.projectStore.hasFiles) {
      throw new Error('目前字玩仅支持同时编辑一个工程，请关闭当前工程再新建。注意，关闭工程前请保存工程以避免数据丢失。')
    }

    // 创建工程
    const project = await projectCreator.createProject(config)
    return project
  }
}

// 导出单例
export const fileHandler = new FileHandler()

