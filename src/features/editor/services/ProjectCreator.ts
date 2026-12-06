/**
 * 工程创建器
 * 负责创建新工程，包括验证配置、创建工程结构、初始化默认设置等
 */

import type { IFile, IFontSettings } from '@/core/types'
import { genUUID } from '@/utils/uuid'
import { useProjectStore } from '@/stores/project'
import { acquireProjectCreation, releaseProjectCreation } from './projectCreationLock'
import { loadDecompositionData } from '@/features/decomposition/processing'
import { getSafeEnName } from '@/fontManager/utils'
import { createDefaultManufacturerEntries } from '@/ui/dialogs/fontSettings/types'

/** Name table entry shape for fontSettings.tables.name (matches FontSettingsMoreDialog) */
interface NameTableEntry {
  nameID: number
  nameLabel: string
  platformID: number
  encodingID: number
  langID: number
  value: string
  default?: boolean
}

function getEnName(name: string): string {
  return getSafeEnName(name)
}

/**
 * 创建工程时预设的 name 表必须字段（参考原工程 CreateFileDialog）
 */
function createDefaultNameTable(fontName: string): NameTableEntry[] {
  const enName = getEnName(fontName)
  const postScriptValue = (enName + '-Regular').replace(/\s/g, '').slice(0, 63)
  return [
    { nameID: 1, nameLabel: 'fontFamily', platformID: 3, encodingID: 1, langID: 0x804, value: fontName, default: true },
    { nameID: 1, nameLabel: 'fontFamily', platformID: 3, encodingID: 1, langID: 0x409, value: enName, default: true },
    { nameID: 2, nameLabel: 'fontSubfamily', platformID: 3, encodingID: 1, langID: 0x804, value: '常规体', default: true },
    { nameID: 2, nameLabel: 'fontSubfamily', platformID: 3, encodingID: 1, langID: 0x409, value: 'Regular', default: true },
    { nameID: 3, nameLabel: 'uniqueID', platformID: 3, encodingID: 1, langID: 0x804, value: fontName, default: true },
    { nameID: 3, nameLabel: 'uniqueID', platformID: 3, encodingID: 1, langID: 0x409, value: enName, default: true },
    { nameID: 4, nameLabel: 'fullName', platformID: 3, encodingID: 1, langID: 0x804, value: fontName + ' 常规体', default: true },
    { nameID: 4, nameLabel: 'fullName', platformID: 3, encodingID: 1, langID: 0x409, value: fontName + ' Regular', default: true },
    { nameID: 5, nameLabel: 'version', platformID: 3, encodingID: 1, langID: 0x804, value: 'Version 1.0', default: true },
    { nameID: 5, nameLabel: 'version', platformID: 3, encodingID: 1, langID: 0x409, value: 'Version 1.0', default: true },
    { nameID: 6, nameLabel: 'postScriptName', platformID: 3, encodingID: 1, langID: 0x804, value: postScriptValue, default: true },
    { nameID: 6, nameLabel: 'postScriptName', platformID: 3, encodingID: 1, langID: 0x409, value: postScriptValue, default: true },
    // 生产企业默认值（用户可在「更多设置」中修改，导出时不覆盖用户值）
    ...createDefaultManufacturerEntries(),
  ]
}

/**
 * 工程配置接口
 */
export interface ProjectConfig {
  name: string
  unitsPerEm: number
  ascender: number
  descender: number
  useDefaultTemplate: boolean
}

/**
 * 工程创建器类
 * 使用单例模式，确保全局只有一个实例
 */
export class ProjectCreator {
  private static instance: ProjectCreator | null = null

  /**
   * 获取单例实例
   */
  static getInstance(): ProjectCreator {
    if (!ProjectCreator.instance) {
      ProjectCreator.instance = new ProjectCreator()
    }
    return ProjectCreator.instance
  }

  /**
   * 私有构造函数，防止外部实例化
   */
  private constructor() {
    // 单例模式，不允许外部实例化
  }

  /**
   * 创建新工程
   * @param config 工程配置
   * @returns 创建的工程文件
   */
  async createProject(config: ProjectConfig): Promise<IFile> {
    // 0. 进程级互斥：慢网络下重复点击「新建工程」会并行创建多个工程，
    //    违反「同时仅允许一个工程」的限制（见 projectCreationLock.ts）
    if (!acquireProjectCreation()) {
      throw new Error('工程创建中，请稍候')
    }
    try {
      return await this.createProjectInner(config)
    } finally {
      releaseProjectCreation()
    }
  }

  private async createProjectInner(config: ProjectConfig): Promise<IFile> {
    // 1. 验证配置
    this.validateConfig(config)

    // 2. 创建工程结构（预设 name 表必须字段，参考原工程 CreateFileDialog）
    const project: IFile = {
      uuid: genUUID(),
      name: config.name,
      width: config.unitsPerEm,
      height: config.unitsPerEm,
      saved: false,
      iconsCount: 0,
      fontSettings: {
        unitsPerEm: config.unitsPerEm,
        ascender: config.ascender,
        descender: config.descender,
        tables: {
          name: createDefaultNameTable(config.name),
        },
      },
      characterList: [],
      glyphs: [],
      stroke_glyphs: [],
      radical_glyphs: [],
      comp_glyphs: [],
      constants: [],
    }

    // 3. 添加到Store
    const projectStore = useProjectStore()
    const success = projectStore.addFile(project)
    if (!success) {
      throw new Error('Failed to add project to store')
    }

    // 预热不阻塞创建：decomposition 数据体积大（数 MB），慢网络下 await 会让
    // 「新建工程」对话框点确定后卡数秒；后台预热即可，真正使用时会自行等待
    loadDecompositionData().catch((e) => {
      console.error('[decomposition] createProject prewarm failed', e)
    })

    // 4. 选择新创建的工程
    projectStore.selectFile(project.uuid)

    return project
  }

  /**
   * 验证配置
   * @param config 工程配置
   */
  private validateConfig(config: ProjectConfig): void {
    if (!config.name || config.name.trim().length === 0) {
      throw new Error('工程名称不能为空')
    }

    if (config.name.length > 100) {
      throw new Error('工程名称不能超过100个字符')
    }

    if (config.unitsPerEm <= 0 || config.unitsPerEm > 10000) {
      throw new Error('unitsPerEm必须在1-10000之间')
    }
  }

  /**
   * 创建默认字体设置
   */
  private createDefaultFontSettings(): IFontSettings {
    return {
      unitsPerEm: 1000,
      ascender: 800,
      descender: -200,
    }
  }
}

// 导出单例实例
export const projectCreator = ProjectCreator.getInstance()
