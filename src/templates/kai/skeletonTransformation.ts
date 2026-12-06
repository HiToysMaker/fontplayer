import { applySkeletonTransformation } from "@/features/glyphSkeletonBind"
import type { CustomGlyph } from "@/core/instance/CustomGlyph"

/**
 * 骨架变换（叶子模块，专为打破循环依赖而拆分）：
 * 原定义在 kai/strokeFnMap.ts，而各笔画文件（捺/点/横…）反向导入 strokeFnMap，
 * strokeFnMap 又导入各笔画文件 → 循环依赖。单包构建的模块求值顺序下，
 * strokeFnMap 的对象字面量会先于笔画模块的 const 初始化执行，触发
 * "Cannot access 'Ov' before initialization"（TDZ）。
 * 笔画文件与本模块均只依赖 glyphSkeletonBind（叶子），循环即断。
 */
export const updateSkeletonTransformation = (glyph: CustomGlyph) => {
  const skeleton = (glyph as any).getSkeleton?.()
  if (!skeleton) return
  applySkeletonTransformation(glyph as any, skeleton)
}
