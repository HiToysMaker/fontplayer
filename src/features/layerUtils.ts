/**
 * 图层工具: 默认图层语义 + 哨兵值。
 *
 * 默认图层 = 不属于任何具名图层的组件 (组件 layer === undefined)。
 * 具名图层以 glyph.layers[name] = uuid[] 形式存在, 默认图层没有键名,
 * 因此在图层选择下拉中需要用哨兵值代表它。
 *
 * 哨兵值不能使用 '' 或 0: 多处代码用 `!layerName` 判空, falsy 值会被当成"未选择"吞掉。
 */
import type { ICustomGlyph, IGlyphComponent } from '@/core/types'

export const DEFAULT_LAYER_SENTINEL = '__default__'

/**
 * 是否为默认图层: 哨兵值显式代表默认图层;
 * undefined/null 也按默认图层处理(与 skeletonVariableBind 中
 * `getPenComponentsInLayerForGlyph(glyph, undefined)` 的历史语义一致)。
 * 注意空字符串 '' 不算默认图层 —— 它表示"未选择"。
 */
export const isDefaultLayer = (layer: string | undefined | null): boolean =>
  layer === DEFAULT_LAYER_SENTINEL || layer === undefined || layer === null

/** 取某图层(或默认图层)的全部组件 uuid; 默认图层 = 不属于任何具名图层的组件 */
export function getLayerUUIDs(
  glyph: ICustomGlyph,
  layer: string | undefined | null,
): Set<string> {
  const layers = glyph.layers || {}
  if (!isDefaultLayer(layer)) {
    return new Set(layers[layer as string] || [])
  }
  const allLayerUUIDs = new Set<string>()
  for (const uuids of Object.values(layers)) {
    for (const uuid of uuids) allLayerUUIDs.add(uuid)
  }
  return new Set(
    (glyph.components || []).filter(c => !allLayerUUIDs.has(c.uuid)).map(c => c.uuid),
  )
}

/** 取某图层(或默认图层)的钢笔组件, 按 orderedList 顺序 */
export function getPenComponentsInLayer(
  glyph: ICustomGlyph,
  layer: string | undefined | null,
): IGlyphComponent[] {
  const uuidSet = getLayerUUIDs(glyph, layer)
  const result: IGlyphComponent[] = []
  for (const item of glyph.orderedList || []) {
    if (item.type === 'component' && uuidSet.has(item.uuid)) {
      const comp = (glyph.components || []).find(c => c.uuid === item.uuid)
      if (comp && comp.type === 'pen') result.push(comp as IGlyphComponent)
    }
  }
  return result
}
