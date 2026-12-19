/**
 * IndexedDB 存储管理器
 * 用于存储大型数据（轮廓、预览等）
 */

import localForage from 'localforage'

export class IndexedDBManager {
  private static instance: IndexedDBManager
  private db: LocalForage

  private constructor() {
    this.db = localForage.createInstance({
      name: 'fontplayer_storage',
      storeName: 'large_data',
      description: 'Storage for large font data (contours, previews, etc.)',
    })
  }

  /**
   * 获取单例实例
   */
  static getInstance(): IndexedDBManager {
    if (!IndexedDBManager.instance) {
      IndexedDBManager.instance = new IndexedDBManager()
    }
    return IndexedDBManager.instance
  }

  /**
   * 存储数据
   */
  async set(key: string, value: any): Promise<void> {
    try {
      await this.db.setItem(key, value)
    } catch (error) {
      console.error(`Failed to set item ${key}:`, error)
      throw error
    }
  }

  /**
   * 批量写入：优先走 localForage 底层 IndexedDB 连接的单事务批量写
   * （大字符集导入时数千次单独 setItem 会产生数千个串行事务，极慢且内存尖峰）。
   * 存储格式与 localForage 的 setItem 完全一致（store.put(value, key)），
   * 因此读写互操作安全。非 IndexedDB 驱动（WebSQL 等）回退为受限并发写入。
   */
  async bulkSet(entries: Array<[string, any]>): Promise<void> {
    if (!entries.length) return
    try {
      const lf = this.db as any
      await lf.ready()
      const dbInfo = lf._dbInfo
      const idb: IDBDatabase | undefined = dbInfo && dbInfo.db
      if (idb && typeof idb.transaction === 'function' && idb.objectStoreNames?.contains(dbInfo.storeName)) {
        await new Promise<void>((resolve, reject) => {
          const tx = idb.transaction(dbInfo.storeName, 'readwrite')
          const store = tx.objectStore(dbInfo.storeName)
          for (const [key, value] of entries) {
            store.put(value, key)
          }
          tx.oncomplete = () => resolve()
          tx.onabort = () => reject(tx.error || new Error('bulkSet transaction aborted'))
          tx.onerror = () => reject(tx.error || new Error('bulkSet transaction error'))
        })
        return
      }
    } catch (error) {
      // 单事务路径失败时退化为分块 setItem，保证导入不中断
      console.warn('bulkSet via raw IndexedDB failed, falling back to chunked setItem:', error)
    }
    // 回退：受限并发（避免同时打开数千个事务）
    const CONCURRENCY = 32
    for (let i = 0; i < entries.length; i += CONCURRENCY) {
      const slice = entries.slice(i, i + CONCURRENCY)
      await Promise.all(slice.map(([key, value]) => this.set(key, value)))
    }
  }

  /**
   * 获取数据
   */
  async get<T = any>(key: string): Promise<T | null> {
    try {
      return await this.db.getItem<T>(key)
    } catch (error) {
      console.error(`Failed to get item ${key}:`, error)
      return null
    }
  }

  /**
   * 删除数据
   */
  async remove(key: string): Promise<void> {
    try {
      await this.db.removeItem(key)
    } catch (error) {
      console.error(`Failed to remove item ${key}:`, error)
      throw error
    }
  }

  /**
   * 批量删除数据
   */
  async removeBatch(keys: string[]): Promise<void> {
    try {
      await Promise.all(keys.map(key => this.remove(key)))
    } catch (error) {
      console.error('Failed to remove batch:', error)
      throw error
    }
  }

  /**
   * 检查数据是否存在
   */
  async has(key: string): Promise<boolean> {
    try {
      const value = await this.db.getItem(key)
      return value !== null
    } catch (error) {
      console.error(`Failed to check item ${key}:`, error)
      return false
    }
  }

  /**
   * 获取所有键
   */
  async keys(): Promise<string[]> {
    try {
      return await this.db.keys()
    } catch (error) {
      console.error('Failed to get keys:', error)
      return []
    }
  }

  /**
   * 获取 raw IndexedDB 连接（仅 IndexedDB 驱动可用），用于单事务批量操作
   */
  private async getRawIdb(): Promise<{ idb: IDBDatabase; storeName: string } | null> {
    try {
      const lf = this.db as any
      await lf.ready()
      const dbInfo = lf._dbInfo
      const idb: IDBDatabase | undefined = dbInfo && dbInfo.db
      if (idb && typeof idb.transaction === 'function' && idb.objectStoreNames?.contains(dbInfo.storeName)) {
        return { idb, storeName: dbInfo.storeName }
      }
    } catch (error) {
      if (import.meta.env.DEV) {
        console.warn('[IndexedDBManager] getRawIdb failed:', error)
      }
    }
    return null
  }

  /** 统计指定前缀的记录数（打开工程清缓存前用于进度显示） */
  async countByPrefix(prefix: string): Promise<number> {
    const raw = await this.getRawIdb()
    if (raw) {
      try {
        return await new Promise<number>((resolve, reject) => {
          const tx = raw.idb.transaction(raw.storeName, 'readonly')
          const store = tx.objectStore(raw.storeName)
          const range = IDBKeyRange.bound(prefix, `${prefix}￿`)
          const req = store.count(range)
          req.onsuccess = () => resolve(req.result)
          req.onerror = () => reject(req.error || new Error('countByPrefix failed'))
        })
      } catch (error) {
        if (import.meta.env.DEV) {
          console.warn('[IndexedDBManager] countByPrefix via raw IndexedDB failed, falling back to keys:', error)
        }
      }
    }
    const allKeys = await this.keys()
    return allKeys.filter((k) => k.startsWith(prefix)).length
  }

  /**
   * 删除指定前缀的全部记录（raw IndexedDB 单事务游标删除；回退分块 keys+remove）
   * @param onProgress 进度回调 (已删除数, 总数)，供打开工程清缓存阶段显示百分比
   */
  async removeByPrefix(
    prefix: string,
    onProgress?: (done: number, total: number) => void,
  ): Promise<void> {
    const raw = await this.getRawIdb()
    if (raw) {
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = raw.idb.transaction(raw.storeName, 'readwrite')
          const store = tx.objectStore(raw.storeName)
          const range = IDBKeyRange.bound(prefix, `${prefix}￿`)
          let total = 0
          let deleted = 0
          // 先统计总数，进度条才能显示百分比
          const countReq = store.count(range)
          countReq.onsuccess = () => {
            total = countReq.result
            if (onProgress) onProgress(0, total)
            const req = store.openCursor(range)
            req.onsuccess = () => {
              const cursor = req.result
              if (cursor) {
                cursor.delete()
                deleted++
                if (deleted % 20 === 0 && onProgress) {
                  onProgress(deleted, total)
                }
                cursor.continue()
              } else if (onProgress) {
                onProgress(total, total)
              }
            }
            req.onerror = () => reject(req.error || new Error('removeByPrefix cursor error'))
          }
          countReq.onerror = () => reject(countReq.error || new Error('removeByPrefix count error'))
          tx.oncomplete = () => resolve()
          tx.onabort = () => reject(tx.error || new Error('removeByPrefix transaction aborted'))
          tx.onerror = () => reject(tx.error || new Error('removeByPrefix transaction error'))
        })
        return
      } catch (error) {
        if (import.meta.env.DEV) {
          console.warn('[IndexedDBManager] removeByPrefix via raw IndexedDB failed, falling back to keys+chunked remove:', error)
        }
      }
    }
    const allKeys = await this.keys()
    const target = allKeys.filter((k) => k.startsWith(prefix))
    if (target.length > 0) {
      if (onProgress) onProgress(0, target.length)
      const CHUNK = 50
      for (let i = 0; i < target.length; i += CHUNK) {
        const slice = target.slice(i, i + CHUNK)
        await Promise.all(slice.map((key) => this.remove(key)))
        if (onProgress) onProgress(Math.min(i + CHUNK, target.length), target.length)
      }
    }
  }

  /**
   * 删除指定前缀下、但「不以 keepPrefix 开头」的记录。
   * 用于清理其它工程的遗留数据（如 character_<otherFileUUID>_*，只保留当前工程的 character_<fileUUID>_*）。
   */
  async removeByPrefixExcept(
    prefix: string,
    keepPrefix: string,
    onProgress?: (done: number, total: number) => void,
  ): Promise<void> {
    const raw = await this.getRawIdb()
    if (raw) {
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = raw.idb.transaction(raw.storeName, 'readwrite')
          const store = tx.objectStore(raw.storeName)
          const range = IDBKeyRange.bound(prefix, `${prefix}\uffff`)
          let deleted = 0
          const countReq = store.count(range)
          countReq.onsuccess = () => {
            const total = countReq.result
            if (onProgress) onProgress(0, total)
            const req = store.openCursor(range)
            req.onsuccess = () => {
              const cursor = req.result
              if (cursor) {
                const key = String(cursor.key)
                if (!key.startsWith(keepPrefix)) {
                  cursor.delete()
                  deleted++
                  if (deleted % 20 === 0 && onProgress) onProgress(deleted, total)
                }
                cursor.continue()
              } else if (onProgress) {
                onProgress(deleted, total)
              }
            }
            req.onerror = () => reject(req.error || new Error('removeByPrefixExcept cursor error'))
          }
          countReq.onerror = () => reject(countReq.error || new Error('removeByPrefixExcept count error'))
          tx.oncomplete = () => resolve()
          tx.onabort = () => reject(tx.error || new Error('removeByPrefixExcept transaction aborted'))
          tx.onerror = () => reject(tx.error || new Error('removeByPrefixExcept transaction error'))
        })
        return
      } catch (error) {
        if (import.meta.env.DEV) {
          console.warn('[IndexedDBManager] removeByPrefixExcept via raw IndexedDB failed, falling back to keys+chunked remove:', error)
        }
      }
    }
    const allKeys = await this.keys()
    const target = allKeys.filter((k) => k.startsWith(prefix) && !k.startsWith(keepPrefix))
    if (target.length > 0) {
      if (onProgress) onProgress(0, target.length)
      const CHUNK = 50
      for (let i = 0; i < target.length; i += CHUNK) {
        const slice = target.slice(i, i + CHUNK)
        await Promise.all(slice.map((key) => this.remove(key)))
        if (onProgress) onProgress(Math.min(i + CHUNK, target.length), target.length)
      }
    }
  }

  /**
   * 清空所有数据
   */
  async clear(): Promise<void> {
    try {
      await this.db.clear()
    } catch (error) {
      console.error('Failed to clear storage:', error)
      throw error
    }
  }

  /**
   * 生成唯一键
   */
  static generateKey(prefix: string, uuid: string, suffix?: string): string {
    return suffix ? `${prefix}_${uuid}_${suffix}` : `${prefix}_${uuid}`
  }

  /**
   * 生成轮廓键
   */
  static generateContourKey(uuid: string): string {
    return this.generateKey('contour', uuid)
  }

  /**
   * 生成预览键
   */
  static generatePreviewKey(uuid: string): string {
    return this.generateKey('preview', uuid)
  }
}

// 导出单例
export const indexedDBManager = IndexedDBManager.getInstance()
