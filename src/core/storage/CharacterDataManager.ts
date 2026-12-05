/**
 * 字符数据管理器
 * 负责从IndexedDB按需加载字符数据，减少内存占用
 */

import { indexedDBManager } from './IndexedDBManager'
import type { ICharacterFileLite, ICharacterFileMetadata } from '../types'

/**
 * 图片组件重载水合: 保存时只保留 value.data (dataURL)，运行时 img 会被清理。
 * 从 IndexedDB 加载字符时据此重建 HTMLImageElement，保证画布可正常 drawImage。
 */
function loadDataUrlImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('图片组件水合失败: dataURL 无法解码'))
    img.src = dataUrl
  })
}

async function hydratePictureComponents(character: ICharacterFileLite): Promise<void> {
  const components = character?.components as unknown as any[] | undefined
  if (!Array.isArray(components)) return
  for (const component of components) {
    if (!component || component.type !== 'picture') continue
    const value = component.value as any
    if (!value || typeof value.data !== 'string' || !value.data) continue
    if (value.img instanceof HTMLImageElement) continue
    try {
      value.img = await loadDataUrlImage(value.data)
    } catch (err) {
      if (import.meta.env.DEV) {
        console.warn('[CharacterDataManager] picture hydration failed:', err)
      }
    }
  }
}

export class CharacterDataManager {
  private static instance: CharacterDataManager
  private cache: Map<string, ICharacterFileLite> = new Map()
  private cacheAccessTime: Map<string, number> = new Map() // 记录访问时间，用于 LRU
  private loadingPromises: Map<string, Promise<ICharacterFileLite | null>> = new Map()
  private readonly MAX_CACHE_SIZE = 30 // 最多缓存30个字符数据（减少内存占用）

  private constructor() {}

  static getInstance(): CharacterDataManager {
    if (!CharacterDataManager.instance) {
      CharacterDataManager.instance = new CharacterDataManager()
    }
    return CharacterDataManager.instance
  }

  /**
   * 生成字符数据的IndexedDB键
   */
  private static generateCharacterKey(fileUUID: string, characterUUID: string): string {
    return `character_${fileUUID}_${characterUUID}`
  }

  /**
   * 批量存储字符数据到IndexedDB
   * - 分块单事务批量写（此前一次发起全部 setItem，数千个串行事务 + 结构化克隆队列造成长时间卡顿与内存尖峰）
   * - 每块之间让出事件循环并回调进度，供导入进度条使用
   */
  async storeCharacters(
    fileUUID: string,
    characters: ICharacterFileLite[],
    onProgress?: (done: number, total: number) => void,
  ): Promise<void> {
    const CHUNK = 200
    const total = characters.length
    let done = 0
    for (let i = 0; i < characters.length; i += CHUNK) {
      const slice = characters.slice(i, i + CHUNK)
      const entries = slice.map((character) => [
        CharacterDataManager.generateCharacterKey(fileUUID, character.uuid),
        character,
      ] as [string, ICharacterFileLite])
      await indexedDBManager.bulkSet(entries)
      done += slice.length
      onProgress?.(done, total)
      // 让出事件循环：写入期间 UI 进度条可刷新
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
    }
  }

  /**
   * 从IndexedDB加载字符数据
   */
  async loadCharacter(fileUUID: string, characterUUID: string): Promise<ICharacterFileLite | null> {
    // 检查缓存
    const cacheKey = `${fileUUID}_${characterUUID}`
    if (this.cache.has(cacheKey)) {
      // 更新访问时间（LRU）
      this.cacheAccessTime.set(cacheKey, Date.now())
      return this.cache.get(cacheKey)!
    }

    // 检查是否正在加载
    if (this.loadingPromises.has(cacheKey)) {
      return await this.loadingPromises.get(cacheKey)!
    }

    // 开始加载
    const loadPromise = this.doLoadCharacter(fileUUID, characterUUID, cacheKey)
    this.loadingPromises.set(cacheKey, loadPromise)

    try {
      const character = await loadPromise
      return character
    } finally {
      this.loadingPromises.delete(cacheKey)
    }
  }

  /**
   * 实际加载字符数据
   */
  private async doLoadCharacter(
    fileUUID: string,
    characterUUID: string,
    cacheKey: string
  ): Promise<ICharacterFileLite | null> {
    const key = CharacterDataManager.generateCharacterKey(fileUUID, characterUUID)
    const character = await indexedDBManager.get<ICharacterFileLite>(key)

    if (character) {
      // 图片组件水合（img 在存储时被清理，从 data 重建）
      await hydratePictureComponents(character)
      // 添加到缓存
      this.addToCache(cacheKey, character)
      return character
    }

    return null
  }

  /**
   * 添加到缓存（LRU策略）
   */
  private addToCache(key: string, character: ICharacterFileLite): void {
    // 如果缓存已满，删除最久未使用的
    if (this.cache.size >= this.MAX_CACHE_SIZE) {
      this.evictLRU()
    }
    this.cache.set(key, character)
    this.cacheAccessTime.set(key, Date.now())
  }
  
  /**
   * 移除最久未使用的缓存（LRU 策略）
   */
  private evictLRU(): void {
    let oldestKey: string | null = null
    let oldestTime = Infinity
    
    for (const [key, time] of this.cacheAccessTime.entries()) {
      if (time < oldestTime) {
        oldestTime = time
        oldestKey = key
      }
    }
    
    if (oldestKey) {
      this.cache.delete(oldestKey)
      this.cacheAccessTime.delete(oldestKey)
    }
  }
  
  /**
   * 清理不可见的字符数据缓存
   */
  cleanupInvisible(visibleUUIDs: Set<string>, fileUUID: string): void {
    const toRemove: string[] = []
    for (const [key] of this.cache) {
      // key 格式: fileUUID_characterUUID
      const parts = key.split('_')
      if (parts.length >= 2 && parts[0] === fileUUID) {
        const characterUUID = parts.slice(1).join('_')
        if (!visibleUUIDs.has(characterUUID)) {
          toRemove.push(key)
        }
      }
    }
    toRemove.forEach(key => {
      this.cache.delete(key)
      this.cacheAccessTime.delete(key)
    })
    
    // 如果缓存仍然超过限制，使用 LRU 策略清理
    if (this.cache.size > this.MAX_CACHE_SIZE) {
      const excess = this.cache.size - this.MAX_CACHE_SIZE
      for (let i = 0; i < excess; i++) {
        this.evictLRU()
      }
    }
  }
  
  /**
   * 强制清理所有缓存（用于内存压力大时）
   */
  forceCleanupAllCache(): void {
    this.cache.clear()
    this.cacheAccessTime.clear()
  }

  /**
   * 批量加载字符数据
   */
  async loadCharacters(fileUUID: string, characterUUIDs: string[]): Promise<Map<string, ICharacterFileLite>> {
    const results = new Map<string, ICharacterFileLite>()
    const promises = characterUUIDs.map(async (uuid) => {
      const character = await this.loadCharacter(fileUUID, uuid)
      if (character) {
        results.set(uuid, character)
      }
    })
    await Promise.all(promises)
    return results
  }

  /**
   * 更新字符数据（同时更新缓存和IndexedDB）
   * 先同步更新内存缓存，再异步写入IndexedDB，避免 loadCharacter 竞态读到旧数据
   */
  async updateCharacter(fileUUID: string, character: ICharacterFileLite): Promise<void> {
    const key = CharacterDataManager.generateCharacterKey(fileUUID, character.uuid)
    const cacheKey = `${fileUUID}_${character.uuid}`

    // 先同步更新内存缓存（无论之前是否存在），避免后续 loadCharacter 读到旧数据
    this.addToCache(cacheKey, character)

    // 再异步更新IndexedDB
    await indexedDBManager.set(key, character)
  }

  /**
   * 删除字符数据
   */
  async deleteCharacter(fileUUID: string, characterUUID: string): Promise<void> {
    const key = CharacterDataManager.generateCharacterKey(fileUUID, characterUUID)
    const cacheKey = `${fileUUID}_${characterUUID}`

    // 从IndexedDB删除
    await indexedDBManager.remove(key)

    // 从缓存删除
    this.cache.delete(cacheKey)
  }

  /**
   * 清空文件的所有字符数据。
   * 打开工程前调用：避免旧会话遗留的 IndexedDB 记录在新数据写入完成前
   * 先渲染成旧预览（列表打开后 1-2 秒才刷新）。
   * @param onProgress 进度回调 (已删除数, 总数)，供打开工程清缓存阶段显示百分比
   */
  async clearFileCharacters(
    fileUUID: string,
    onProgress?: (done: number, total: number) => void,
  ): Promise<void> {
    try {
      await indexedDBManager.removeByPrefix(`character_${fileUUID}_`, onProgress)
    } catch (e) {
      if (import.meta.env.DEV) {
        console.warn('[CharacterDataManager] clearFileCharacters IDB failed:', e)
      }
    }

    // 清空相关缓存
    const cacheKeysToDelete: string[] = []
    for (const [key] of this.cache) {
      if (key.startsWith(`${fileUUID}_`)) {
        cacheKeysToDelete.push(key)
      }
    }
    cacheKeysToDelete.forEach(key => this.cache.delete(key))
  }

  /**
   * 统计文件在 IndexedDB 中的字符记录数（打开工程清缓存前用于进度显示）
   */
  async countFileCharacters(fileUUID: string): Promise<number> {
    try {
      return await indexedDBManager.countByPrefix(`character_${fileUUID}_`)
    } catch (e) {
      if (import.meta.env.DEV) {
        console.warn('[CharacterDataManager] countFileCharacters IDB failed:', e)
      }
      return 0
    }
  }

  /**
   * 清空缓存
   */
  clearCache(): void {
    this.cache.clear()
    this.cacheAccessTime.clear()
  }
}

// 导出单例
export const characterDataManager = CharacterDataManager.getInstance()
