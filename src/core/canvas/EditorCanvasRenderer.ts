/**
 * 编辑器画布渲染器
 * 用于字符编辑界面和字形编辑界面的画布渲染
 */

import type { IComponent, ICharacterFileLite, ICustomGlyph, IPenComponent, IPolygonComponent, IPictureComponent, IGlyphComponent } from '../types'
import type { IBackground, IGrid, IRenderOptions } from './types'
import { BackgroundType, GridType } from './types'
import { mapCanvasX, mapCanvasY, mapCanvasWidth, mapCanvasHeight, mapCanvasCoords } from '@/utils/canvas'
import { transformPoints, getBound } from '../utils/math'
import { getStrokeWidth } from '@/utils/canvas-utils'
import { mesh } from './background/mesh'
import { transparent } from './background/transparent'
import { layoutGrid } from './background/layoutGrid'
import { executeGlyphScript } from '../script/ScriptExecutor'
import { CustomGlyph } from '../instance/CustomGlyph'
import { fontRenderStyle } from '../script/globals'
import { orderedListWithItemsForGlyph } from '../utils/glyph'
import { instanceManager } from '../instance/InstanceManager'
import { editModeFixedBounds } from '@/features/tools/select/PenSelectTool'
import type { ILayoutTransformGrid } from '../utils/grid'
import { computeCoords } from '../utils/grid'
import { useBackgroundFontStore } from '@/features/backgroundFont/backgroundFontStore'
import { useFaceBoxStore } from '@/features/faceBox/faceBoxStore'

function applyLayoutTransformToPoints(
  options: IRenderOptions,
  points: Array<{ x: number; y: number }>,
): Array<{ x: number; y: number }> {
  const g = options.grid as ILayoutTransformGrid | undefined
  if (!g?.initialGrid || !g?.currentGrid) {
    return points
  }
  return points.map((p) => computeCoords(g, p))
}

/** 轮廓/彩色绘制用色：面板写在 IComponent.fillColor；否则 value.fillColor；字形嵌套时用 layerTint */
function effectivePrimitiveFillColor(component: IComponent, options: IRenderOptions): string {
  const w = component.fillColor?.trim()
  if (w) return w
  const v = component.value as { fillColor?: string } | undefined
  const fromValue = v?.fillColor?.trim()
  if (fromValue) return fromValue
  const tint = options.layerTint?.trim()
  if (tint) return tint
  return '#000'
}

/** 字符上的字形组件：实例颜色在包装 IComponent.fillColor，不在 ICustomGlyph 上 */
function glyphInstanceDisplayFill(component: IComponent, glyphValue: ICustomGlyph): string {
  const w = component.fillColor?.trim()
  if (w) return w
  const g = (glyphValue as { fillColor?: string }).fillColor?.trim()
  if (g) return g
  return '#000'
}

function flushAccumulatedPathBeforeDirectDraw(
  ctx: CanvasRenderingContext2D,
  options: IRenderOptions,
  interruptingComponent: IComponent
): void {
  const bridge =
    interruptingComponent.fillColor?.trim() ||
    options.layerTint?.trim() ||
    '#000'
  ctx.closePath()
  if (fontRenderStyle.value === 'color') {
    ctx.fillStyle = bridge
    ctx.strokeStyle = bridge
    ctx.fill('nonzero')
  } else if (fontRenderStyle.value === 'black' || options.fill) {
    ctx.fillStyle = '#000'
    ctx.strokeStyle = '#000'
    ctx.fill('nonzero')
  } else {
    ctx.strokeStyle = '#000'
  }
  ctx.stroke()
}

/**
 * 清空画布
 */
function clearCanvas(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, canvas.width, canvas.height)
}

/** 背景字体提示：在背景之上、字符轮廓之下渲染淡灰色水印文本（仅字符模式） */
function renderBackgroundFontHint(
  canvas: HTMLCanvasElement,
  character: ICharacterFileLite | undefined,
): void {
  const text = character?.character?.text?.trim()
  if (!text) return

  const backgroundFontStore = useBackgroundFontStore()
  const config = backgroundFontStore.effectiveConfigFor(character)
  if (!config.enabled) return
  // 未选择字体时不渲染（不预设任何默认字体）
  if (!config.fontFamily?.trim()) return

  const ctx = canvas.getContext('2d')
  if (!ctx) return

  ctx.save()
  try {
    // 字号按画布高度百分比（默认 85，基本占满画布）
    const ratio = config.fontSizeRatio > 0 ? config.fontSizeRatio : 85
    // 注意：不指定 font-weight。选择器存的是具体字面名（如 PingFangSC-Semibold），
    // 由字面自带字重渲染；若强制 600 而字面匹配不到，WKWebView 会合成粗体
    // （同一字形偏移重绘一次），表现为双影。
    const size = Math.round((canvas.height * ratio) / 100)
    ctx.font = `${size}px "${config.fontFamily}", sans-serif`
    ctx.textAlign = 'center'
    ctx.fillStyle = 'rgba(190, 190, 190, 0.55)'
    // 垂直居中按「实际墨迹包围盒」计算：CJK 字体（如思源黑体）的行高度量在
    // WKWebView 中与墨迹分布不一致，textBaseline='middle' 会把文字推向画布底部；
    // 改用 alphabetic 基线 + measureText 实测 ink 边界修正，任意字体都能居中。
    const metrics = ctx.measureText(text)
    const boxAscent = metrics.actualBoundingBoxAscent
    const boxDescent = metrics.actualBoundingBoxDescent
    const ascent =
      typeof boxAscent === 'number' && boxAscent > 0 && boxAscent < size * 1.5
        ? boxAscent
        : size * 0.8
    const descent =
      typeof boxDescent === 'number' && boxDescent > 0 && boxDescent < size * 1.5
        ? boxDescent
        : size * 0.2
    ctx.textBaseline = 'alphabetic'
    ctx.fillText(text, canvas.width / 2, canvas.height / 2 + (ascent - descent) / 2)
  } finally {
    ctx.restore()
  }
}

/** 背景字面框：距 canvas 外边缘 margin 像素处画正方形框（绘制在背景之上、字符轮廓之下） */
function renderFaceBox(
  canvas: HTMLCanvasElement,
  character: ICharacterFileLite | undefined,
): void {
  if (!character) return

  const faceBoxStore = useFaceBoxStore()
  const config = faceBoxStore.effectiveConfigFor(character.uuid)
  if (import.meta.env.DEV) {
    console.log('[faceBox] renderFaceBox:', {
      charUUID: character.uuid,
      enabled: config.enabled,
      margin: config.margin,
    })
  }
  if (!config.enabled) return

  const ctx = canvas.getContext('2d')
  if (!ctx) return

  // 字面框定义：距 canvas 外边缘 margin（canvas 物理像素）处画正方形框
  const maxMargin = Math.min(canvas.width, canvas.height) / 2
  const margin = Math.min(Math.max(config.margin, 0), maxMargin)
  const size = Math.min(canvas.width, canvas.height) - margin * 2

  ctx.save()
  try {
    ctx.strokeStyle = '#C0C0C0'
    ctx.lineWidth = getStrokeWidth()
    ctx.strokeRect(margin, margin, size, size)
  } finally {
    ctx.restore()
  }
}

/**
 * 填充背景
 */
export function fillBackground(canvas: HTMLCanvasElement, background: IBackground, grid: IGrid): void {
  const width = canvas.width
  const height = canvas.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  
  if (background.type === BackgroundType.Color) {
    ctx.fillStyle = background.color
    ctx.fillRect(0, 0, width, height)
  }
  if (background.type === BackgroundType.Transparent) {
    transparent(canvas)
  }

  if (grid.type === GridType.Mesh) {
    mesh(canvas, grid.precision)
  } else if (grid.type === GridType.LayoutGrid) {
    layoutGrid(canvas)
  }
}

/**
 * 渲染画布
 * 注意：原工程中这个函数是同步的，但由于我们需要执行字形脚本（async），所以这里保持 async
 */
export function renderCanvas(
  components: Array<IComponent>,
  canvas: HTMLCanvasElement,
  options: IRenderOptions = {
    fill: false,
    offset: { x: 0, y: 0 },
    scale: 1,
    forceUpdate: false,
    needsBeginPath: true,
  }
): Promise<void> {
  const scale = options.scale || 1
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  
  if (import.meta.env.DEV && components.length > 0) {
    const types = components.map(c => c?.type || 'nil').join(',')
    if (import.meta.env.DEV) { console.log(`[EditorCanvas.renderCanvas] ENTER components=${components.length} types=[${types}] fill=${options.fill} fontRenderStyle="${fontRenderStyle.value}"`) }
  }
  let currentPathStarted = false

  if (fontRenderStyle.value !== 'color' && options.needsBeginPath) {
    ctx.beginPath()
  }
  
  if (import.meta.env.DEV) {
    console.log('[EditorCanvasRenderer.renderCanvas] Starting render:', {
      componentsCount: components.length,
      canvasSize: { width: canvas.width, height: canvas.height },
      scale,
      offset: options.offset
    })
  }

  const skipPrim = options.skipPrimitivesForSkeletonPreview === true

  // 按组件列表顺序渲染所有组件
  for (const component of components) {
    // 如果组件不可见则跳过
    if (!component || component.visible === null || component.visible === undefined || !component.visible) {
      if (import.meta.env.DEV) {
        console.log('[EditorCanvasRenderer.renderCanvas] Skipping invisible component:', component.type, component.uuid)
      }
      continue
    }
    
    if (import.meta.env.DEV) {
      console.log('[EditorCanvasRenderer.renderCanvas] Rendering component:', {
        type: component.type,
        uuid: component.uuid,
        visible: component.visible
      })
    }

    // 渲染图片组件
    if (component.type === 'picture') {
      if (skipPrim) {
        continue
      }
      // 如果有未完成的路径，先绘制它
      if (currentPathStarted) {
        flushAccumulatedPathBeforeDirectDraw(ctx, options, component)
        currentPathStarted = false
      }
      
      const { x, y, w, h, rotation } = component
      const _x = mapCanvasX(x) * scale
      const _y = mapCanvasY(y) * scale
      const _w = mapCanvasWidth(w) * scale
      const _h = mapCanvasHeight(h) * scale
      const {
        img,
        pixelMode,
        pixels,
      } = component.value as IPictureComponent

      // 图片组件保存时只保留 value.data，运行时 img 可能缺失 (重载/水合失败)，
      // 这里从 data 惰性重建，避免 drawImage(空对象) 抛错
      let drawableImg = img
      const pictureData = (component.value as any)?.data
      if (!(drawableImg instanceof HTMLImageElement) && typeof pictureData === 'string' && pictureData) {
        drawableImg = new Image()
        drawableImg.src = pictureData
        ;(component.value as any).img = drawableImg
      }

      if (!pixelMode) {
        if (component.opacity) {
          ctx.globalAlpha = component.opacity
        }
        ctx.translate(mapCanvasX(options.offset?.x || 0), mapCanvasY(options.offset?.y || 0))
        ctx.translate(_x + _w / 2, _y + _h / 2)
        ctx.rotate(rotation * Math.PI / 180)
        ctx.translate(-(_x + _w / 2), -(_y + _h / 2))
        ctx.drawImage(drawableImg, _x, _y, _w, _h)
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        if (component.opacity) {
          ctx.globalAlpha = 1.0
        }
      } else {
        if (component.opacity) {
          ctx.globalAlpha = component.opacity
        }
        ctx.translate(mapCanvasX(options.offset?.x || 0), mapCanvasY(options.offset?.y || 0))
        ctx.translate(_x + _w / 2, _y + _h / 2)
        ctx.rotate(rotation * Math.PI / 180)
        ctx.translate(-(_x + _w / 2), -(_y + _h / 2))
        for (let i = 0; i < _w; i++) {
          for (let j = 0; j < _h; j++) {
            const originWidth = drawableImg.width
            const originHeight = drawableImg.height
            const col = Math.floor(i * originWidth / _w) 
            const row = Math.floor(j * originHeight / _h)
            const index = (row * originWidth + col) * 4
            ctx.fillStyle = `rgba(${pixels[index]}, ${pixels[index + 1]}, ${pixels[index + 2]}, ${pixels[index + 3]})`
            ctx.fillRect(i, j, 1, 1)
          }
        }
        if (component.opacity) {
          ctx.globalAlpha = 1.0
        }
        ctx.setTransform(1, 0, 0, 1, 0, 0)
      }
      continue
    }

    // 渲染字形组件
    if (component.type === 'glyph') {
      // 如果有未完成的路径，先绘制它
      if (currentPathStarted) {
        flushAccumulatedPathBeforeDirectDraw(ctx, options, component)
        currentPathStarted = false
      }
      
      const glyphValue = component.value as unknown as ICustomGlyph
      
      // 执行字形脚本（如果需要）
      // 使用 component.uuid 作为实例 key，确保与 ScriptExecutor 使用相同的 key
      // 注意：字符编辑界面使用 component.uuid，字形编辑界面使用 glyph.uuid
      // 这样可以确保同一个字形在不同场景下使用不同的实例，避免冲突
      const instanceKey = component.uuid
      
      if (import.meta.env.DEV) {
        console.log('[EditorCanvasRenderer.renderCanvas] Rendering glyph component:', {
          componentUUID: component.uuid,
          glyphUUID: glyphValue.uuid,
          glyphName: glyphValue.name,
          instanceKey,
          usingComponentUUID: true, // 明确标识使用 component.uuid
          isEditing: instanceManager.isEditing(instanceKey),
          isTemporary: instanceManager.isTemporary(instanceKey),
          glyphIsEditing: instanceManager.isEditing(glyphValue.uuid),
          glyphIsTemporary: instanceManager.isTemporary(glyphValue.uuid)
        })
      }
      
      // 检查实例是否已有脚本生成的组件
      let glyphInstance: CustomGlyph | null = null
      if (instanceManager.isTemporary(instanceKey)) {
        // 如果实例已存在（可能是之前脚本执行创建的），直接获取
        glyphInstance = instanceManager.acquireTemporaryInstance(
          instanceKey,
          () => new CustomGlyph(glyphValue),
          'glyph'
        ) as CustomGlyph

        // 同步实例 _glyph 与 store 中的最新数据（如骨架自由编辑修改了钢笔点）
        glyphInstance._glyph = glyphValue

        if (import.meta.env.DEV) {
          const hasTempData = !!glyphInstance.tempData
          const componentsCount = glyphInstance._components?.length || 0
          console.log('[EditorCanvasRenderer] Instance exists:', {
            instanceKey,
            hasTempData,
            componentsCount,
            forceUpdate: options.forceUpdate
          })
        }
      } else {
        // 如果实例不存在，先执行脚本创建实例
        if (import.meta.env.DEV) {
          console.log('[EditorCanvasRenderer] Instance not exists, creating:', instanceKey)
        }
        executeGlyphScript(glyphValue, instanceKey)
        // 脚本执行后，获取实例
        glyphInstance = instanceManager.acquireTemporaryInstance(
          instanceKey,
          () => new CustomGlyph(glyphValue),
          'glyph'
        ) as CustomGlyph
        // 同步最新的 glyph 数据（包含可能的 postProcessRules 更新）
        glyphInstance._glyph = glyphValue
      }
      
      // 如果实例没有脚本生成的组件，执行脚本
      // 但是，如果实例有 tempData（正在拖拽中），不应该执行脚本（避免重置拖拽修改）
      const hasTempData = !!glyphInstance.tempData
      const hasSkeleton = !!(glyphValue as ICustomGlyph).skeleton
      let needsScriptExecution = (!glyphInstance._components ||
        !glyphInstance._components.length ||
        options.forceUpdate) && !hasTempData

      // 与 render() 中 mode === 'glyph' 分支一致：骨架字形由 ScriptExecutor/strokeFn 生成关键点与辅助线，
      // _components 往往一直为空；若仅凭「无 _components」判断，会每帧 executeGlyphScript → clear →
      // 可能触发 store/视图更新 → 死循环卡死。
      if (hasSkeleton && !options.forceUpdate) {
        needsScriptExecution = false
        // glyphSkeleton 例外：需要执行一次脚本来生成关节/辅助线
        if (((glyphValue as ICustomGlyph).skeleton as any)?.type === 'glyphSkeleton') {
          if (glyphInstance.getJoints?.()?.length === 0) {
            needsScriptExecution = true
          }
        }
      }

      // 无脚本且无骨架的字形（如「格式化字形组件」）：executeGlyphScript 只会 clear() 而不会重新填充，
      // _components 永远为空 → needsScriptExecution 永远为 true → 每帧重复 clear + 空跑脚本。
      const hasScript = !!(glyphValue.script || (glyphValue as ICustomGlyph).script_reference)
      if (!hasScript && !hasSkeleton) {
        needsScriptExecution = false
      }

      if (import.meta.env.DEV) {
        console.log('[EditorCanvasRenderer] Checking script execution:', {
          instanceKey,
          hasComponents: !!glyphInstance._components?.length,
          componentsCount: glyphInstance._components?.length || 0,
          hasTempData,
          hasSkeleton,
          needsScriptExecution,
          forceUpdate: options.forceUpdate,
          willSkipDueToTempData: hasTempData && (!glyphInstance._components || !glyphInstance._components.length || options.forceUpdate)
        })
      }
      
      if (needsScriptExecution) {
        if (import.meta.env.DEV) {
          console.log('[EditorCanvasRenderer] ✅ Calling executeGlyphScript during render (no tempData):', {
            instanceKey,
            hasTempData: false,
            needsScriptExecution,
            forceUpdate: options.forceUpdate
          })
        }
        executeGlyphScript(glyphValue, instanceKey)
      } else if (hasTempData && (!glyphInstance._components || !glyphInstance._components.length || options.forceUpdate)) {
        if (import.meta.env.DEV) {
          console.log('[EditorCanvasRenderer] ⚠️ SKIPPING executeGlyphScript due to tempData (drag in progress):', {
            instanceKey,
            hasTempData: true,
            tempDataKeys: glyphInstance.tempData ? Object.keys(glyphInstance.tempData) : [],
            wouldNeedExecution: !glyphInstance._components || !glyphInstance._components.length || options.forceUpdate
          })
        }
        // 脚本执行后，重新获取实例
        glyphInstance = instanceManager.acquireTemporaryInstance(
          instanceKey,
          () => new CustomGlyph(glyphValue),
          'glyph'
        ) as CustomGlyph
        
        if (import.meta.env.DEV) {
          console.log('[EditorCanvasRenderer] After script execution:', {
            instanceKey,
            componentsCount: glyphInstance._components?.length || 0,
            hasTempData: !!glyphInstance.tempData
          })
        }
      }
      
      const glyphTint = glyphInstanceDisplayFill(component as IComponent, glyphValue)
      const g = options.grid as ILayoutTransformGrid | undefined
      const hasLayoutTransform = !!(g?.initialGrid && g?.currentGrid)
      const useSk = options.useSkeletonGrid ?? false
      const ox = (options.offset?.x || 0) + (component as IGlyphComponent).ox
      const oy = (options.offset?.y || 0) + (component as IGlyphComponent).oy

      if (hasLayoutTransform) {
        if (options.forceUpdate) {
          if (import.meta.env.DEV) { console.log(`[EditorCanvas] calling render_grid_forceUpdate for "${glyphValue.name}"`) }
          glyphInstance.render_grid_forceUpdate(canvas, true, { x: ox, y: oy }, false, scale, g, useSk, glyphTint)
        } else {
          if (import.meta.env.DEV) { console.log(`[EditorCanvas] calling render_grid for "${glyphValue.name}"`) }
          glyphInstance.render_grid(canvas, true, { x: ox, y: oy }, false, scale, g, useSk, glyphTint)
        }
      } else if (options.forceUpdate) {
        if (import.meta.env.DEV) { console.log(`[EditorCanvas] calling render_forceUpdate for "${glyphValue.name}"`) }
        glyphInstance.render_forceUpdate(canvas, true, { x: ox, y: oy }, false, scale, glyphTint)
      } else {
        if (import.meta.env.DEV) { console.log(`[EditorCanvas] calling render for "${glyphValue.name}", hasLayoutTransform=${hasLayoutTransform} forceUpdate=${options.forceUpdate}`) }
        glyphInstance.render(canvas, true, { x: ox, y: oy }, false, scale, glyphTint)
      }
      continue
    }

    // 对于路径组件，需要检查是否需要开始新的路径（仅内层 skipPrimitives 时不绘制存储轮廓）
    if (
      !skipPrim &&
      (component.type === 'pen' || component.type === 'polygon' || component.type === 'ellipse' || component.type === 'rectangle')
    ) {
      if (!currentPathStarted && fontRenderStyle.value !== 'color') {
        ctx.beginPath()
        currentPathStarted = true
      }
    }

    // 渲染钢笔组件
    if (component.type === 'pen') {
      if (skipPrim) {
        continue
      }
      const { x, y, w, h, rotation, flipX, flipY } = component
      const _x = mapCanvasX(x) * scale
      const _y = mapCanvasY(y) * scale
      const _w = mapCanvasWidth(w) * scale
      const _h = mapCanvasHeight(h) * scale
      const {
        points,
        closePath,
        editMode,
      } = component.value as IPenComponent
      ctx.lineWidth = getStrokeWidth()

      if (fontRenderStyle.value === 'color') {
        ctx.beginPath()
      }

      // 在编辑模式下，使用固定的初始边界框；否则使用当前点的边界框
      const fixedBounds = editMode ? editModeFixedBounds.get(component.uuid) : undefined
      let _points = transformPoints(points, {
        x, y, w, h, rotation: 0, flipX, flipY,
      }, fixedBounds)
      _points = applyLayoutTransformToPoints(options, _points)
      _points = _points.map((point) => {
        return mapCanvasCoords({
          x: point.x * scale,
          y: point.y * scale,
        })
      })
      ctx.translate(mapCanvasX(options.offset?.x || 0), mapCanvasY(options.offset?.y || 0))
      ctx.translate(_x + _w / 2, _y + _h / 2)
      ctx.rotate(rotation * Math.PI / 180)
      ctx.translate(-(_x + _w / 2), -(_y + _h / 2))
      
      if (_points.length >= 1) {
        ctx.moveTo(_points[0].x, _points[0].y)
        for (let i = 1; i < _points.length - 2; i += 3) {
          if (i + 2 < _points.length) {
            ctx.bezierCurveTo(_points[i].x, _points[i].y, _points[i + 1].x, _points[i + 1].y, _points[i + 2].x, _points[i + 2].y)
          }
        }
        if (closePath) {
          ctx.closePath()
        }
      }

      const eff = effectivePrimitiveFillColor(component, options)
      if (fontRenderStyle.value === 'color') {
        ctx.fillStyle = eff
        ctx.strokeStyle = eff
        ctx.fill()
        ctx.stroke()
        ctx.setTransform(1, 0, 0, 1, 0, 0)
      } else if (fontRenderStyle.value !== 'black') {
        // 描边模式: 统一黑色, 不按组件 fillColor (避免镂空轮廓识别出的白色洞描成白边)
        ctx.strokeStyle = '#000'
        ctx.stroke()
        ctx.setTransform(1, 0, 0, 1, 0, 0)
      } else {
        ctx.strokeStyle = '#000'
        ctx.stroke()
        ctx.setTransform(1, 0, 0, 1, 0, 0)
      }
    }

    // 渲染多边形组件
    if (component.type === 'polygon') {
      if (skipPrim) {
        continue
      }
      const { x, y, w, h, rotation, flipX, flipY } = component
      const _x = mapCanvasX(x) * scale
      const _y = mapCanvasY(y) * scale
      const _w = mapCanvasWidth(w) * scale
      const _h = mapCanvasHeight(h) * scale
      const {
        points,
      } = component.value as IPolygonComponent
      ctx.lineWidth = getStrokeWidth()
      let _points = transformPoints(points, {
        x, y, w, h, rotation: 0, flipX, flipY,
      })
      _points = applyLayoutTransformToPoints(options, _points)
      _points = _points.map((point) => {
        return mapCanvasCoords({
          x: point.x * scale,
          y: point.y * scale,
        })
      })

      if (fontRenderStyle.value === 'color') {
        ctx.beginPath()
      }
      ctx.translate(mapCanvasX(options.offset?.x || 0), mapCanvasY(options.offset?.y || 0))
      ctx.translate(_x + _w / 2, _y + _h / 2)
      ctx.rotate(rotation * Math.PI / 180)
      ctx.translate(-(_x + _w / 2), -(_y + _h / 2))
      
      if (_points.length >= 1) {
        ctx.moveTo(_points[0].x, _points[0].y)
        for (let i = 1; i < _points.length; i++) {
          ctx.lineTo(_points[i].x, _points[i].y)
        }
        ctx.closePath()
      }

      const effPoly = effectivePrimitiveFillColor(component, options)
      if (fontRenderStyle.value === 'color') {
        ctx.fillStyle = effPoly
        ctx.strokeStyle = effPoly
        ctx.fill()
        ctx.stroke()
        ctx.setTransform(1, 0, 0, 1, 0, 0)
      } else if (fontRenderStyle.value !== 'black') {
        // 描边模式: 统一黑色, 不按组件 fillColor (避免镂空轮廓识别出的白色洞描成白边)
        ctx.strokeStyle = '#000'
        ctx.stroke()
        ctx.setTransform(1, 0, 0, 1, 0, 0)
      } else {
        ctx.strokeStyle = '#000'
        ctx.stroke()
        ctx.setTransform(1, 0, 0, 1, 0, 0)
      }
    }

    // 渲染椭圆组件
    if (component.type === 'ellipse') {
      if (skipPrim) {
        continue
      }
      const { x, y, w, h, rotation } = component
      const _x = mapCanvasX(x) * scale
      const _y = mapCanvasY(y) * scale
      const _w = mapCanvasWidth(w) * scale
      const _h = mapCanvasHeight(h) * scale
      const radiusX = _w / 2
      const radiusY = _h / 2
      const centerX = _x + radiusX
      const centerY = _y + radiusY
      ctx.lineWidth = getStrokeWidth()

      if (fontRenderStyle.value === 'color') {
        ctx.beginPath()
      }

      ctx.translate(mapCanvasX(options.offset?.x || 0), mapCanvasY(options.offset?.y || 0))
      ctx.translate(_x + _w / 2, _y + _h / 2)
      ctx.rotate(rotation * Math.PI / 180)
      ctx.translate(-(_x + _w / 2), -(_y + _h / 2))
      ctx.moveTo(centerX + radiusX, centerY)
      ctx.ellipse(centerX, centerY, radiusX, radiusY, 0, 0, 2 * Math.PI)
      ctx.closePath()

      const effEll = effectivePrimitiveFillColor(component, options)
      if (fontRenderStyle.value === 'color') {
        ctx.fillStyle = effEll
        ctx.strokeStyle = effEll
        ctx.fill()
        ctx.stroke()
        ctx.setTransform(1, 0, 0, 1, 0, 0)
      } else if (fontRenderStyle.value !== 'black') {
        // 描边模式: 统一黑色, 不按组件 fillColor (避免镂空轮廓识别出的白色洞描成白边)
        ctx.strokeStyle = '#000'
        ctx.stroke()
        ctx.setTransform(1, 0, 0, 1, 0, 0)
      } else {
        ctx.strokeStyle = '#000'
        ctx.stroke()
        ctx.setTransform(1, 0, 0, 1, 0, 0)
      }
    }

    // 渲染长方形组件
    if (component.type === 'rectangle') {
      if (skipPrim) {
        continue
      }
      const { x, y, w, h, rotation } = component
      const _x = mapCanvasX(x) * scale
      const _y = mapCanvasY(y) * scale
      const _w = mapCanvasWidth(w) * scale
      const _h = mapCanvasHeight(h) * scale
      const rectWidth = _w
      const rectHeight = _h
      const rectX = _x
      const rectY = _y
      ctx.lineWidth = getStrokeWidth()

      if (fontRenderStyle.value === 'color') {
        ctx.beginPath()
      }

      ctx.translate(mapCanvasX(options.offset?.x || 0), mapCanvasY(options.offset?.y || 0))
      ctx.translate(_x + _w / 2, _y + _h / 2)
      ctx.rotate(rotation * Math.PI / 180)
      ctx.translate(-(_x + _w / 2), -(_y + _h / 2))
      ctx.rect(rectX, rectY, rectWidth, rectHeight)
      ctx.closePath()

      const effRect = effectivePrimitiveFillColor(component, options)
      if (fontRenderStyle.value === 'color') {
        ctx.fillStyle = effRect
        ctx.strokeStyle = effRect
        ctx.fill()
        ctx.stroke()
        ctx.setTransform(1, 0, 0, 1, 0, 0)
      } else if (fontRenderStyle.value !== 'black') {
        // 描边模式: 统一黑色, 不按组件 fillColor (避免镂空轮廓识别出的白色洞描成白边)
        ctx.strokeStyle = '#000'
        ctx.stroke()
        ctx.setTransform(1, 0, 0, 1, 0, 0)
      } else {
        ctx.strokeStyle = '#000'
        ctx.stroke()
        ctx.setTransform(1, 0, 0, 1, 0, 0)
      }
    }
  }
  
  // 绘制最后的路径（与原工程 canvas.ts 一致：仅 black / fill 时 compound fill；轮廓由各组件已描边完成）
  if (currentPathStarted && fontRenderStyle.value !== 'color') {
    ctx.closePath()
    ctx.strokeStyle = '#000'
    if (fontRenderStyle.value === 'black' || options.fill) {
      if (import.meta.env.DEV) {
        console.log(`[EditorCanvas.renderCanvas] compound fill("nonzero") — fontRenderStyle="${fontRenderStyle.value}" fill=${options.fill}`)
      }
      ctx.fillStyle = '#000'
      ctx.fill('nonzero')
    }
  }

  if (fontRenderStyle.value === 'black' && options.needsBeginPath) {
    ctx.fillStyle = '#000'
    ctx.fill('nonzero')
    ctx.closePath()
  }
}

/**
 * 渲染字形
 */
function renderGlyph(
  glyph: CustomGlyph,
  canvas: HTMLCanvasElement,
  renderBackground: boolean,
  fill: boolean,
  useSkeletonGrid: boolean
): void {
  // 调用字形实例的 render 方法
  glyph.render(canvas, renderBackground, { x: 0, y: 0 }, fill, 1, '#000')
}

/**
 * 主渲染函数
 * 用于字符编辑界面和字形编辑界面
 */
export function render(
  canvas: HTMLCanvasElement,
  renderBackground: boolean = true,
  forceUpdate: boolean = false,
  options: {
    mode: 'character' | 'glyph'
    character?: ICharacterFileLite
    glyph?: ICustomGlyph
    components?: IComponent[]
    background?: IBackground
    grid?: IGrid
    /** 字符九宫格预览：initialGrid + currentGrid + 可选 gridEditTarget */
    layoutTransformGrid?: ILayoutTransformGrid
    /** 拖拽期局部重绘: 只绘制这些 uuid 的组件(配合渲染背景=false + 外部 blit 静态层) */
    onlyComponentUUIDs?: string[]
    /** 拖拽期局部重绘: 静态层快照时跳过这些 uuid 的组件 */
    skipComponentUUIDs?: string[]
    /** 跳过开头的 clearCanvas(局部重绘每帧 pass 由调用方先 blit 静态层, 清屏会抹掉 blit) */
    skipClear?: boolean
    /** 叠加层渲染: 世界坐标偏移(把组件平移到小叠加层的本地坐标) */
    offset?: { x: number; y: number }
  } = { mode: 'character' }
): void {
  if (import.meta.env.DEV) {
    const computedStyle = window.getComputedStyle(canvas)
    const displayWidth = parseFloat(computedStyle.width) || 0
    const displayHeight = parseFloat(computedStyle.height) || 0
    console.log('[EditorCanvasRenderer.render] Starting render:', {
      mode: options.mode,
      canvasActualSize: { width: canvas.width, height: canvas.height },
      canvasDisplaySize: { width: displayWidth, height: displayHeight },
      canvasSizeRatio: { 
        widthRatio: canvas.width / (displayWidth || 1), 
        heightRatio: canvas.height / (displayHeight || 1) 
      },
      hasCharacter: !!options.character,
      hasGlyph: !!options.glyph,
      glyphUUID: options.glyph?.uuid,
      glyphName: options.glyph?.name,
      componentsCount: options.components?.length || 0,
      forceUpdate
    })
  }
  if (!options.skipClear) {
    clearCanvas(canvas)
  }

  // 默认背景和网格配置
  const defaultBackground: IBackground = {
    type: BackgroundType.Transparent,
    color: '#FFFFFF'
  }
  const defaultGrid: IGrid = {
    type: GridType.None,
    precision: 20
  }
  
  const background = options.background || defaultBackground
  const grid = options.grid || defaultGrid
  
  if (renderBackground) {
    fillBackground(canvas, background, grid)
  } else if (background.color) {
      const ctx = canvas.getContext('2d')
    if (ctx) {
      ctx.fillStyle = background.color
      ctx.fillRect(0, 0, canvas.width, canvas.height)
    }
  }

  // 背景字体提示：绘制在背景之上、字符轮廓之下
  // (拖拽期局部重绘的每帧 pass 不重画提示: 静态层 blit 已包含)
  if (options.mode === 'character' && !options.onlyComponentUUIDs) {
    renderBackgroundFontHint(canvas, options.character)
    // 背景字面框：与提示同层
    renderFaceBox(canvas, options.character)
  }

  if (options.mode === 'character') {
    const renderComponents = options.onlyComponentUUIDs
      ? (options.components || []).filter((c) => options.onlyComponentUUIDs!.includes(c.uuid))
      : options.skipComponentUUIDs
        ? (options.components || []).filter((c) => !options.skipComponentUUIDs!.includes(c.uuid))
        : options.components
    if (renderComponents && renderComponents.length > 0) {
      if (import.meta.env.DEV) {
        console.log('[EditorCanvasRenderer] Rendering character components:', {
          componentsCount: renderComponents.length,
          componentTypes: renderComponents.map(c => c.type)
        })
      }
      // 计算 scale：canvas 显示尺寸 / canvas 实际尺寸
      // 如果 canvas 实际尺寸是 2000，显示尺寸是 500，scale 应该是 1（因为坐标已经通过 mapCanvasX/Y 映射了）
      // 但为了确保组件渲染到整个 canvas，我们需要确保坐标映射正确
      const layoutBundle = options.layoutTransformGrid
      const useSkeletonGrid = options.character?.info?.useSkeletonGrid ?? false
      renderCanvas(renderComponents, canvas, {
        forceUpdate,
        fill: false,
        offset: options.offset || { x: 0, y: 0 },
        scale: 1,
        grid: layoutBundle,
        useSkeletonGrid,
        skipPrimitivesForSkeletonPreview: false,
        needsBeginPath: true,
      })
    } else {
      if (import.meta.env.DEV) {
        console.warn('[EditorCanvasRenderer] No components to render for character mode')
      }
    }
  } else if (options.mode === 'glyph') {
    // 如果传入了 components，优先使用 components 渲染（字形编辑界面）
    if (options.components && options.components.length > 0) {
      if (import.meta.env.DEV) {
        console.log('[EditorCanvasRenderer] Rendering glyph components:', {
          componentsCount: options.components.length,
          componentTypes: options.components.map(c => c.type)
        })
      }
      // 1. 先渲染外部组件（editingGlyph.value.components）
      renderCanvas(options.components, canvas, {
        forceUpdate,
        fill: false,
        offset: { x: 0, y: 0 },
        scale: 1, // scale 保持为 1，坐标映射由 mapCanvasX/Y 处理
        needsBeginPath: true,
      })
      
      // 2. 然后渲染内部组件（字形实例的 _components，即脚本生成的组件）
    if (options.glyph) {
        const instanceKey = options.glyph.uuid
        
        // 先检查实例是否存在，以及是否有 tempData（正在拖拽中）
        // 注意：优先检查编辑状态，因为编辑状态的实例应该优先使用
        // 如果实例既在编辑状态又在临时状态（比如脚本执行后），应该使用编辑状态的实例
        let existingInstance: CustomGlyph | null = null
        if (instanceManager.isEditing(instanceKey)) {
          existingInstance = instanceManager.getInstance(
            instanceKey,
            () => new CustomGlyph(options.glyph!),
            'glyph'
          ) as CustomGlyph
        } else if (instanceManager.isTemporary(instanceKey)) {
          existingInstance = instanceManager.acquireTemporaryInstance(
            instanceKey,
            () => new CustomGlyph(options.glyph!),
            'glyph'
          ) as CustomGlyph
        }
        
        if (import.meta.env.DEV) {
          console.log('[EditorCanvasRenderer] Checking instance for internal components:', {
            instanceKey,
            hasExistingInstance: !!existingInstance,
            isEditing: instanceManager.isEditing(instanceKey),
            isTemporary: instanceManager.isTemporary(instanceKey),
            hasTempData: !!existingInstance?.tempData,
            componentsCount: existingInstance?._components?.length || 0,
            forceUpdate
          })
        }
        
        // 如果实例有 tempData（正在拖拽中），不应该执行脚本（避免重置拖拽修改）
        const hasTempData = !!existingInstance?.tempData
        const isSkeletonBindingMode = !!options.glyph?.skeleton?.onSkeletonBind
        const hasSkeleton = !!options.glyph?.skeleton
        
        // 检查是否需要执行脚本
        // 注意：脚本可能产出内置组件（_components）或子字形引用（_glyph.components），需检查两者
        const hasBuiltinComps = existingInstance?._components?.length > 0
        const hasGlyphComps = (existingInstance?._glyph?.components?.length || 0) > 0
        const hasAnyComps = hasBuiltinComps || hasGlyphComps

        let needsScriptExecution = false
        if (!existingInstance) {
          needsScriptExecution = true
        } else if (!hasAnyComps) {
          needsScriptExecution = true
        } else if (forceUpdate) {
          needsScriptExecution = true
        }
        
        // 如果有 tempData，不应该执行脚本
        if (hasTempData) {
          needsScriptExecution = false
        }

        // 骨架绑定/拖拽模式：不要执行脚本。
        // 原工程在该模式下只显示骨架关键点供绑定，不生成/重算内置组件；
        // 同时 ScriptExecutor 每次执行脚本会 clear() 实例，导致刚生成的 joints 被清空。
        if (isSkeletonBindingMode) {
          needsScriptExecution = false
        }

        // 有 skeleton 的字形：关键点/辅助线由 strokeFnMap 生成（ScriptExecutor 内部处理），不依赖脚本生成内置组件。
        // 同时避免因为 “no components” 导致每次 render 都重复执行脚本（clear -> 重建）的循环。
        if (hasSkeleton) {
          needsScriptExecution = false
          // glyphSkeleton 例外：需要执行一次脚本来生成关节/辅助线（脚本不通过 strokeFnMap 执行）
          if ((options.glyph?.skeleton as any)?.type === 'glyphSkeleton') {
            if (!existingInstance || existingInstance.getJoints?.()?.length === 0) {
              needsScriptExecution = true
            }
          }
        }

        // 无脚本且无骨架的字形（如只有钢笔组件）：executeGlyphScript 只会 clear() _components 而不会重新填充，
        // _components 永远为空 → needsScriptExecution 永远为 true → 死循环。
        const hasScript = !!(options.glyph?.script || options.glyph?.script_reference)
        if (!hasScript && !hasSkeleton) {
          needsScriptExecution = false
        }

        if (needsScriptExecution) {
          if (import.meta.env.DEV) {
            console.log('[EditorCanvasRenderer] ✅ Executing script for internal components:', {
              instanceKey,
              hasExistingInstance: !!existingInstance,
              hasTempData: false,
              needsScriptExecution,
              reason: !existingInstance ? 'no instance' : 
                      (!existingInstance._components || !existingInstance._components.length) ? 'no components' : 
                      forceUpdate ? 'forceUpdate' : 'unknown'
            })
          }
          // 执行脚本（脚本内部会获取或创建实例）
          executeGlyphScript(options.glyph, instanceKey)
          
          // 脚本执行后，立即重新获取实例，确保获取到最新的 _components
          if (instanceManager.isEditing(instanceKey)) {
            existingInstance = instanceManager.getInstance(
              instanceKey,
              () => new CustomGlyph(options.glyph!),
              'glyph'
            ) as CustomGlyph
          } else if (instanceManager.isTemporary(instanceKey)) {
            existingInstance = instanceManager.acquireTemporaryInstance(
              instanceKey,
              () => new CustomGlyph(options.glyph!),
              'glyph'
            ) as CustomGlyph
          }
          
          if (import.meta.env.DEV) {
            console.log('[EditorCanvasRenderer] After script execution:', {
              instanceKey,
              hasInstance: !!existingInstance,
              componentsCount: existingInstance?._components?.length || 0
            })
          }
        } else {
          if (import.meta.env.DEV) {
            console.log('[EditorCanvasRenderer] ⚠️ Skipping script execution:', {
              instanceKey,
              hasExistingInstance: !!existingInstance,
              hasTempData,
              isSkeletonBindingMode,
              hasComponents: !!existingInstance?._components?.length,
              componentsCount: existingInstance?._components?.length || 0,
              forceUpdate
            })
          }
        }
        
        // 使用 existingInstance（如果脚本已执行，existingInstance 已经是最新的）
        // 否则重新获取实例（确保获取到最新的实例）
        let glyphInstance: CustomGlyph | null = existingInstance
        
        if (!glyphInstance) {
          // 如果 existingInstance 不存在，重新获取实例
          if (instanceManager.isEditing(instanceKey)) {
            // 字形编辑界面，使用 getInstance（编辑状态）
            glyphInstance = instanceManager.getInstance(
              instanceKey,
              () => new CustomGlyph(options.glyph!),
              'glyph'
            ) as CustomGlyph
          } else if (instanceManager.isTemporary(instanceKey)) {
            // 临时实例（可能是从其他场景创建的）
            glyphInstance = instanceManager.acquireTemporaryInstance(
              instanceKey,
              () => new CustomGlyph(options.glyph!),
              'glyph'
            ) as CustomGlyph
          } else {
            // 其他情况，使用 getOrCreateGlyphInstance
            glyphInstance = instanceManager.getOrCreateGlyphInstance(
              options.glyph,
              () => new CustomGlyph(options.glyph!)
            ) as CustomGlyph
          }
        }
        
        if (!glyphInstance) {
          if (import.meta.env.DEV) {
            console.warn('[EditorCanvasRenderer] Failed to get glyph instance:', {
              instanceKey,
              isEditing: instanceManager.isEditing(instanceKey),
              isTemporary: instanceManager.isTemporary(instanceKey)
            })
          }
          return
        }
        
        if (import.meta.env.DEV) {
          console.log('[EditorCanvasRenderer] Final instance for rendering:', {
            instanceKey,
            hasInstance: !!glyphInstance,
            componentsCount: glyphInstance._components?.length || 0,
            componentTypes: glyphInstance._components?.map((c: any) => c.type || 'unknown') || []
          })
        }
        
        // 渲染内部组件（_components）
        // glyphSkeleton 类型不渲染脚本组件
        const isGlyphSkeleton = (options.glyph?.skeleton as any)?.type === 'glyphSkeleton'
        if (!isGlyphSkeleton && glyphInstance && glyphInstance._components && glyphInstance._components.length > 0) {
          if (import.meta.env.DEV) {
            console.log('[EditorCanvasRenderer] Rendering internal components (_components):', {
              instanceKey,
              internalComponentsCount: glyphInstance._components.length,
              componentTypes: glyphInstance._components.map((c: any) => c.type || 'unknown')
            })
          }
          
          const ctx = canvas.getContext('2d')
          if (ctx) {
            const scriptTint =
              (options.glyph as { fillColor?: string } | undefined)?.fillColor?.trim() || '#000'
            // 确保清除之前可能留下的路径状态
            ctx.beginPath()
            
            // 调用每个内部组件的 render 方法
            glyphInstance._components.forEach((component: any, index: number) => {
              if (component.render) {
                if (import.meta.env.DEV) {
                  console.log(`[EditorCanvasRenderer] Rendering internal component ${index}:`, {
                    type: component.type,
                    hasRender: !!component.render
                  })
                }
                const hasOwnColor = fontRenderStyle.value === 'color' && !!component.fillColor
                if (hasOwnColor) {
                  // 先把此前累积的无色组件路径按父字形色冲刷掉，
                  // 否则无色组件会被错误填成下一个有色组件的颜色
                  ctx.fillStyle = scriptTint
                  ctx.fill('nonzero')
                  ctx.closePath()
                  ctx.beginPath()
                }
                // 内置组件自身 fillColor 优先于字形 fillColor（scriptTint）
                component.render(canvas, {
                  offset: { x: 0, y: 0 },
                  scale: 1,
                  fillColor: fontRenderStyle.value === 'black' ? '#000' : (component.fillColor || scriptTint),
                })
                // 彩色模式：内置组件有自己的 fillColor 时立即按该颜色填充并隔离路径
                if (hasOwnColor) {
                  ctx.fillStyle = component.fillColor
                  ctx.fill('nonzero')
                  ctx.closePath()
                  ctx.beginPath()
                }
              } else {
                if (import.meta.env.DEV) {
                  console.warn(`[EditorCanvasRenderer] Internal component ${index} has no render method:`, {
                    type: component.type,
                    component: component
                  })
                }
              }
            })
            
            // 根据渲染样式填充（与 CustomGlyph.render 一致）
            if (fontRenderStyle.value === 'black' || forceUpdate) {
              ctx.fillStyle = '#000'
              ctx.fill('nonzero')
              ctx.closePath()
            } else if (fontRenderStyle.value === 'color') {
              ctx.fillStyle = scriptTint
              ctx.fill('nonzero')
              ctx.closePath()
            } else {
              ctx.closePath()
            }
            // 清除复合路径，避免路径残留到下次渲染（renderJoints/renderRefLines
            // 中的 beginPath 原本隐式清除了这里累积的路径，关闭显示后该清理缺失导致残影）
            ctx.beginPath()
          }
        } else {
          if (import.meta.env.DEV) {
            console.log('[EditorCanvasRenderer] No internal components to render:', {
              instanceKey,
              hasInstance: !!glyphInstance,
              hasComponents: !!glyphInstance?._components,
              componentsCount: glyphInstance?._components?.length || 0,
              hasTempData: !!glyphInstance?.tempData
            })
          }
        }
      }
    } else if (options.glyph) {
      // 如果没有传入 components，使用字形实例的 render 方法（用于预览等场景）
      if (import.meta.env.DEV) {
        console.log('[EditorCanvasRenderer] Using renderGlyph path (no components):', {
          glyphUUID: options.glyph.uuid,
          glyphName: options.glyph.name,
          canvasActualSize: { width: canvas.width, height: canvas.height },
          computedStyle: window.getComputedStyle(canvas)
        })
      }
      const glyphInstance = instanceManager.getOrCreateGlyphInstance(
        options.glyph,
        () => new CustomGlyph(options.glyph!)
      ) as CustomGlyph
      // 字形编辑路径在组件列表为空时走此回退分支: 实例 _glyph 是上次脚本执行时的旧快照,
      // 直接渲染会把已删除组件画回画布(图片识别钢笔删除后轮廓残留)。
      // 渲染前同步为当前字形数据, 保证画布与 store 一致。
      glyphInstance._glyph = options.glyph
      if (import.meta.env.DEV) {
        console.log('[EditorCanvasRenderer] Glyph instance before renderGlyph:', {
          instanceKey: options.glyph.uuid,
          hasInstance: !!glyphInstance,
          _componentsCount: glyphInstance._components?.length || 0,
          isEditing: instanceManager.isEditing(options.glyph.uuid),
          isTemporary: instanceManager.isTemporary(options.glyph.uuid)
        })
      }
      renderGlyph(glyphInstance, canvas, renderBackground, false, false)
    } else {
      if (import.meta.env.DEV) {
        console.warn('[EditorCanvasRenderer] No components or glyph to render for glyph mode')
      }
    }
  }
}
