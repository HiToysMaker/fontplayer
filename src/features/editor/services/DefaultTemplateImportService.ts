/**
 * 桌面端：从打包资源加载默认模板 .fpz 并打开为工程。
 */

import { isTauri } from '@/utils/env'
import { projectLoader, DEFAULT_TEMPLATE_PROJECT_TAG } from '@/features/editor/services/ProjectLoader'
import { rule1 } from '@/templates/config/restrict'
import { useProjectStore } from '@/stores/project'

/** Tauri bundle.resources 中的相对路径（见 tauri.conf.json） */
export const BUNDLED_DEFAULT_TEMPLATE_RESOURCE = 'resources/default-template.fpz'

export async function readBundledDefaultTemplateFpzBytes(): Promise<ArrayBuffer> {
  if (!isTauri()) {
    throw new Error('Bundled template is only available in the desktop app')
  }
  const { readFile, BaseDirectory } = await import('@tauri-apps/plugin-fs')
  const u8 = await readFile(BUNDLED_DEFAULT_TEMPLATE_RESOURCE, { baseDir: BaseDirectory.Resource })
  return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength)
}

/**
 * 默认模板的笔画字形数据中，延伸参数 min/max 被烤成 0/0（无法倾斜）。
 * 约定：默认模板工程始终使用 restrict 规则 min/max（无论约束开关状态），
 * 因此在导入时把字形数据本身修正为规则范围，使：
 *  - 字形编辑界面/字符内引用的滑块范围正确；
 *  - 笔画脚本内 getParamRange（骨架拖拽夹取）也能允许倾斜；
 *  - 保存工程后数据与规则一致。
 * 模板菜单导入的其他模板笔画不受影响（仅此导入入口执行）。
 */
function migrateDefaultTemplateExtensionParams(projectFile: any): void {
  const ruleByName = new Map(rule1.map((r: any) => [r.name, r]))
  const migrateGlyph = (g: any) => {
    if (!g || !Array.isArray(g.parameters)) return
    const rule = ruleByName.get(g.name)
    if (!rule) return
    for (const rp of rule.params) {
      const p = g.parameters.find((x: any) => x.name === rp.name)
      if (!p) continue
      p.min = rp.min
      p.max = rp.max
    }
  }
  for (const key of ['glyphs', 'stroke_glyphs', 'radical_glyphs', 'comp_glyphs']) {
    const list = projectFile[key]
    if (Array.isArray(list)) list.forEach(migrateGlyph)
  }
}

/**
 * 读取 .fpz 并加入工程列表、选中；需在编辑器路由下调用以便显示进度条。
 */
export async function importBundledDefaultTemplate(): Promise<void> {
  const buf = await readBundledDefaultTemplateFpzBytes()
  const projectFile = await projectLoader.loadProjectFromFpzArrayBuffer(buf)
  projectFile.tag = DEFAULT_TEMPLATE_PROJECT_TAG
  migrateDefaultTemplateExtensionParams(projectFile)
  const store = useProjectStore()
  const ok = store.addFile(projectFile)
  if (!ok) {
    throw new Error('Failed to add template project to list')
  }
  store.selectFile(projectFile.uuid)
}
