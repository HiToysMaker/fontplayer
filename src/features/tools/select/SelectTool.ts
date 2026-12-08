/**
 * 选择工具
 * 单例模式，负责组件选择和变换
 */

import { BaseTool } from '../base/BaseTool'
import type { IToolConfig, SelectControlType } from '../base/types'
import { useCharacterStore } from '@/stores/character'
import { useGlyphStore } from '@/stores/glyph'
import { useCharacterGridEditStore } from '@/stores/characterGridEdit'
import { computeGridCoords } from '@/core/utils/grid'
import { distance, rotatePoint, inComponentBound, leftTop, leftBottom, rightTop, rightBottom, angleBetween } from '@/core/utils/math'
import { mapCanvasX, mapCanvasY, mapCanvasWidth, mapCanvasHeight } from '@/utils/canvas'
import type { IComponent, IPenComponent, IGlyphComponent, ICustomGlyph, IPolygonComponent, IRectangleComponent, IEllipseComponent } from '@/core/types'
import { computeGlyphComponentBoundingBox } from '@/core/utils/glyphBounds'
import { glyphDragActive } from '@/features/tools/glyphDragger/dragState'
import { getStrokeWidth } from '@/utils/canvas-utils'
import { PenSelectTool } from './PenSelectTool'
import { instanceManager } from '@/core/instance/InstanceManager'
import { DraggerManager } from '../glyphDragger'
import { roundToPrecision } from '@/utils/number'
import { skeletonFreeEdit, onSkeletonDragging, onSkeletonBind } from '@/stores/skeletonDragger'
import { orderedListWithItemsForGlyph } from '@/core/utils/glyph'

/**
 * 选择工具单例
 */
export class SelectTool extends BaseTool {
  private static instance: SelectTool | null = null
  private selectControl: SelectControlType = 'null'
  private lastX: number = -1
  private lastY: number = -1
  private mousedown: boolean = false
  private mousemove: boolean = false
  private penSelectTool: PenSelectTool | null = null
  // 记录拖拽开始时的包围框，用于旋转+缩放时保持稳定的旋转中心
  private initialBBox: { x: number; y: number; w: number; h: number } | null = null
  // 记录移动操作时上一帧鼠标的屏幕空间坐标（不经旋转变换，避免旋转组件移动时跳动）
  private lastMX: number = -1
  private lastMY: number = -1

  /** 重叠组件：连续同一点点击时轮换选中；坐标为逻辑坐标系 */
  private overlapPickCoord: { x: number; y: number } | null = null
  private overlapPickFingerprint = ''
  private static readonly OVERLAP_PICK_COORD_EPS = 4

  // 事件处理器引用（用于解绑）
  private mouseDownHandler: ((e: MouseEvent) => void) | null = null
  private mouseMoveHandler: ((e: MouseEvent) => void) | null = null
  private mouseUpHandler: ((e: MouseEvent) => void) | null = null
  private keyDownHandler: ((e: KeyboardEvent) => void) | null = null

  private constructor(canvas: HTMLCanvasElement, config: IToolConfig) {
    super(canvas, config)
  }

  /**
   * 获取单例实例
   */
  static getInstance(canvas?: HTMLCanvasElement, config?: IToolConfig): SelectTool {
    if (!SelectTool.instance) {
      if (!canvas || !config) {
        throw new Error('SelectTool: canvas and config are required for first initialization')
      }
      SelectTool.instance = new SelectTool(canvas, config)
    }
    return SelectTool.instance
  }

  /**
   * 重置单例（用于测试）
   */
  static reset(): void {
    if (SelectTool.instance) {
      SelectTool.instance.cleanup()
      SelectTool.instance = null
    }
    // 同时重置 PenSelectTool 单例，避免切换编辑界面（字符↔字形）时
    // PenSelectTool 仍持有旧 canvas 引用和错误的 mode 配置
    PenSelectTool.reset()
  }

  get name(): string {
    return 'select'
  }

  /**
   * 获取当前选择控制状态（用于鼠标样式）
   */
  getSelectControl(): SelectControlType {
    return this.selectControl
  }

  async init(): Promise<void> {
    // 初始化钢笔编辑工具
    if (!this.penSelectTool) {
      this.penSelectTool = PenSelectTool.getInstance(this.canvas, this.config)
    }
  }

  activate(): void {
    this.isActive = true
    this.bindEvents()
    this.setRenderFunction(this.renderSelectEditor.bind(this))
    // 检查当前选中的组件是否是钢笔组件且处于编辑模式
    this.updatePenSelectToolState()
  }

  /**
   * 更新 penSelectTool 的激活状态
   * 根据当前选中的组件类型和编辑模式来决定是否激活 penSelectTool
   */
  private updatePenSelectToolState(): void {
    if (!this.penSelectTool) return

    const characterStore = useCharacterStore()
    const glyphStore = useGlyphStore()
    const isGlyph = this.config.mode === 'glyph'
    
    const selectedComponent = isGlyph ? (glyphStore as any).selectedComponent : (characterStore as any).selectedComponent

    // 锁定组件: 停用 penSelectTool (锁定即使编辑模式开启也不可编辑)
    if (selectedComponent?.lock && this.penSelectTool?.isToolActive()) {
      this.penSelectTool.deactivate()
    }

    // 检查是否是钢笔组件且处于编辑模式
    if (selectedComponent && selectedComponent.type === 'pen') {
      const penComponent = selectedComponent.value as unknown as IPenComponent
      // 确保 editMode 属性存在（可能因为 modifyComponent 更新时被保留）
      if (penComponent && penComponent.editMode === true && !selectedComponent.lock) {
        // 激活 penSelectTool
        if (!this.penSelectTool.isToolActive()) {
          // 重置初始边界框，确保每次进入编辑模式时重新计算
          this.penSelectTool.resetInitialBounds()
          this.penSelectTool.activate()
        }
        return
      }
    }

    // 骨架自由编辑模式：字形组件内的所有普通钢笔轮廓进入编辑模式
    if (selectedComponent && selectedComponent.type === 'glyph' && skeletonFreeEdit.value) {
      const glyphValue = selectedComponent.value as ICustomGlyph
      const orderedComponents = orderedListWithItemsForGlyph(glyphValue)
      const innerPens = orderedComponents.filter(c => c.type === 'pen')
      const editPens = innerPens.filter((c) => (c.value as unknown as IPenComponent)?.editMode === true)
      if (editPens.length > 0) {
        const prev = PenSelectTool.skeletonFreeEditContext
        PenSelectTool.skeletonFreeEditContext = {
          glyphComponent: selectedComponent,
          pens: innerPens.map((c) => ({
            penComponent: c.value as unknown as IPenComponent,
            penUUID: c.uuid,
          })),
          // 工具重激活时保持上次 active 钢笔（若仍存在）
          activePenUUID: prev && prev.pens.some((p) => p.penUUID === prev.activePenUUID)
            ? prev.activePenUUID
            : innerPens[0].uuid,
        }
        if (!this.penSelectTool.isToolActive()) {
          this.penSelectTool.resetInitialBounds()
          this.penSelectTool.activate()
        }
        return
      }
    }

    // 清理骨架自由编辑上下文（如果不在骨架编辑模式或editMode已被关闭）
    if (PenSelectTool.skeletonFreeEditContext && this.penSelectTool.isToolActive()) {
      const ctx = PenSelectTool.skeletonFreeEditContext
      const anyEditing = ctx.pens.some((p) => p.penComponent.editMode === true)
      if (!anyEditing || !skeletonFreeEdit.value) {
        if (!this.penSelectTool.isDragging()) {
          this.penSelectTool.deactivate()
          PenSelectTool.skeletonFreeEditContext = null
          this.penSelectTool.resetInitialBounds()
        }
      }
    }

    // 不是钢笔组件或不在编辑模式，停用 penSelectTool
    // 但是，如果 penSelectTool 正在拖拽中，不要停用
    if (this.penSelectTool.isToolActive()) {
      // 检查是否正在拖拽
      if (!this.penSelectTool.isDragging()) {
        this.penSelectTool.deactivate()
        // 重置初始边界框，为下次进入编辑模式做准备
        this.penSelectTool.resetInitialBounds()
      }
    }
  }

  deactivate(): void {
    this.isActive = false
    this.unbindEvents()
    this.selectControl = 'null'
    this.mousedown = false
    this.mousemove = false
    this.lastX = -1
    this.lastY = -1
    this.lastMX = -1
    this.lastMY = -1
    this.initialBBox = null
    this.resetOverlapPickState()
    // 切换工具时同步停用钢笔编辑工具（解除事件监听与激活标记），
    // 切回选择工具时由 updatePenSelectToolState 重新激活
    if (this.penSelectTool && this.penSelectTool.isToolActive()) {
      this.penSelectTool.deactivate()
    }
  }

  cleanup(): void {
    this.deactivate()
    if (this.penSelectTool) {
      this.penSelectTool.cleanup()
      this.penSelectTool = null
    }
    this.setRenderFunction(null)
  }

  /**
   * 绑定事件
   */
  private bindEvents(): void {
    this.mouseDownHandler = this.onMouseDown.bind(this)
    this.mouseMoveHandler = this.onMouseMove.bind(this)
    this.mouseUpHandler = this.onMouseUp.bind(this)
    this.keyDownHandler = this.onKeyDown.bind(this)

    this.canvas.addEventListener('mousedown', this.mouseDownHandler)
    document.addEventListener('mousemove', this.mouseMoveHandler)
    document.addEventListener('mouseup', this.mouseUpHandler)
    this.canvas.addEventListener('keydown', this.keyDownHandler)
  }

  /**
   * 解绑事件
   */
  private unbindEvents(): void {
    if (this.mouseDownHandler) {
      this.canvas.removeEventListener('mousedown', this.mouseDownHandler)
      this.mouseDownHandler = null
    }
    if (this.mouseMoveHandler) {
      document.removeEventListener('mousemove', this.mouseMoveHandler)
      this.mouseMoveHandler = null
    }
    if (this.mouseUpHandler) {
      document.removeEventListener('mouseup', this.mouseUpHandler)
      this.mouseUpHandler = null
    }
    if (this.keyDownHandler) {
      this.canvas.removeEventListener('keydown', this.keyDownHandler)
      this.keyDownHandler = null
    }
  }

  /**
   * 检查点是否在字形组件内部
   * 使用与 glyphDragger 相同的逻辑：基于实际轮廓点计算包围框
   */
  private glyphComponentContainsPoint(
    point: { x: number; y: number },
    component: IComponent,
    tolerance: number = 15
  ): boolean {
    if (!component || !component.visible || component.type !== 'glyph') {
      return false
    }

    // 计算字形组件的全局原点（与 glyphDragger 的 getOrigin 一致）
    const origin = {
      ox: (component as any).ox || 0,
      oy: (component as any).oy || 0,
    }

    const bbox = computeGlyphComponentBoundingBox(component, origin)
    const px = point.x
    const py = point.y

    if (bbox) {
      const { x, y, w, h } = bbox
      const isInBounds = (
        px >= x - tolerance &&
        px <= x + w + tolerance &&
        py >= y - tolerance &&
        py <= y + h + tolerance
      )
      if (import.meta.env.DEV) {
        console.log('[glyphComponentContainsPoint]', {
          componentUUID: component.uuid,
          point: { x: px, y: py },
          origin,
          bbox: { x, y, w, h },
          tolerance,
          isInBounds,
        })
      }
      return isInBounds
    }

    // 无轮廓 bbox 时（如纯骨架字形）：用与 BaseGlyphDragger 一致的 fallback，以原点为中心默认范围，保证单击画布仍能选中该字形
    const unitsPerEm = 1000
    const half = unitsPerEm / 4
    const fallbackX = origin.ox - half
    const fallbackY = origin.oy - half
    const fallbackW = unitsPerEm / 2
    const fallbackH = unitsPerEm / 2
    const isInFallback = (
      px >= fallbackX - tolerance &&
      px <= fallbackX + fallbackW + tolerance &&
      py >= fallbackY - tolerance &&
      py <= fallbackY + fallbackH + tolerance
    )
    if (import.meta.env.DEV) {
      console.log('[glyphComponentContainsPoint] bbox null, using fallback', {
        componentUUID: component.uuid,
        point: { x: px, y: py },
        origin,
        isInFallback,
      })
    }
    return isInFallback
  }

  /**
   * 检查点是否在字形子组件内部
   */
  private glyphItemContainsPoint(
    point: { x: number; y: number },
    component: IGlyphComponent,
    offset: { x: number; y: number },
    tolerance: number
  ): boolean {
    if (!component) return false

    if (component.type === 'glyph') {
      // 递归处理嵌套的字形组件
      const childOffset = {
        x: offset.x + (component.ox || 0),
        y: offset.y + (component.oy || 0),
      }
      return this.glyphComponentContainsPoint(point, component as unknown as IComponent, tolerance)
    }

    // 先检查边界框
    const componentX = component.x + offset.x
    const componentY = component.y + offset.y
    const componentW = component.w
    const componentH = component.h

    if (!inComponentBound(point, {
      x: componentX,
      y: componentY,
      w: componentW,
      h: componentH,
      rotation: component.rotation || 0,
    }, tolerance)) {
      return false
    }

    // 根据组件类型进行精确检测
    const value = component.value
    if (!value) return false

    // 将点转换到组件坐标系（考虑旋转）
    const { x: _x, y: _y } = rotatePoint(
      point,
      { x: componentX + componentW / 2, y: componentY + componentH / 2 },
      -(component.rotation || 0)
    )

    const relativeX = _x - componentX
    const relativeY = _y - componentY

    switch (component.type) {
      case 'pen': {
        // 对于钢笔组件，检查点是否在路径附近
        const penValue = value as unknown as IPenComponent
        const points = penValue.points || []
        if (points.length === 0) return false

        // 简化实现：检查点是否在边界框内（可以后续优化为精确的路径检测）
        return true
      }
      case 'polygon': {
        // 对于多边形组件，检查点是否在多边形内部
        const polygonValue = value as unknown as IPolygonComponent
        const points = polygonValue.points || []
        if (points.length < 3) return false

        // 使用点在多边形内的算法
        return this.pointInPolygon({ x: relativeX, y: relativeY }, points)
      }
      case 'rectangle': {
        // 对于矩形组件，检查点是否在矩形内部
        const rectValue = value as unknown as IRectangleComponent
        const width = rectValue.width || componentW
        const height = rectValue.height || componentH
        return (
          relativeX >= -tolerance &&
          relativeX <= width + tolerance &&
          relativeY >= -tolerance &&
          relativeY <= height + tolerance
        )
      }
      case 'ellipse': {
        // 对于椭圆组件，检查点是否在椭圆内部
        const ellipseValue = value as unknown as IEllipseComponent
        const radiusX = ellipseValue.radiusX || componentW / 2
        const radiusY = ellipseValue.radiusY || componentH / 2
        const centerX = componentW / 2
        const centerY = componentH / 2

        const dx = relativeX - centerX
        const dy = relativeY - centerY
        const rx = radiusX + tolerance
        const ry = radiusY + tolerance

        return (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) <= 1
      }
      default:
        // 对于其他类型，只检查边界框
        return true
    }
  }

  /**
   * 点在多边形内的检测算法（射线法）
   */
  private pointInPolygon(
    point: { x: number; y: number },
    vertices: Array<{ x: number; y: number }>
  ): boolean {
    if (!vertices.length) return false
    let inside = false
    for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
      const xi = vertices[i].x
      const yi = vertices[i].y
      const xj = vertices[j].x
      const yj = vertices[j].y
      const intersect = ((yi > point.y) !== (yj > point.y)) &&
        (point.x < ((xj - xi) * (point.y - yi)) / ((yj - yi) || Number.EPSILON) + xi)
      if (intersect) inside = !inside
    }
    return inside
  }

  /**
   * 鼠标按下事件
   */
  private onMouseDown(e: MouseEvent): void {
    const characterStore = useCharacterStore()
    const glyphStore = useGlyphStore()
    const isGlyph = this.config.mode === 'glyph'
    
    const selectedComponent = isGlyph ? (glyphStore as any).selectedComponent : (characterStore as any).selectedComponent
    
    // 先检查点击位置，判断点击的是哪个组件
    const clickPoint = {
      x: this.getCoord(e.offsetX),
      y: this.getCoord(e.offsetY),
    }
    // 网格布局预览反变换：画布按 currentGrid 渲染，命中测试用真实坐标
    const hitPoint = this.inverseLayoutTransformPoint(clickPoint, isGlyph)

    // 查找点击的组件
    const orderedList = isGlyph 
      ? (glyphStore as any).orderedListWithItemsForCurrentGlyph 
      : (characterStore as any).orderedListWithItemsForCurrentCharacterFile
    
    // 收集所有边界框包含点击点的组件
    const candidateComponents: Array<{ component: IComponent; distance: number }> = []
    
    for (let i = orderedList.length - 1; i >= 0; i--) {
      const component = orderedList[i]
      if (!component || !component.type || component.type === 'group' || !component.visible || component.lock) continue

      // 先检查边界框
      let isInBounds = false
      if (component.type === 'glyph') {
        isInBounds =
          this.glyphComponentContainsPoint(hitPoint, component, 20) ||
          inComponentBound(hitPoint, component, 20)
      } else {
        isInBounds = inComponentBound(hitPoint, component, 20)
      }
      
      if (isInBounds) {
        let centerX: number
        let centerY: number
        if (component.type === 'glyph') {
          const origin = { ox: (component as any).ox || 0, oy: (component as any).oy || 0 }
          const bbox = computeGlyphComponentBoundingBox(component, origin)
          if (!bbox) continue
          centerX = bbox.x + bbox.w / 2
          centerY = bbox.y + bbox.h / 2
        } else {
          centerX = (component.x ?? 0) + (component.w ?? 0) / 2
          centerY = (component.y ?? 0) + (component.h ?? 0) / 2
        }
        const dist = Math.sqrt(
          Math.pow(hitPoint.x - centerX, 2) + Math.pow(hitPoint.y - centerY, 2)
        )
        candidateComponents.push({ component, distance: dist })
      }
    }
    
    // 如果有候选组件，找到最近的
    let clickedComponent: IComponent | null = null
    if (candidateComponents.length > 0) {
      candidateComponents.sort((a, b) => a.distance - b.distance)
      clickedComponent = candidateComponents[0].component
    }
    
    // 如果当前选中的是钢笔组件且处于编辑模式，所有鼠标交互都交由 PenSelectTool 处理。
    // 这里必须拦截全部情况（包括缩放/旋转手柄），防止 SelectTool 在编辑期间
    // 修改 {x,y,w,h}/rotation，导致 editModeFixedBounds 坐标系失效。
    if (selectedComponent && selectedComponent.type === 'pen') {
      const penComponent = selectedComponent.value as unknown as IPenComponent
      if (penComponent.editMode) {
        this.mousedown = false
        this.selectControl = 'null'
        return
      }
    }

    // 锁定保护: 已选中组件的移动/缩放/旋转手柄一律不启动
    if (selectedComponent?.lock) {
      this.mousedown = false
      this.selectControl = 'null'
      return
    }
    
    // 如果点击的是其他组件（不是当前选中的钢笔组件），正常处理选择切换
    // 但需要先检查是否点击在当前选中组件的控制点上

    this.mousedown = true
    this.mousemove = false

    // 对于字形组件：拖拽（无论是骨架关键点还是整体移动）统一交给 glyphDragger 处理，
    // SelectTool 只负责点击选择/切换，不参与 mousedown 拖拽逻辑，避免抢占事件。
    if (selectedComponent && selectedComponent.type === 'glyph') {
      this.mousedown = false
      this.selectControl = 'null'
      return
    }

    if (!selectedComponent || !selectedComponent.visible) {
      // 没有选中组件，标记为需要处理点击选择，但不立即处理
      // 等到 onMouseUp 时再处理，避免重复调用
      this.mousedown = false
      this.selectControl = 'null'
      return
    }

    // 检查是否点击在组件或控制点上
    const { x, y, w, h, rotation } = selectedComponent
    const { x: _x, y: _y } = rotatePoint(
      { x: this.getCoord(e.offsetX), y: this.getCoord(e.offsetY) },
      { x: x + w / 2, y: y + h / 2 },
      -rotation
    )

    const d = 10
    const left_top = { x, y }
    const left_bottom = { x, y: y + h }
    const right_top = { x: x + w, y }
    const right_bottom = { x: x + w, y: y + h }

    // 检查是否点击在控制点上
    const clickedOnScaleControl = 
      distance(_x, _y, left_top.x, left_top.y) <= d ||
      distance(_x, _y, right_top.x, right_top.y) <= d ||
      distance(_x, _y, left_bottom.x, left_bottom.y) <= d ||
      distance(_x, _y, right_bottom.x, right_bottom.y) <= d

    const clickedOnRotateControl =
      leftTop(_x, _y, left_top.x, left_top.y, d) ||
      rightTop(_x, _y, right_top.x, right_top.y, d) ||
      leftBottom(_x, _y, left_bottom.x, left_bottom.y, d) ||
      rightBottom(_x, _y, right_bottom.x, right_bottom.y, d)

    const clickedOnInnerArea = inComponentBound({ x: _x, y: _y }, selectedComponent)

    if (!clickedOnScaleControl && !clickedOnRotateControl && !clickedOnInnerArea) {
      // 点击空白处，标记为需要处理点击选择，但不立即处理
      // 等到 onMouseUp 时再处理，避免重复调用
      this.mousedown = false
      this.selectControl = 'null'
      return
    }

    this.lastX = _x
    this.lastY = _y
    // 同时记录屏幕空间鼠标坐标，供 inner-area 移动使用（不受旋转影响）
    this.lastMX = this.getCoord(e.offsetX)
    this.lastMY = this.getCoord(e.offsetY)

    // 根据点击位置设置 selectControl
    if (clickedOnScaleControl) {
      if (distance(_x, _y, left_top.x, left_top.y) <= d) {
        this.selectControl = 'scale-left-top'
      } else if (distance(_x, _y, right_top.x, right_top.y) <= d) {
        this.selectControl = 'scale-right-top'
      } else if (distance(_x, _y, left_bottom.x, left_bottom.y) <= d) {
        this.selectControl = 'scale-left-bottom'
      } else if (distance(_x, _y, right_bottom.x, right_bottom.y) <= d) {
        this.selectControl = 'scale-right-bottom'
      }
      // 缩放开始时记录初始包围框，用于在有旋转的情况下保持稳定的旋转中心
      this.initialBBox = { x, y, w, h }
    } else if (clickedOnRotateControl) {
      if (leftTop(_x, _y, left_top.x, left_top.y, d)) {
        this.selectControl = 'rotate-left-top'
      } else if (rightTop(_x, _y, right_top.x, right_top.y, d)) {
        this.selectControl = 'rotate-right-top'
      } else if (leftBottom(_x, _y, left_bottom.x, left_bottom.y, d)) {
        this.selectControl = 'rotate-left-bottom'
      } else if (rightBottom(_x, _y, right_bottom.x, right_bottom.y, d)) {
        this.selectControl = 'rotate-right-bottom'
      }
    } else if (clickedOnInnerArea) {
      this.selectControl = 'inner-area'
    }
  }

  /**
   * 鼠标移动事件
   */
  private onMouseMove(e: MouseEvent): void {
    // 字形拖拽期间: 命中测试(逐组件遍历)对每 mousemove 来说是 20+ 组件字符的昂贵开销,
    // 拖拽由 glyphDragger 全权处理, 这里直接跳过
    if (glyphDragActive.value) {
      return
    }
    const characterStore = useCharacterStore()
    const glyphStore = useGlyphStore()
    const isGlyph = this.config.mode === 'glyph'

    const selectedComponent = isGlyph ? (glyphStore as any).selectedComponent : (characterStore as any).selectedComponent
    
    // 检查是否是钢笔组件且处于编辑模式
    // 如果是，penSelectTool 会处理事件，SelectTool 直接返回，不处理
    if (selectedComponent && selectedComponent.type === 'pen') {
      const penComponent = selectedComponent.value as unknown as IPenComponent
      if (penComponent.editMode && this.penSelectTool && this.penSelectTool.isToolActive()) {
        // penSelectTool 已激活，让它处理事件，SelectTool 不处理
        return
      }
    }
    
    // 如果选中的是字形组件，且正在拖拽（mousedown），让 glyphDragger 处理，SelectTool 不处理
    if (this.mousedown && selectedComponent && selectedComponent.type === 'glyph') {
      if (import.meta.env.DEV) {
        console.log('[SelectTool.onMouseMove] Skipping - glyph component drag handled by glyphDragger:', {
          componentUUID: selectedComponent.uuid,
          selectControl: this.selectControl
        })
      }
      return
    }
    
    if (!selectedComponent || !selectedComponent.visible) return

    const { x, y, w, h, rotation, uuid } = selectedComponent

    // 修复Bug2: mousemove 绑定在 document 上，e.offsetX/offsetY 是相对于鼠标所在元素的，
    // 鼠标移出 canvas 后坐标系突变导致跳动。改用 clientX/Y 减去 canvas 的 boundingRect。
    const rect = this.canvas.getBoundingClientRect()
    const canvasRelX = e.clientX - rect.left
    const canvasRelY = e.clientY - rect.top

    // 鼠标在逻辑坐标系中的位置（屏幕空间，包含旋转）
    const mx = this.getCoord(canvasRelX)
    const my = this.getCoord(canvasRelY)

    // 鼠标在组件局部坐标系中的位置（用于旋转、移动、hover 检测）
    const { x: _x, y: _y } = rotatePoint(
      { x: mx, y: my },
      { x: x + w / 2, y: y + h / 2 },
      -rotation
    )

    const modifyComponent = isGlyph ? (glyphStore as any).modifyComponent : (characterStore as any).modifyComponent

    if (this.mousedown && this.selectControl !== 'null') {
      switch (this.selectControl) {
        // 修复Bug3: 旋转后缩放对角顶点漂移问题。
        // 正确算法：新的旋转中心 = 鼠标（屏幕空间）与固定对角顶点（屏幕空间）的中点。
        // 从新中心出发，将鼠标反旋转到局部坐标，推算新的 x/y/w/h。
        // 这样对角顶点在屏幕空间始终保持不动。
        case 'scale-left-top':
        case 'scale-right-top':
        case 'scale-left-bottom':
        case 'scale-right-bottom': {
          const b = this.initialBBox ?? { x, y, w, h }
          const initCenter = { x: b.x + b.w / 2, y: b.y + b.h / 2 }

          // 各缩放手柄对应的固定对角顶点（局部坐标）
          const fixedLocalMap: Record<string, { x: number; y: number }> = {
            'scale-left-top':     { x: b.x + b.w, y: b.y + b.h }, // 固定右下
            'scale-right-top':    { x: b.x,       y: b.y + b.h }, // 固定左下
            'scale-left-bottom':  { x: b.x + b.w, y: b.y       }, // 固定右上
            'scale-right-bottom': { x: b.x,       y: b.y       }, // 固定左上
          }
          const fixedLocal = fixedLocalMap[this.selectControl]

          // 将固定顶点旋转到屏幕空间
          const fixedScreen = rotatePoint(fixedLocal, initCenter, rotation)

          // 新的旋转中心 = 鼠标与固定顶点的中点（屏幕空间）
          const Cnew = { x: (mx + fixedScreen.x) / 2, y: (my + fixedScreen.y) / 2 }

          // 鼠标在新中心坐标系下的局部位置（消去旋转）
          const Mlocal = rotatePoint({ x: mx, y: my }, Cnew, -rotation)

          // 根据拖拽的是哪个角来计算新宽高
          let newW: number, newH: number
          switch (this.selectControl) {
            case 'scale-left-top':
              newW = roundToPrecision(2 * (Cnew.x - Mlocal.x))
              newH = roundToPrecision(2 * (Cnew.y - Mlocal.y))
              break
            case 'scale-right-top':
              newW = roundToPrecision(2 * (Mlocal.x - Cnew.x))
              newH = roundToPrecision(2 * (Cnew.y - Mlocal.y))
              break
            case 'scale-left-bottom':
              newW = roundToPrecision(2 * (Cnew.x - Mlocal.x))
              newH = roundToPrecision(2 * (Mlocal.y - Cnew.y))
              break
            default: // scale-right-bottom
              newW = roundToPrecision(2 * (Mlocal.x - Cnew.x))
              newH = roundToPrecision(2 * (Mlocal.y - Cnew.y))
          }
          const newX = roundToPrecision(Cnew.x - newW / 2)
          const newY = roundToPrecision(Cnew.y - newH / 2)
          modifyComponent(uuid, { w: newW, h: newH, x: newX, y: newY } as Partial<IComponent>)
          break
        }
        case 'inner-area':
          // 字形组件的移动由 glyphDragger 处理，SelectTool 不处理
          if (selectedComponent.type === 'glyph') {
            break
          }
          // 修复移动跳动：平移不需要旋转变换，直接在屏幕空间（mx/my）计算增量。
          // 若用局部坐标 _x/_y，每帧移动后 x/y 变化导致旋转中心漂移，_x/_y 随之跳变。
          if (this.lastMX < 0 || this.lastMY < 0) {
            this.lastMX = mx
            this.lastMY = my
            break
          }
          {
            const dx = mx - this.lastMX
            const dy = my - this.lastMY
            // 不做画布边界钳制: 组件可以自由移动到画布外
            // (此前 Math.max(0, Math.min(canvas - w, ...)) 会把位置吸附到边缘, 产生"卡边跳动")
            const newX = roundToPrecision(x + dx)
            const newY = roundToPrecision(y + dy)
            modifyComponent(uuid, {
              x: newX,
              y: newY,
            } as Partial<IComponent>)
          }
          break
        case 'rotate-left-top': {
          const left_top = { x, y }
          const newRotation = roundToPrecision(
            rotation + angleBetween(
              { x: _x - (x + w / 2), y: _y - (y + h / 2) },
              { x: left_top.x - (x + w / 2), y: left_top.y - (y + h / 2) }
            ),
            1
          )
          modifyComponent(uuid, {
            rotation: newRotation,
          } as Partial<IComponent>)
          break
        }
        case 'rotate-right-top': {
          const right_top = { x: x + w, y }
          const newRotation = roundToPrecision(
            rotation + angleBetween(
              { x: _x - (x + w / 2), y: _y - (y + h / 2) },
              { x: right_top.x - (x + w / 2), y: right_top.y - (y + h / 2) }
            ),
            1
          )
          modifyComponent(uuid, {
            rotation: newRotation,
          } as Partial<IComponent>)
          break
        }
        case 'rotate-left-bottom': {
          const left_bottom = { x, y: y + h }
          const newRotation = roundToPrecision(
            rotation + angleBetween(
              { x: _x - (x + w / 2), y: _y - (y + h / 2) },
              { x: left_bottom.x - (x + w / 2), y: left_bottom.y - (y + h / 2) }
            ),
            1
          )
          modifyComponent(uuid, {
            rotation: newRotation,
          } as Partial<IComponent>)
          break
        }
        case 'rotate-right-bottom': {
          const right_bottom = { x: x + w, y: y + h }
          const newRotation = roundToPrecision(
            rotation + angleBetween(
              { x: _x - (x + w / 2), y: _y - (y + h / 2) },
              { x: right_bottom.x - (x + w / 2), y: right_bottom.y - (y + h / 2) }
            ),
            1
          )
          modifyComponent(uuid, {
            rotation: newRotation,
          } as Partial<IComponent>)
          break
        }
      }
      this.triggerRender()
    }

    if (!this.mousedown) {
      // 更新hover状态
      const left_top = { x, y }
      const left_bottom = { x, y: y + h }
      const right_top = { x: x + w, y }
      const right_bottom = { x: x + w, y: y + h }
      const d = 10

      if (distance(_x, _y, left_top.x, left_top.y) <= d) {
        this.selectControl = 'scale-left-top'
      } else if (distance(_x, _y, right_top.x, right_top.y) <= d) {
        this.selectControl = 'scale-right-top'
      } else if (distance(_x, _y, left_bottom.x, left_bottom.y) <= d) {
        this.selectControl = 'scale-left-bottom'
      } else if (distance(_x, _y, right_bottom.x, right_bottom.y) <= d) {
        this.selectControl = 'scale-right-bottom'
      } else if (leftTop(_x, _y, left_top.x, left_top.y, d)) {
        this.selectControl = 'rotate-left-top'
      } else if (rightTop(_x, _y, right_top.x, right_top.y, d)) {
        this.selectControl = 'rotate-right-top'
      } else if (leftBottom(_x, _y, left_bottom.x, left_bottom.y, d)) {
        this.selectControl = 'rotate-left-bottom'
      } else if (rightBottom(_x, _y, right_bottom.x, right_bottom.y, d)) {
        this.selectControl = 'rotate-right-bottom'
      } else if (inComponentBound({ x: _x, y: _y }, selectedComponent)) {
        this.selectControl = 'inner-area'
      } else {
        this.selectControl = 'null'
      }
      // 只有在 mousedown 时才更新 lastX 和 lastY，避免在鼠标移动时覆盖拖拽基准点
      // 注意：这里不更新 lastX 和 lastY，因为它们应该在 onMouseDown 时设置
    } else {
      // 在拖拽过程中更新坐标记录
      this.lastX = _x
      this.lastY = _y
      this.lastMX = mx
      this.lastMY = my
      // 标记为拖拽（非点击），防止 onMouseUp 时错误触发 handleClickSelection
      this.mousemove = true
    }
  }

  private resetOverlapPickState(): void {
    this.overlapPickCoord = null
    this.overlapPickFingerprint = ''
  }

  /**
   * 网格布局预览的反变换：把画布（网格变换后）坐标反解回组件真实坐标。
   * 画布在所有工具下都按 currentGrid 渲染，因此字符模式的命中测试必须先做这步，
   * 保证「点哪选哪」。九宫格逐格双线性映射交换 initial/current 即为严格逆变换；
   * 网格编辑目标为 initialGrid 时无预览变换（computeCoords 原样返回），同理跳过。
   */
  private inverseLayoutTransformPoint(
    point: { x: number; y: number },
    isGlyph: boolean,
  ): { x: number; y: number } {
    if (isGlyph) return point
    const gs = useCharacterStore().editingCharacter?.info?.gridSettings
    if (!gs?.initialGrid || !gs?.currentGrid) return point
    if (useCharacterGridEditStore().gridEditTarget === 'initialGrid') return point
    return computeGridCoords(point, gs.currentGrid, gs.initialGrid)
  }

  private syncDraggerContextAfterSelection(): void {
    const dragger = DraggerManager.get(this.canvas)
    dragger?.syncContextWithStoreSelection?.()
  }

  /**
   * 处理点击选择逻辑
   */
  private handleClickSelection(e: MouseEvent): void {
    const characterStore = useCharacterStore()
    const glyphStore = useGlyphStore()
    const isGlyph = this.config.mode === 'glyph'

    // 如果点击的不是canvas，忽略这个事件
    const target = e.target as HTMLElement
    if (target !== this.canvas && !this.canvas.contains(target)) {
      return
    }

    let offsetX = e.offsetX
    let offsetY = e.offsetY
    if (target !== this.canvas) {
      const rect = this.canvas.getBoundingClientRect()
      offsetX = e.clientX - rect.left
      offsetY = e.clientY - rect.top
    }

    const clickPoint = {
      x: this.getCoord(offsetX),
      y: this.getCoord(offsetY),
    }

    // 网格布局预览在所有工具下生效（画布按 currentGrid 渲染）：
    // 命中测试需把点击点从网格变换空间反解回组件真实坐标，保证显示与选择一致
    const hitPoint = this.inverseLayoutTransformPoint(clickPoint, isGlyph)

    const orderedList = isGlyph
      ? (glyphStore as any).orderedListWithItemsForCurrentGlyph
      : (characterStore as any).orderedListWithItemsForCurrentCharacterFile

    const currentSelectedUUID = isGlyph
      ? (glyphStore as any).selectedComponentUUID
      : (characterStore as any).selectedComponentUUID

    const candidateComponents: Array<{ component: IComponent; distance: number }> = []
    /** 自上而下（先绘制的在上层 / orderedList 末尾更靠前） */
    const hitsZOrder: IComponent[] = []

    for (let i = orderedList.length - 1; i >= 0; i--) {
      const component = orderedList[i]
      if (!component || !component.type || component.type === 'group' || !component.visible || component.lock) continue

      let isInBounds = false
      if (component.type === 'glyph') {
        const isCurrentSelectedGlyph = component.uuid === currentSelectedUUID
        if (isCurrentSelectedGlyph) {
          isInBounds = this.glyphComponentContainsPoint(hitPoint, component, 20)
        } else {
          isInBounds =
            this.glyphComponentContainsPoint(hitPoint, component, 20) ||
            inComponentBound(hitPoint, component, 20)
        }
      } else {
        isInBounds = inComponentBound(hitPoint, component, 20)
      }

      if (isInBounds) {
        hitsZOrder.push(component)
        let centerX: number
        let centerY: number
        if (component.type === 'glyph') {
          const origin = { ox: (component as any).ox || 0, oy: (component as any).oy || 0 }
          const bbox = computeGlyphComponentBoundingBox(component, origin)
          if (bbox) {
            centerX = bbox.x + bbox.w / 2
            centerY = bbox.y + bbox.h / 2
          } else {
            centerX = origin.ox
            centerY = origin.oy
          }
        } else {
          centerX = (component.x ?? 0) + (component.w ?? 0) / 2
          centerY = (component.y ?? 0) + (component.h ?? 0) / 2
        }
        const dist = Math.sqrt(
          Math.pow(hitPoint.x - centerX, 2) + Math.pow(hitPoint.y - centerY, 2)
        )
        candidateComponents.push({ component, distance: dist })
      }
    }

    const nHits = hitsZOrder.length

    // 仅唯一命中：保持原行为（字形不重复切选、钢笔编辑不退出）
    if (nHits === 1) {
      const only = hitsZOrder[0]
      if (only.uuid === currentSelectedUUID && only.type === 'glyph') {
        this.resetOverlapPickState()
        return
      }
      if (only.type === 'pen') {
        const penComponent = only.value as unknown as IPenComponent
        if (
          penComponent.editMode &&
          this.penSelectTool &&
          this.penSelectTool.isToolActive()
        ) {
          this.resetOverlapPickState()
          return
        }
      }
    }

    if (candidateComponents.length > 0) {
      const fp = hitsZOrder.map((c) => c.uuid).join('|')
      const sameSpot =
        this.overlapPickCoord !== null &&
        Math.hypot(
          hitPoint.x - this.overlapPickCoord.x,
          hitPoint.y - this.overlapPickCoord.y,
        ) < SelectTool.OVERLAP_PICK_COORD_EPS
      const sameFp = fp === this.overlapPickFingerprint

      let picked: IComponent

      if (candidateComponents.length > 1 && sameSpot && sameFp && currentSelectedUUID) {
        const idx = hitsZOrder.findIndex((c) => c.uuid === currentSelectedUUID)
        if (idx !== -1) {
          picked = hitsZOrder[(idx + 1) % hitsZOrder.length]
        } else {
          const sorted = [...candidateComponents].sort((a, b) => a.distance - b.distance)
          picked = sorted[0].component
        }
      } else {
        const sorted = [...candidateComponents].sort((a, b) => a.distance - b.distance)
        picked = sorted[0].component
      }

      this.overlapPickCoord = { x: hitPoint.x, y: hitPoint.y }
      this.overlapPickFingerprint = fp

      if (isGlyph) {
        ;(glyphStore as any).setSelection(picked.uuid)
      } else {
        ;(characterStore as any).setSelection(picked.uuid)
      }
      this.syncDraggerContextAfterSelection()
      this.triggerRender()
      return
    }

    this.resetOverlapPickState()
    if (isGlyph) {
      ;(glyphStore as any).clearSelection()
    } else {
      ;(characterStore as any).clearSelection()
    }
    this.syncDraggerContextAfterSelection()
    this.triggerRender()
  }

  /**
   * 鼠标抬起事件
   */
  private onMouseUp(e: MouseEvent): void {
    const characterStore = useCharacterStore()
    const glyphStore = useGlyphStore()
    const isGlyph = this.config.mode === 'glyph'
    
    const selectedComponent = isGlyph ? (glyphStore as any).selectedComponent : (characterStore as any).selectedComponent

    // 检查是否是钢笔组件且处于编辑模式，且 penSelectTool 正在拖拽
    // 如果是，penSelectTool 会处理事件，SelectTool 直接返回，不处理
    if (selectedComponent && selectedComponent.type === 'pen') {
      const penComponent = selectedComponent.value as unknown as IPenComponent
      if (penComponent.editMode && this.penSelectTool && this.penSelectTool.isToolActive()) {
        // 如果 penSelectTool 正在拖拽，让它处理事件，SelectTool 不处理
        if (this.penSelectTool.isDragging()) {
          return
        }
        // 如果 penSelectTool 没有在拖拽，但点击的是当前选中的钢笔组件，也不处理选择切换
        // 这个逻辑已经在 onMouseDown 和 handleClickSelection 中处理了，这里不需要再次检查
      }
    }

    // 如果点击的不是canvas，忽略这个事件
    const target = e.target as HTMLElement
    if (target !== this.canvas && !this.canvas.contains(target)) {
      if (this.mousedown) {
        this.mousedown = false
        this.mousemove = false
        this.selectControl = 'null'
      }
      return
    }

    // 如果用户没有移动鼠标，说明是点击操作，需要处理点击选择（含重叠组件轮换）
    // 字形组件：mousedown 已提前 return，mousemove 永远不会置 this.mousemove；须读 glyphDragger 是否曾拖拽位移，否则 mouseup 会误触发 handleClickSelection 导致轮换到下一组件并误变换
    const dragger = DraggerManager.get(this.canvas)
    const suppressOverlapPickForGlyphDrag =
      selectedComponent?.type === 'glyph' &&
      dragger?.shouldSuppressOverlapPickAfterGlyphDrag() === true

    //骨架拖拽/骨架绑定/骨架自由编辑中不触发点击选择，避免 mouseup 时误切到其他组件
    const skeletonActive = onSkeletonDragging.value || skeletonFreeEdit.value || onSkeletonBind.value
    if (!this.mousemove && !suppressOverlapPickForGlyphDrag && !skeletonActive) {
      this.handleClickSelection(e)
    }

    if (selectedComponent && selectedComponent.visible && selectedComponent.type !== 'picture') {
      this.modifyComponentValue(selectedComponent, isGlyph)
    }

    // 释放所有临时实例（在 mouseup 时释放，避免内存泄漏）
    // 这样可以确保在 mousedown 和 mouseup 之间实例保持存在，但在 mouseup 后释放
    // 但是，如果 glyphDragger 正在拖拽，不要释放临时实例，让 glyphDragger 自己处理
    const isDraggerDragging = dragger && dragger.isDragging()
    
    if (!isDraggerDragging) {
      const orderedList = isGlyph 
        ? (glyphStore as any).orderedListWithItemsForCurrentGlyph 
        : (characterStore as any).orderedListWithItemsForCurrentCharacterFile
      
      for (const comp of orderedList) {
        if (comp && comp.type === 'glyph' && instanceManager.isTemporary(comp.uuid)) {
          instanceManager.releaseTemporaryInstance(comp.uuid)
        }
      }
    } else {
      if (import.meta.env.DEV) {
        console.log('[SelectTool.onMouseUp] Skipping instance release: glyphDragger is dragging')
      }
    }

    this.mousedown = false
    this.mousemove = false
    this.selectControl = 'null'
    this.initialBBox = null
    this.lastMX = -1
    this.lastMY = -1
  }

  /**
   * 键盘按下事件
   */
  private onKeyDown(e: KeyboardEvent): void {
    if (e.code === 'Space' || e.code === 'Enter') {
      const characterStore = useCharacterStore()
      const glyphStore = useGlyphStore()
      const isGlyph = this.config.mode === 'glyph'
      
      const selectedComponent = isGlyph ? (glyphStore as any).selectedComponent : (characterStore as any).selectedComponent
      if (!selectedComponent || !selectedComponent.visible) return

      if (selectedComponent.type !== 'picture') {
        this.modifyComponentValue(selectedComponent, isGlyph)
      }

      if (isGlyph) {
        (glyphStore as any).clearSelection()
      } else {
        (characterStore as any).clearSelection()
      }
    }
  }

  /**
   * 修改组件值（更新contour和preview）
   */
  private modifyComponentValue(component: IComponent, isGlyph: boolean): void {
    // TODO: 实现组件值的更新逻辑
    // 参考原工程 select.ts 的 modifyComponentValue 函数
    // 需要根据组件类型生成contour和preview
  }

  /**
   * 渲染选择编辑器
   */
  private renderSelectEditor(canvas: HTMLCanvasElement): void {
    const characterStore = useCharacterStore()
    const glyphStore = useGlyphStore()
    const isGlyph = this.config.mode === 'glyph'
    
    const selectedComponent = isGlyph ? (glyphStore as any).selectedComponent : (characterStore as any).selectedComponent
    if (!selectedComponent || !selectedComponent.visible) {
      // 没有选中组件时，停用 penSelectTool
      if (this.penSelectTool && this.penSelectTool.isToolActive()) {
        this.penSelectTool.deactivate()
      }
      return
    }

    // 骨架自由编辑模式：PenSelectTool 渲染内嵌钢笔轮廓
    if (PenSelectTool.skeletonFreeEditContext && this.penSelectTool && this.penSelectTool.isToolActive()) {
      this.penSelectTool.render(canvas)
      return
    }

    // 检查是否是钢笔组件且处于编辑模式
    if (selectedComponent.type === 'pen') {
      const penComponent = selectedComponent.value as unknown as IPenComponent
      if (penComponent.editMode && this.penSelectTool) {
        // 确保 penSelectTool 已激活
        if (!this.penSelectTool.isToolActive()) {
          this.penSelectTool.activate()
        }
        // 使用钢笔编辑工具渲染
        this.penSelectTool.render(canvas)
        return
      } else {
        // 钢笔组件但不在编辑模式，停用 penSelectTool（除非正在拖拽）
        if (this.penSelectTool && this.penSelectTool.isToolActive()) {
          if (!this.penSelectTool.isDragging()) {
            this.penSelectTool.deactivate()
          }
        }
      }
    } else {
      // 不是钢笔组件，停用 penSelectTool（除非正在拖拽或骨架自由编辑中）
      if (this.penSelectTool && this.penSelectTool.isToolActive()) {
        if (!this.penSelectTool.isDragging() && !PenSelectTool.skeletonFreeEditContext) {
          this.penSelectTool.deactivate()
        }
      }
    }

    // 渲染普通选择框（样式与各组件工具的预览选择框保持一致）
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let x: number, y: number, w: number, h: number
    const { rotation } = selectedComponent

    // 字形组件包围框仅由轮廓点决定，不使用 x,y,w,h
    if (selectedComponent.type === 'glyph') {
      const origin = {
        ox: (selectedComponent as any).ox || 0,
        oy: (selectedComponent as any).oy || 0,
      }
      const bbox = computeGlyphComponentBoundingBox(selectedComponent, origin)
      if (bbox) {
        x = bbox.x
        y = bbox.y
        w = bbox.w
        h = bbox.h
      } else {
        x = (selectedComponent as any).x ?? 0
        y = (selectedComponent as any).y ?? 0
        w = (selectedComponent as any).w ?? 100
        h = (selectedComponent as any).h ?? 100
      }
    } else {
      x = selectedComponent.x ?? 0
      y = selectedComponent.y ?? 0
      w = selectedComponent.w ?? 100
      h = selectedComponent.h ?? 100
    }

    const _x = mapCanvasX(x)
    const _y = mapCanvasY(y)
    const _w = mapCanvasWidth(w)
    const _h = mapCanvasHeight(h)

    // 使用全局线宽
    const strokeWidth = getStrokeWidth()
    ctx.lineWidth = strokeWidth

    ctx.save()

    // 应用旋转（保持与组件本身渲染一致）
    if (rotation !== 0) {
      ctx.translate(_x + _w / 2, _y + _h / 2)
      ctx.rotate(rotation * Math.PI / 180)
      ctx.translate(-(_x + _w / 2), -(_y + _h / 2))
    }

    // 高亮边框和四个角的控制点（与 RectangleTool 样式一致）
    // 顶点控件内部宽高为 strokeWidth 的两倍
    const d = strokeWidth * 2
    ctx.strokeStyle = '#79bbff'
    ctx.strokeRect(_x, _y, _w, _h)
    ctx.strokeRect(_x - d, _y - d, d * 2, d * 2)
    ctx.strokeRect(_x + _w - d, _y - d, d * 2, d * 2)
    ctx.strokeRect(_x - d, _y + _h - d, d * 2, d * 2)
    ctx.strokeRect(_x + _w - d, _y + _h - d, d * 2, d * 2)

    ctx.restore()
  }
}
