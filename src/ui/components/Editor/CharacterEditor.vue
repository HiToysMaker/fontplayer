<template>
  <div class="character-editor">
    <!-- 工具栏 -->
    <header class="toolbar-wrapper">
      <ToolBar />
    </header>
    
    <!-- 主内容区 -->
    <main class="editor-content-wrapper">
      <!-- 左侧面板 -->
      <aside class="left-panel-wrapper">
        <div class="left-panel-content">
          <CharacterComponentList />
        </div>
      </aside>
      
      <!-- 中间 Canvas 区域 -->
      <main class="main-wrapper">
        <!-- FilesBar（编辑模式） -->
        <header class="files-bar-wrapper">
          <EditFilesBar />
        </header>
        <div class="canvas-panel-wrapper">
          <div class="edit-canvas-wrapper">
            <div
              v-show="toolStore.tool === 'metrics'"
              class="metrics-overlay"
            >
              <MetricsController />
            </div>
            <div
              v-show="toolStore.tool === 'grid'"
              class="metrics-overlay"
            >
              <GridControllerFree
                v-if="gridControllerProps"
                v-bind="gridControllerProps"
                @change="onGridControllerChange"
              />
            </div>
            <canvas
              ref="canvasRef"
              tabindex="0"
              class="editor-canvas"
              :class="{
                'edit-canvas-panel': true,
                'pen-on-edit': currentTool === 'pen',
                'rectangle-on-edit': currentTool === 'rectangle',
                'ellipse-on-edit': currentTool === 'ellipse',
                'polygon-on-edit': currentTool === 'polygon',
                'rotate-left-top': selectControl === 'rotate-left-top',
                'rotate-right-top': selectControl === 'rotate-right-top',
                'rotate-left-bottom': selectControl === 'rotate-left-bottom',
                'rotate-right-bottom': selectControl === 'rotate-right-bottom',
                'scale-left-top': selectControl === 'scale-left-top',
                'scale-right-top': selectControl === 'scale-right-top',
                'scale-left-bottom': selectControl === 'scale-left-bottom',
                'scale-right-bottom': selectControl === 'scale-right-bottom',
              }"
              :style="{
                'transform': editingCharacter ? `translate3d(${editingCharacter.view.translateX}px, ${editingCharacter.view.translateY}px, 0px)` : 'none',
              }"
              :width="canvasWidth"
              :height="canvasHeight"
            />
          </div>
        </div>
        <!-- 底部栏（在 main-wrapper 内部，卡在左边栏和右边栏中间） -->
        <footer class="bottom-bar-wrapper">
          <BottomBar />
        </footer>
      </main>
      
      <!-- 右侧面板 -->
      <aside class="right-panel-wrapper">
        <RightPanel />
      </aside>
    </main>

    <!-- 高级编辑「动效与视频」对话框：挂载在编辑界面根部，
         避免右侧面板 z-index 层叠上下文影响 naive-ui 弹层（select 下拉等） -->
    <AnimationEditorDialog v-model:visible="animationStore.editorVisible" />
    <AnimationExportDialog v-model:visible="animationStore.exportVisible" :clip="animationStore.exportClip" />
    <MicroInteractionDialog v-model:visible="animationStore.microEditorVisible" />
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch, nextTick } from 'vue'
import { NCard, NEmpty } from 'naive-ui'
import { useCharacterStore } from '@/stores/character'
import { useProjectStore } from '@/stores/project'
import i18n from '@/i18n'
import { instanceManager } from '@/core/instance/InstanceManager'
import { DraggerManager, getOrCreateDragger } from '@/features/tools/glyphDragger'
import type { BaseGlyphDragger } from '@/features/tools/glyphDragger'
import { executeGlyphScript } from '@/core/script/ScriptExecutor'
import ToolBar from '@/ui/components/ToolBar/ToolBar.vue'
import CharacterComponentList from '@/ui/components/ComponentList/CharacterComponentList.vue'
import RightPanel from '@/ui/components/RightPanel/RightPanel.vue'
import BottomBar from '@/ui/components/BottomBar/BottomBar.vue'
import EditFilesBar from '@/ui/components/FilesBar/EditFilesBar.vue'
import type { IComponent, ICharacterFileLite, ICharacterSkeleton } from '@/core/types'
import { createDebouncedHandler } from '@/utils/debounce-click'
import { render } from '@/core/canvas/EditorCanvasRenderer'
import { mapCanvasWidth, mapCanvasHeight, mapCanvasX, mapCanvasY } from '@/utils/canvas'
import { computeCoords } from '@/core/utils/grid'
import { polygonToPenPreview, clearPolygonToPenPreview } from '@/features/tools/polygonToPen/polygonToPenPreview'
import type { IBackground, IGrid } from '@/core/canvas/types'
import { useEditorPreferenceStore } from '@/stores/editorPreference'
import { renderJoints, renderRefLines } from '@/core/script/Joint'
import { useEditorStore } from '@/stores/editor'
import { fontRenderStyle } from '@/core/script/globals'
import { JointManager } from '@/features/tools/glyphDragger/core/JointManager'
import { reexecuteAllGlyphScriptsInEditingCharacter } from '@/features/editor/globalParam/reexecuteCharacterGlyphScripts'
import { executeCharacterScript } from '@/core/script/ScriptExecutor'
import { rebuildCharacterListPreviewAfterExitEdit } from '@/features/editor/listPreview/rebuildListPreviewAfterEditorExit'
import { skeletonFreeEdit, exitSkeletonFreeEdit } from '@/stores/skeletonDragger'
import { renderContourEditOverlay, initContourEditOverlay, forceCleanupOverlay } from '@/features/tools/skeletonBind/contourEditOverlay'
import { useEffectStore } from '@/features/effects/effectStore'
import { useBackgroundFontStore } from '@/features/backgroundFont/backgroundFontStore'
import { useFaceBoxStore } from '@/features/faceBox/faceBoxStore'
import { getStrokeWidth } from '@/utils/canvas-utils'
import { computeGlyphComponentBoundingBox } from '@/core/utils/glyphBounds'
import { PenSelectTool } from '@/features/tools/select/PenSelectTool'
import { discardGlobalConstantsDraftOnLeave } from '@/stores/editorConstantsSession'
import { setEditCanvasContext, clearEditCanvasContext } from '@/features/editor/editCanvas'
import { bottomBarToolManager } from '@/features/bottomBar/BottomBarToolManager'
import { useBottomBarToolStore } from '@/stores/bottomBarTool'
import { toolManager, SelectTool, PenTool, PolygonTool, EllipseTool, RectangleTool, OverlayModeTool } from '@/features/tools'
import { getCoord } from '@/features/tools/utils/coord'
import { useToolStore } from '@/stores/tool'
import { useDialogsStore } from '@/stores/dialogs'
import { useCharacterMetricsDraftStore } from '@/stores/characterMetricsDraft'
import MetricsController from '@/ui/components/Widgets/MetricsController.vue'
import GridControllerFree from '@/ui/components/Widgets/GridControllerFree.vue'
import { useCharacterGridEditStore } from '@/stores/characterGridEdit'
import type { IGridItem } from '@/core/types'
import type { ToolType } from '@/features/tools'
import { useAnimationStore } from '@/stores/animation'
import AnimationEditorDialog from '@/ui/dialogs/AnimationEditorDialog.vue'
import AnimationExportDialog from '@/ui/dialogs/AnimationExportDialog.vue'
import MicroInteractionDialog from '@/ui/dialogs/MicroInteractionDialog.vue'

const characterStore = useCharacterStore()
const dialogsStore = useDialogsStore()
const projectStore = useProjectStore()
const editorStore = useEditorStore()
const editorPreference = useEditorPreferenceStore()
const bottomBarToolStore = useBottomBarToolStore()
const toolStore = useToolStore()
const characterMetricsDraftStore = useCharacterMetricsDraftStore()
const characterGridEditStore = useCharacterGridEditStore()
const animationStore = useAnimationStore()
const canvasRef = ref<HTMLCanvasElement>()
let dragger: BaseGlyphDragger | null = null
let selectControlCheckInterval: number | null = null

const selectedComponent = computed(() => (characterStore as any).selectedComponent)
const editingCharacter = computed(() => (characterStore as any).editingCharacter)

// 当前工具和选择控制状态（用于鼠标样式）
const currentTool = ref<ToolType | ''>('')
const selectControl = ref<string>('null')

// 效果滤镜 Store
const effectStore = useEffectStore()
const backgroundFontStore = useBackgroundFontStore()
const faceBoxStore = useFaceBoxStore()

// 防止 watch 回调重入：渲染路径中可能写入被监听数据（如 previewRef），导致循环更新
const isRenderingFromWatch = ref(false)

// 串行化画布渲染：骨架拖拽时 dragger onRender 与 orderedList deep watch 可能同帧连续触发，避免交错重绘造成闪烁
let renderCanvasTail: Promise<void> = Promise.resolve()
// 在 runRenderCanvasSync 末尾统计耗时: 每次调用的同步绘制真实成本
function devRecordRenderSyncCost(start: number): void {
  if (!import.meta.env.DEV) return
  const cost = performance.now() - start
  devRenderSyncCount++
  devRenderSyncTotal += cost
  if (devRenderSyncCount % 60 === 1) {
    console.log(
      `[dragCost][renderSync] 第${devRenderSyncCount}次 单次 ${cost.toFixed(2)}ms | 60次均值 ${(devRenderSyncTotal / devRenderSyncCount).toFixed(2)}ms`,
    )
  }
  if (devRenderSyncCount >= 600) {
    devRenderSyncCount = 0
    devRenderSyncTotal = 0
  }
}

// Canvas 尺寸
const canvasWidth = computed(() => {
  if (!projectStore.selectedFile) return mapCanvasWidth(1000)
  return mapCanvasWidth(projectStore.selectedFile.width || 1000)
})

const canvasHeight = computed(() => {
  if (!projectStore.selectedFile) return mapCanvasHeight(1000)
  return mapCanvasHeight(projectStore.selectedFile.height || 1000)
})

// Canvas 显示尺寸（逻辑尺寸，用于CSS）
// 原工程中 width.value 和 height.value 默认是 500
// 这是显示尺寸，不是字符的实际宽度
// Canvas 实际尺寸是 mapCanvasWidth(selectedFile.width) = 2 * width
// 显示尺寸是 width.value = 500（默认）
// 所以如果字符宽度是 1000，canvas 实际尺寸是 2000，显示尺寸是 500（缩小了 1/4）
// 原工程中，显示尺寸固定为 500（width.value 默认值）
const displayWidth = computed(() => {
  return 500
})
const displayHeight = computed(() => {
  return 500
})

// 从偏好 store 读取背景和网格
const editorBackground = computed<IBackground>(() => editorPreference.background)
const editorGrid = computed<IGrid>(() => editorPreference.grid)

const layoutTransformGrid = computed(() => {
  // 网格布局预览在所有工具下生效（画布统一按 currentGrid 渲染），
  // 选择工具的命中测试通过逆变换（SelectTool.inverseLayoutTransformPoint）保持与显示一致
  const ch = characterStore.editingCharacter
  const gs = ch?.info?.gridSettings
  if (!gs?.initialGrid || !gs?.currentGrid) return undefined
  return {
    initialGrid: gs.initialGrid,
    currentGrid: gs.currentGrid,
    gridEditTarget: characterGridEditStore.gridEditTarget,
  }
})

const gridControllerProps = computed(() => {
  const ch = characterStore.editingCharacter
  if (!ch?.info?.gridSettings) return null
  const t = characterGridEditStore.gridEditTarget
  const g =
    t === 'initialGrid' ? ch.info.gridSettings.initialGrid : ch.info.gridSettings.currentGrid
  if (!g) return null
  return { ...g }
})

function onGridControllerChange(next: IGridItem) {
  characterStore.patchEditingCharacterGridSettings(next, characterGridEditStore.gridEditTarget)
  characterGridEditStore.markLayoutGridDirty()
  renderCanvas()
}

// 渲染画布（排队执行，禁止并发）
const renderCanvas = (): void => {
  renderCanvasTail = renderCanvasTail
    .then(() => {
      runRenderCanvasSync()
    })
    .catch(() => {})
}

// ============ 骨架渲染函数 ============
// 渲染从位图提取的字符骨架，黑色stroke叠加在画布上
// 与字形组件的关键点辅助线（renderJoints/renderRefLines）区分
// TODO: 日后可改为独立渲染层
function renderCharacterSkeleton(
  canvas: HTMLCanvasElement,
  skeleton: ICharacterSkeleton,
): void {
  const ctx = canvas.getContext('2d')
  if (!ctx || !skeleton.strokes?.length) return

  const raw = localStorage.getItem('skeletonPanel.selectedIndex')
  const highlightIdx = raw != null ? parseInt(raw) : -1

  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  const strokes = skeleton.strokes
  for (let si = 0; si < strokes.length; si++) {
    const stroke = strokes[si]
    const joints = stroke.joints
    const jointKeys = Object.keys(joints)
    const isHL = si === highlightIdx
    ctx.strokeStyle = isHL ? '#FF0000' : '#000000'
    ctx.lineWidth = isHL ? 3 : Math.max(1.5, getStrokeWidth() * 0.8)

    if (jointKeys.length < 2) continue

    ctx.beginPath()

    if (jointKeys.length === 2) {
      // 直线笔画：start → end
      const start = joints[jointKeys[0]]
      const end = joints[jointKeys[1]]
      ctx.moveTo(mapCanvasX(start.x), mapCanvasY(start.y))
      ctx.lineTo(mapCanvasX(end.x), mapCanvasY(end.y))
    } else if (jointKeys.length === 3 && jointKeys.includes('bend')) {
      // 曲线笔画（撇/捺/点/挑）：start → bend → end（二次贝塞尔）
      const start = joints.start || joints[jointKeys[0]]
      const bend = joints.bend || joints[jointKeys[1]]
      const end = joints.end || joints[jointKeys[2]]
      ctx.moveTo(mapCanvasX(start.x), mapCanvasY(start.y))
      ctx.quadraticCurveTo(
        mapCanvasX(bend.x), mapCanvasY(bend.y),
        mapCanvasX(end.x), mapCanvasY(end.y),
      )
    } else {
      // 多段笔画（横折/竖钩等）：按顺序连接所有关节
      const orderedJoints = jointKeys
        .map((k) => joints[k])
        .filter((j) => j && j.x !== undefined && j.y !== undefined)

      // 去重相邻相同坐标
      const uniqueJoints: typeof orderedJoints = []
      for (const j of orderedJoints) {
        const last = uniqueJoints[uniqueJoints.length - 1]
        if (!last || Math.abs(j.x - last.x) > 2 || Math.abs(j.y - last.y) > 2) {
          uniqueJoints.push(j)
        }
      }

      if (uniqueJoints.length >= 2) {
        ctx.moveTo(mapCanvasX(uniqueJoints[0].x), mapCanvasY(uniqueJoints[0].y))
        for (let i = 1; i < uniqueJoints.length; i++) {
          ctx.lineTo(mapCanvasX(uniqueJoints[i].x), mapCanvasY(uniqueJoints[i].y))
        }
      }
    }

    ctx.stroke()
  }

  ctx.restore()
}
// ============ 骨架渲染函数结束 ============

// ============ 拖拽期局部重绘 ============
// 组件数较多的字符(20+)拖拽卡顿的根因是每帧整幅重绘主画布 —— WKWebView 对 2000×2000
// (16MB)画布的任何绘制都触发整层栅格化, 每帧整层重画 = 高 CPU + 内存抖动。
// 方案(叠加层): 拖拽首帧把主画布渲染为"不含被拖组件"的静止场景, 之后主画布不再绘制;
// 被拖组件画在独立小叠加层(组件包围盒 + 40% 余量)上, 每帧只重绘叠加层;
// 整体平移用 CSS transform 移动叠加层; 拖拽结束移除叠加层并一次性全量渲染。
let dragOverlay: HTMLCanvasElement | null = null
let dragOverlayComp: string | null = null
let dragOverlayBoxUPM: { x: number; y: number; w: number; h: number } | null = null
let dragOverlayBaseOx = 0
let dragOverlayBaseOy = 0
let dragOverlayRatio = 1

/** 被拖拽组件的世界坐标包围盒(含 ox/oy) */
function dragComponentBBox(
  draggingUUID: string,
  components: any[],
): { x: number; y: number; w: number; h: number } | null {
  const comp = components.find((c: any) => c.uuid === draggingUUID)
  if (!comp) return null
  return computeGlyphComponentBoundingBox(comp, {
    ox: (comp as any).ox ?? 0,
    oy: (comp as any).oy ?? 0,
  })
}

/** 拖拽会话首帧: 主画布静止渲染 + 创建叠加层 */
function ensureDragOverlay(canvas: HTMLCanvasElement, draggingUUID: string, components: any[]): boolean {
  if (dragOverlay && dragOverlayComp === draggingUUID) return true
  removeDragOverlay()
  // 主画布一次性渲染为静止场景(不含被拖组件)
  render(canvas, true, false, {
    mode: 'character',
    character: editingCharacter.value,
    components: components,
    background: editorBackground.value,
    grid: editorGrid.value,
    layoutTransformGrid: layoutTransformGrid.value,
    skipComponentUUIDs: [draggingUUID],
  })
  const bbox = dragComponentBBox(draggingUUID, components)
  if (!bbox) return false
  const pad = Math.max(80, Math.max(bbox.w, bbox.h) * 0.4)
  const box = { x: bbox.x - pad, y: bbox.y - pad, w: bbox.w + 2 * pad, h: bbox.h + 2 * pad }
  const ratio = canvas.clientWidth / canvas.width
  // 画布元素的平移 transform 会移动其视觉位置, 叠加层定位需补偿
  const view = editingCharacter.value?.view || { translateX: 0, translateY: 0 }
  const panX = view.translateX || 0
  const panY = view.translateY || 0
  const ov = document.createElement('canvas')
  ov.width = Math.ceil(box.w * 2)
  ov.height = Math.ceil(box.h * 2)
  Object.assign(ov.style, {
    position: 'absolute',
    pointerEvents: 'none',
    zIndex: '5',
    left: `${canvas.offsetLeft + panX + box.x * 2 * ratio}px`,
    top: `${canvas.offsetTop + panY + box.y * 2 * ratio}px`,
    width: `${box.w * 2 * ratio}px`,
    height: `${box.h * 2 * ratio}px`,
  })
  canvas.parentElement?.appendChild(ov)
  const comp = components.find((c: any) => c.uuid === draggingUUID)
  dragOverlay = ov
  dragOverlayComp = draggingUUID
  dragOverlayBoxUPM = box
  dragOverlayBaseOx = (comp as any)?.ox ?? 0
  dragOverlayBaseOy = (comp as any)?.oy ?? 0
  dragOverlayRatio = ratio
  return true
}

function removeDragOverlay(): void {
  if (dragOverlay) {
    dragOverlay.remove()
    dragOverlay = null
  }
  dragOverlayComp = null
  dragOverlayBoxUPM = null
}

// ── 多边形→钢笔路径 拟合预览 overlay ──────────────────────────────
// 预览点为绝对坐标（组件变换已烘焙，与识别图片钢笔组件同约定），
// 只叠加网格布局变换绘制，保证预览与确认转换后的实际渲染完全一致
let fitPreviewOverlay: HTMLCanvasElement | null = null

function removeFitPreviewOverlay(): void {
  if (fitPreviewOverlay) {
    fitPreviewOverlay.remove()
    fitPreviewOverlay = null
  }
}

function renderFitPreviewOverlay(): void {
  removeFitPreviewOverlay()
  const canvas = canvasRef.value
  if (!canvas || !polygonToPenPreview.active || polygonToPenPreview.points.length < 2) return

  const components = (characterStore as any).orderedListWithItemsForCurrentCharacterFile as IComponent[]
  const component = components.find((c) => c.uuid === polygonToPenPreview.componentUUID)
  if (!component || component.type !== 'polygon') {
    clearPolygonToPenPreview()
    return
  }

  // 预览点为绝对坐标（组件变换已烘焙，与识别图片钢笔组件同约定）：
  // 只需叠加网格布局变换，转换后的钢笔渲染为恒等映射，预览即实际效果
  let points = polygonToPenPreview.points.map((p) => ({ x: p.x, y: p.y }))
  if (layoutTransformGrid.value) {
    points = points.map((p) => computeCoords(layoutTransformGrid.value!, p))
  }

  const ratio = canvas.clientWidth / canvas.width
  const view = editingCharacter.value?.view || { translateX: 0, translateY: 0 }
  const ov = document.createElement('canvas')
  ov.width = canvas.width
  ov.height = canvas.height
  Object.assign(ov.style, {
    position: 'absolute',
    pointerEvents: 'none',
    zIndex: '4',
    left: `${canvas.offsetLeft + (view.translateX || 0)}px`,
    top: `${canvas.offsetTop + (view.translateY || 0)}px`,
    width: `${canvas.width * ratio}px`,
    height: `${canvas.height * ratio}px`,
  })
  canvas.parentElement?.appendChild(ov)
  fitPreviewOverlay = ov

  const ctx = ov.getContext('2d')
  if (!ctx) return

  const accent =
    getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#58a6ff'
  ctx.strokeStyle = accent
  ctx.lineWidth = 2

  ctx.beginPath()
  ctx.moveTo(mapCanvasX(points[0].x), mapCanvasY(points[0].y))
  for (let i = 1; i < points.length - 2; i += 3) {
    if (i + 2 < points.length) {
      ctx.bezierCurveTo(
        mapCanvasX(points[i].x), mapCanvasY(points[i].y),
        mapCanvasX(points[i + 1].x), mapCanvasY(points[i + 1].y),
        mapCanvasX(points[i + 2].x), mapCanvasY(points[i + 2].y),
      )
    }
  }
  if (polygonToPenPreview.closePath) {
    ctx.closePath()
  }
  ctx.stroke()
}

// 拟合预览状态变化（进入编辑 / 精度实时调整 / 确认 / 取消）时重绘 overlay
watch(
  () => [
    polygonToPenPreview.active,
    polygonToPenPreview.componentUUID,
    polygonToPenPreview.points,
    polygonToPenPreview.closePath,
  ],
  () => renderFitPreviewOverlay(),
)

// DEV: runRenderCanvasSync 真实绘制开销统计
let devRenderSyncCount = 0
let devRenderSyncTotal = 0

function runRenderCanvasSync() {
  if (!canvasRef.value || !editingCharacter.value) {
    if (import.meta.env.DEV) {
      console.warn('[CharacterEditor] Cannot render: canvas or editingCharacter is null')
    }
    return
  }
  const devT0 = import.meta.env.DEV ? performance.now() : 0

  const components = (characterStore as any).orderedListWithItemsForCurrentCharacterFile
  const canvas = canvasRef.value
  const draggingUUID = dragger && dragger.isDragging() ? dragger.getDraggedComponentUUID() : null

  const useOverlay =
    !!draggingUUID &&
    components.length > 1 &&
    !layoutTransformGrid.value &&
    !editingCharacter.value?.info?.useSkeletonGrid

  if (useOverlay && draggingUUID) {
    if (!ensureDragOverlay(canvas, draggingUUID, components)) {
      // 包围盒不可用: 退回全量渲染
      render(canvas, true, false, {
        mode: 'character',
        character: editingCharacter.value,
        components: components,
        background: editorBackground.value,
        grid: editorGrid.value,
        layoutTransformGrid: layoutTransformGrid.value,
      })
    } else {
      // 每帧: 只重绘叠加层(主画布不动)
      const ov = dragOverlay!
      const ctx = ov.getContext('2d')
      if (ctx) {
        ctx.clearRect(0, 0, ov.width, ov.height)
      }
      render(ov, false, false, {
        mode: 'character',
        character: editingCharacter.value,
        components: components,
        background: { color: '' } as any,
        grid: editorGrid.value,
        layoutTransformGrid: undefined,
        onlyComponentUUIDs: [draggingUUID],
        offset: { x: -dragOverlayBoxUPM!.x, y: -dragOverlayBoxUPM!.y },
      })
      // 整体平移拖拽: CSS transform 移动叠加层(不触发主画布重绘)
      const comp = components.find((c: any) => c.uuid === draggingUUID)
      const dx = (((comp as any)?.ox ?? 0) - dragOverlayBaseOx) * 2 * dragOverlayRatio
      const dy = (((comp as any)?.oy ?? 0) - dragOverlayBaseOy) * 2 * dragOverlayRatio
      ov.style.transform = dx !== 0 || dy !== 0 ? `translate(${dx}px, ${dy}px)` : ''
    }
  } else {
    // 非拖拽或组件较少: 常规整幅渲染, 并移除叠加层
    removeDragOverlay()
    render(canvas, true, false, {
      mode: 'character',
      character: editingCharacter.value,
      components: components,
      background: editorBackground.value,
      grid: editorGrid.value,
      layoutTransformGrid: layoutTransformGrid.value,
    })
  }

  // 渲染关键点和辅助线（在主要渲染之后）
  // ============ 骨架渲染 (Character Skeleton Overlay) ============
  // 渲染从位图提取的字符骨架，黑色stroke叠加
  // 与字形组件的关键点辅助线区分开，日后可改为独立渲染层
  const showSkeleton = localStorage.getItem('skeletonPanel.showOverlay') === 'true'
  if (showSkeleton && editingCharacter.value?.skeleton?.strokes?.length) {
    renderCharacterSkeleton(canvasRef.value, editingCharacter.value.skeleton)
  }
  // ============ 骨架渲染结束 ============

  // 轮廓编辑覆盖层（骨架自由编辑模式下的钢笔轮廓编辑）
  if (skeletonFreeEdit.value) {
    renderContourEditOverlay(canvasRef.value)
  }

  // 渲染关键点和辅助线（在主要渲染之后）
  // 如果当前选中的组件被设置为不可见（visible === false），则不渲染其关键点和辅助线
  if (editorStore.checkJoints || editorStore.checkRefLines) {
    const selectedComponent = (characterStore as any).selectedComponent
    if (
      selectedComponent &&
      selectedComponent.type === 'glyph' &&
      selectedComponent.visible !== false
    ) {
      if (editorStore.checkJoints) {
        renderJoints(selectedComponent, canvasRef.value)
        
        // 渲染高亮的悬停关键点（如果不是第一个关键点，且不在拖拽中）
        if (dragger && !dragger.isDragging()) {
          const hoverJoint = dragger.getHoverJoint()
          if (hoverJoint) {
            // 获取所有关键点来判断是否是第一个
            const joints = dragger.getJointsForHighlight()
            const isFirst = JointManager.isFirstJoint(hoverJoint, joints)
            
            // 只高亮非第一个关键点
            if (!isFirst) {
              const ctx = canvasRef.value.getContext('2d')
              if (ctx) {
                // 获取关键点坐标
                let x: number, y: number
                if (typeof hoverJoint.x === 'function') {
                  x = hoverJoint.x()
                } else {
                  x = hoverJoint.x as number
                }
                if (typeof hoverJoint.y === 'function') {
                  y = hoverJoint.y()
                } else {
                  y = hoverJoint.y as number
                }
                
                // 转换为 canvas 坐标
                const _x = mapCanvasX(x)
                const _y = mapCanvasY(y)
                const _d = getStrokeWidth() * 2

                // 绘制红色方块（约为关节默认 hit 的 2 倍，随 getStrokeWidth 缩放）
                ctx.save()
                ctx.fillStyle = 'red'
                ctx.fillRect(_x - _d, _y - _d, 2 * _d, 2 * _d)
                ctx.restore()
              }
            }
          }
        }
      }
      if (editorStore.checkRefLines) {
        renderRefLines(selectedComponent, canvasRef.value)
      }
    }
  }
  
  // 渲染当前工具的额外内容（如选择框、工具预览等）
  if (canvasRef.value) {
    const toolRenderFn = toolManager.getCurrentToolRenderFunction()
    if (toolRenderFn) {
      toolRenderFn(canvasRef.value)
    }
  }

  devRecordRenderSyncCost(devT0)
}

// 初始化拖拽器
const initDragger = () => {
  if (!canvasRef.value || !(characterStore as any).editingCharacter) {
    cleanupDragger()
    return
  }

  const character = (characterStore as any).editingCharacter
  const component = (characterStore as any).selectedComponent
  
  // 如果没有选中组件，不初始化拖拽器
  if (!component) {
    cleanupDragger()
    return
  }

  // 如果是字形组件，确保使用最新的 component.value（从 store 中获取）
  // 因为字形实例的参数可能已经被修改，需要确保使用最新的数据
  let glyphValue = component.type === 'glyph' ? (component.value as any) : undefined
  if (component.type === 'glyph' && glyphValue) {
    // 从 store 中重新获取组件，确保使用最新的 value
    const latestComponent = (characterStore as any).selectedComponent
    if (latestComponent && latestComponent.type === 'glyph' && latestComponent.value) {
      glyphValue = latestComponent.value
    }
    // 导入后首次选中时预先跑脚本，保证实例存在；已入临时实例池则勿每次挂 dragger 都重跑（会与 bbox/重绘形成闭环）
    const gKey = component.uuid
    if (!instanceManager.isTemporary(gKey)) {
      executeGlyphScript(glyphValue, gKey)
    }
  }

  try {
    dragger = getOrCreateDragger(canvasRef.value, 'character', {
      canvas: canvasRef.value,
      context: {
        mode: 'character',
        component,
        componentUUID: component.uuid, // 组件的 UUID，用作 instanceKey
        glyph: glyphValue,
        character: character as ICharacterFileLite, // 类型断言：编辑时字符数据应该已加载
        selectedComponentsTree: (characterStore as any).selectedComponentsTree,
      },
      onRender: () => {
        // 拖拽骨架关键点后触发重新渲染
        renderCanvas()
      },
      onUpdate: (comp) => {
        ;(characterStore as any).updateComponent(comp.uuid, comp)
      },
      characterStore: characterStore, // 传递store实例
    })

    dragger.activate()
  } catch (error) {
    console.error('Failed to initialize dragger:', error)
    cleanupDragger()
  }
}

// 清理拖拽器
const cleanupDragger = () => {
  if (dragger) {
    dragger.deactivate()
    dragger = null
  }
  // 彻底移除 manager 中缓存实例，避免上下文复用造成“已选中但无法拖拽”
  if (canvasRef.value) {
    DraggerManager.remove(canvasRef.value)
  }
}

/** 选择工具下按当前选中重挂 dragger；与 selectedComponent 监听逻辑一致。orderedList 先执行且占用 isRenderingFromWatch 时会跳过 selected，需在列表 watcher 收尾处补偿。 */
const reinitSelectDraggerIfNeeded = async () => {
  const toolType = toolManager.getCurrentToolType()
  if (toolType !== 'select') return
  if (!(characterStore as any).selectedComponent) return
  if (dragger && dragger.isDragging()) {
    if (import.meta.env.DEV) {
      console.log('[CharacterEditor] Skipping dragger cleanup/reinit: dragger is dragging')
    }
    const selectTool = toolManager.getTool('select')
    if (selectTool && typeof (selectTool as any).updatePenSelectToolState === 'function') {
      (selectTool as any).updatePenSelectToolState()
    }
    renderCanvas()
    return
  }
  cleanupDragger()
  await nextTick()
  await nextTick()
  initDragger()
  const selectTool = toolManager.getTool('select')
  if (selectTool && typeof (selectTool as any).updatePenSelectToolState === 'function') {
    (selectTool as any).updatePenSelectToolState()
  }
  renderCanvas()
}

// 初始化工具系统
const initTools = async () => {
  if (!canvasRef.value) return

  // 每次进入字符编辑界面时，重置所有工具的单例实例，确保绑定当前 canvas
  // 避免上一次编辑留下的实例仍然持有旧的 canvas 引用，导致事件监听失效
  try {
    SelectTool.reset()
    PenTool.reset()
    PolygonTool.reset()
    EllipseTool.reset()
    RectangleTool.reset()
  } catch (e) {
    if (import.meta.env.DEV) {
      console.warn('[CharacterEditor] initTools: tool reset failed (can be ignored in some environments)', e)
    }
  }
  // 同时清理 ToolManager 中已注册的旧工具
  toolManager.cleanupAll()
  
  const toolConfig = {
    canvas: canvasRef.value,
    mode: 'character' as const,
    getCoord: (coord: number) => {
      // 动态获取当前的 zoom 值
      const currentZoom = editingCharacter.value?.view?.zoom || 100
      return getCoord(coord, 'character', currentZoom)
    },
    onRender: () => {
      renderCanvas()
    },
  }

  // Expose character editor canvas + coord mapping for params panel (same as GlyphEditor)
  setEditCanvasContext({
    canvas: canvasRef.value,
    getCoord: toolConfig.getCoord,
    onRender: toolConfig.onRender,
  })
  
  // 创建并注册所有工具
  const selectTool = SelectTool.getInstance(canvasRef.value, toolConfig)
  await selectTool.init()
  toolManager.registerTool('select', selectTool)
  
  const penTool = PenTool.getInstance(canvasRef.value, toolConfig)
  await penTool.init()
  toolManager.registerTool('pen', penTool)
  
  const polygonTool = PolygonTool.getInstance(canvasRef.value, toolConfig)
  await polygonTool.init()
  toolManager.registerTool('polygon', polygonTool)
  
  const ellipseTool = EllipseTool.getInstance(canvasRef.value, toolConfig)
  await ellipseTool.init()
  toolManager.registerTool('ellipse', ellipseTool)
  
  const rectangleTool = RectangleTool.getInstance(canvasRef.value, toolConfig)
  await rectangleTool.init()
  toolManager.registerTool('rectangle', rectangleTool)

  const metricsOverlay = new OverlayModeTool(canvasRef.value, toolConfig, 'metrics')
  await metricsOverlay.init()
  toolManager.registerTool('metrics', metricsOverlay)

  const gridOverlay = new OverlayModeTool(canvasRef.value, toolConfig, 'grid')
  await gridOverlay.init()
  toolManager.registerTool('grid', gridOverlay)
  
  // 每次进入编辑界面默认切换至选择工具 (不复用上一界面的工具, 如参数工具)
  await toolManager.switchTool('select')
}

// 清理工具系统
const cleanupTools = () => {
  toolManager.cleanupAll()
}

onMounted(async () => {
  // DEV 底层探针: 画布捕获阶段监听, 确认 mousedown/mousemove 是否到达画布、
  // 以及拖拽时 buttons 状态 —— 用于定位"拖拽走了哪条路径"
  if (import.meta.env.DEV && canvasRef.value) {
    let probeMove = 0
    canvasRef.value.addEventListener(
      'mousedown',
      (e) => {
        // mousedown 探针降频: 只记录有按钮按下的
        if (e.buttons === 1) console.log(`[dragProbe][canvas] mousedown buttons=1`)
      },
      true,
    )
    canvasRef.value.addEventListener(
      'mousemove',
      (e) => {
        probeMove++
        if (probeMove % 100 === 1 && e.buttons === 1) {
          console.log(`[dragProbe][canvas] move #${probeMove} buttons=1`)
        }
      },
      true,
    )
  }
  // 如果还没有设置编辑字符，从 UUID 设置
  if ((characterStore as any).editingCharacterUUID) {
    if (!(characterStore as any).editingCharacter) {
      if (import.meta.env.DEV) {
        console.log('[CharacterEditor] onMounted: setting edit character from UUID', (characterStore as any).editingCharacterUUID)
      }
      await (characterStore as any).setEditCharacterFileByUUID((characterStore as any).editingCharacterUUID)
    } else {
      if (import.meta.env.DEV) {
        console.log('[CharacterEditor] onMounted: editingCharacter already set', {
          uuid: (characterStore as any).editingCharacterUUID,
          componentsCount: (characterStore as any).editingCharacter.components?.length || 0,
          orderedListCount: (characterStore as any).editingCharacter.orderedList?.length || 0
        })
      }
    }
  } else {
    if (import.meta.env.DEV) {
      console.warn('[CharacterEditor] onMounted: no editingCharacterUUID set')
    }
  }
  
  // 等待 nextTick 确保 editingCharacter 已设置
  await nextTick()
  if (import.meta.env.DEV) {
    console.log('[CharacterEditor] onMounted after nextTick:', {
      editingCharacter: !!(characterStore as any).editingCharacter,
      componentsCount: (characterStore as any).editingCharacter?.components?.length || 0,
      orderedListCount: (characterStore as any).editingCharacter?.orderedList?.length || 0
    })
  }
  
  // 初始化画布尺寸
  if (canvasRef.value && editingCharacter.value) {
    // 设置 canvas 的实际尺寸（用于渲染，高分辨率）
    canvasRef.value.width = canvasWidth.value
    canvasRef.value.height = canvasHeight.value
    
    // 设置 canvas 的显示尺寸（CSS style，逻辑尺寸 * zoom）
    const zoom = editingCharacter.value.view.zoom || 100
    const styleWidth = displayWidth.value * zoom / 100
    const styleHeight = displayHeight.value * zoom / 100
    canvasRef.value.style.width = `${styleWidth}px`
    canvasRef.value.style.height = `${styleHeight}px`
  }
  
  // 初始渲染
  renderCanvas()
  
  // 初始化工具系统（必须在 canvas 准备好之后）
  await initTools()
  // SelectTool.activate 才挂上 renderSelectEditor；此前 renderCanvas 不会绘制选择框（Pic 确认后重建编辑器时常见）
  renderCanvas()

  if (toolStore.tool === 'metrics') {
    characterMetricsDraftStore.hydrateFromEditingCharacter()
  }
  
  // 更新当前工具状态
  currentTool.value = (toolStore.tool as ToolType | '') || ''
  
  // 初始化 dragger（只有在选择工具激活时才需要）
  const toolType = toolManager.getCurrentToolType()
  if (toolType === 'select') {
    initDragger()
  }

  // 注册 canvas 到 BottomBarToolManager（如果 coordsViewer 已激活）
  if (canvasRef.value && bottomBarToolStore.currentTool === 'coordsViewer') {
    bottomBarToolManager.activateCoordsViewer(canvasRef.value, false)
  }

  // 监听骨架渲染事件（SkeletonPanel 触发）
  window.addEventListener('editor-skeleton-render', onSkeletonRender)
})

function onSkeletonRender() {
  if (import.meta.env.DEV) {
    console.log('[CharacterEditor] Skeleton render event received')
  }
  renderCanvas()
}

onUnmounted(() => {
  // 清理拟合预览 overlay
  removeFitPreviewOverlay()
  clearPolygonToPenPreview()
  // 清理拖拽叠加层 canvas（拖拽中途退出编辑时避免悬空引用）
  removeDragOverlay()
  // 清理骨架渲染事件监听
  window.removeEventListener('editor-skeleton-render', onSkeletonRender)
  // 清理骨架自由编辑状态，避免退出后再进入时残留状态
  if (skeletonFreeEdit.value) {
    exitSkeletonFreeEdit()
    PenSelectTool.skeletonFreeEditContext = null
  }
  if (closeContourOverlay) { closeContourOverlay(); closeContourOverlay = null }
  forceCleanupOverlay()
  clearEditCanvasContext()
  characterGridEditStore.resetToCurrent()
  // 离开字符编辑时勿保留 metrics/grid，避免 GlyphEditor 等场景 tool 无效
  if (toolStore.tool === 'metrics' || toolStore.tool === 'grid') {
    toolStore.setTool('select')
  }
  // 清理selectControl检查定时器
  if (selectControlCheckInterval) {
    clearInterval(selectControlCheckInterval)
    selectControlCheckInterval = null
  }
  cleanupDragger()
  cleanupTools()
  // 清理 BottomBarToolManager
  bottomBarToolManager.cleanup()
  // 退出编辑时，将编辑字符的数据同步回列表，并释放字符实例（统一在 unmount 中释放）
  const editingCharacterUUID = (characterStore as any).editingCharacterUUID
  if (editingCharacterUUID) {
    // 须先于任何 executeGlyphScript / CharacterRenderer：v-if 卸掉 CharacterEditor 时子组件 GlyphEditPanel
    // 的 watch 可能尚未执行 endSession，getGlobalConstantsMap() 仍指向草稿，导致写回列表与预览仍用草稿常量。
    discardGlobalConstantsDraftOnLeave()
    // 离开前用已提交的全局常量重算顶层字形脚本，避免「未提交草稿」或仅局部重算导致的内存几何
    // 被写回列表/IDB，列表预览与再次进入时的参数不一致。
    const ch = (characterStore as any).editingCharacter as ICharacterFileLite | null
    const exitingUUID = editingCharacterUUID
    // 同步释放字符实例与编辑标记（不能放进 scheduleIdle）：
    // 快速切换 A→B 时，idle 回调会被下方守卫跳过，导致 A 的 editing 标记与 Character 实例永久泄漏；
    // 且 InstanceManager.cleanupPool 会跳过所有 editing 实例，从而绕过 maxPoolSize=50 的 LRU 上限，池子只增不减。
    instanceManager.unmarkEditing(exitingUUID)
    instanceManager.releaseInstance(exitingUUID)
    // 返回字符列表时的脚本重算较重（梵高笔触丛等），改为放到空闲时间执行：
    // 让列表先用旧内容即时显示（不再被全屏 loading 阻塞 1-2s），后台再重算并更新单个字符预览。
    const scheduleIdle = (cb: () => void) => {
      if ('requestIdleCallback' in window) {
        ;(window as any).requestIdleCallback(cb, { timeout: 3000 })
      } else {
        setTimeout(cb, 80)
      }
    }
    scheduleIdle(() => {
      // 空闲回调前用户已重新进入编辑，则跳过数据写回（字符实例已在上方同步释放）
      if ((characterStore as any).editingCharacterUUID !== exitingUUID) return
      // 先执行字符脚本（生成字形组件），再执行字形脚本
      if (ch?.script) {
        executeCharacterScript(ch, ch.uuid)
      }
      reexecuteAllGlyphScriptsInEditingCharacter(ch)
      ;(characterStore as any).updateCharacterListFromEditFile()


      void rebuildCharacterListPreviewAfterExitEdit(exitingUUID).catch((e) => {
        if (import.meta.env.DEV) {
          console.error('[CharacterEditor] rebuildCharacterListPreviewAfterExitEdit', e)
        }
      })
      ;(characterStore as any).resetEditCharacterFile()
    })
  }
})

// 监听编辑字符变化
watch(() => (characterStore as any).editingCharacter, async () => {
  cleanupDragger()
  await nextTick()
  
  // 更新 canvas 显示尺寸
  if (canvasRef.value && editingCharacter.value) {
    const zoom = editingCharacter.value.view.zoom || 100
    const styleWidth = displayWidth.value * zoom / 100
    const styleHeight = displayHeight.value * zoom / 100
    canvasRef.value.style.width = `${styleWidth}px`
    canvasRef.value.style.height = `${styleHeight}px`
  }
  
  // 重新渲染画布
  renderCanvas()
  
  // 只有在选择工具激活时才初始化 dragger（与 selectedComponent watch 逻辑保持一致）
  const currentTool = toolManager.getCurrentToolType()
  if (currentTool === 'select') {
    initDragger()
  }

  // 如果 coordsViewer 已激活，重新注册 canvas
  if (canvasRef.value && bottomBarToolStore.currentTool === 'coordsViewer') {
    bottomBarToolManager.activateCoordsViewer(canvasRef.value, false)
  }
})

// 监听 zoom 变化，更新 canvas 显示尺寸
watch(() => editingCharacter.value?.view?.zoom, (newZoom) => {
  if (canvasRef.value && editingCharacter.value) {
    const zoom = newZoom || 100
    const styleWidth = displayWidth.value * zoom / 100
    const styleHeight = displayHeight.value * zoom / 100
    canvasRef.value.style.width = `${styleWidth}px`
    canvasRef.value.style.height = `${styleHeight}px`
  }
})

// 监听 bottomBarTool 变化，激活/停用 coordsViewer
watch(() => bottomBarToolStore.currentTool, (newTool) => {
  if (!canvasRef.value) return
  
  if (newTool === 'coordsViewer') {
    bottomBarToolManager.activateCoordsViewer(canvasRef.value, false)
  } else {
    // 如果当前管理器中的工具是 coordsViewer，但新工具不是，则停用
    const currentTool = bottomBarToolManager.getCurrentTool()
    if (currentTool === 'coordsViewer') {
      bottomBarToolManager.deactivateCoordsViewer()
    }
  }
})

// 监听组件列表变化，重新渲染（含 deep 以响应参数等深层变化；防重入避免渲染路径写入触发循环）
watch(() => (characterStore as any).orderedListWithItemsForCurrentCharacterFile, async () => {
  if (isRenderingFromWatch.value) return
  // 拖拽中：dragger 已按 16ms 节流渲染，这里跳过，避免每帧双重整幅重绘
  // （实测关节拖拽 120 步曾触发 92 次整幅重绘，Paint/Composite 与每帧分配
  //   放大 GC 压力，是 WKWebView 下拖拽卡顿的主要来源之一）
  if (dragger && dragger.isDragging()) return
  isRenderingFromWatch.value = true
  try {
    renderCanvas()
  } finally {
    await nextTick()
    isRenderingFromWatch.value = false
    await reinitSelectDraggerIfNeeded()
  }
}, { deep: true })

// 监听选中组件变化（含 deep 以响应属性变化；防重入避免循环）
watch(() => (characterStore as any).selectedComponent, async () => {
  if (isRenderingFromWatch.value) return
  // 拖拽中：reinitSelectDraggerIfNeeded 的拖拽分支会无条件 renderCanvas，
  // 与 dragger 自身的节流渲染叠加成每帧双重重绘；拖拽中直接跳过
  if (dragger && dragger.isDragging()) return
  isRenderingFromWatch.value = true
  try {
    await reinitSelectDraggerIfNeeded()
  } finally {
    await nextTick()
    isRenderingFromWatch.value = false
  }
}, { deep: true })

// 字形组件对话框由打开变为关闭时，模态层已移除，此时再初始化 dragger 一次，避免导入后首点被模态层吃掉无法移动
watch(() => dialogsStore.glyphComponentsDialogVisible, (visible, wasVisible) => {
  if (wasVisible && !visible && (characterStore as any).selectedComponent && toolManager.getCurrentToolType() === 'select') {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        initDragger()
      })
    })
  }
})

// 监听钢笔组件的 editMode 变化
watch(() => {
  const component = (characterStore as any).selectedComponent
  if (component && component.type === 'pen') {
    const penComponent = component.value as any
    return penComponent?.editMode
  }
  return false
}, async () => {
  const toolType = toolManager.getCurrentToolType()
  if (toolType === 'select') {
    // 更新 penSelectTool 状态
    const selectTool = toolManager.getTool('select')
    if (selectTool && typeof (selectTool as any).updatePenSelectToolState === 'function') {
      (selectTool as any).updatePenSelectToolState()
    }
    // 重新渲染画布
    renderCanvas()
  }
})

// 监听关键点和辅助线显示状态变化，重新渲染
watch([() => editorStore.checkJoints, () => editorStore.checkRefLines], async () => {
  renderCanvas()
})

// 监听背景字体提示设置变化，重新渲染
watch(() => backgroundFontStore.renderSignature, () => {
  renderCanvas()
})

// 监听背景字面框设置变化，重新渲染
watch(
  () => faceBoxStore.renderSignature,
  (sig) => {
    if (import.meta.env.DEV) {
      console.log('[faceBox] renderSignature changed:', sig)
    }
    renderCanvas()
  },
)

// 监听渲染样式变化，重新渲染
watch(() => fontRenderStyle.value, async () => {
  renderCanvas()
})

watch([() => editorPreference.background, () => editorPreference.grid], () => {
  renderCanvas()
})

watch(
  () => [
    characterGridEditStore.gridEditTarget,
    characterStore.editingCharacter?.info?.useSkeletonGrid,
  ] as const,
  () => {
    renderCanvas()
  },
)

watch(
  () => characterGridEditStore.mainCanvasRerenderNonce,
  () => {
    renderCanvas()
  },
)

// 轮廓编辑覆盖层：params 工具 + skeletonFreeEdit 时激活
let closeContourOverlay: null | (() => void) = null
watch([skeletonFreeEdit, () => toolStore.tool], async ([freeEdit, tool]) => {
  if (!canvasRef.value) return
  if (tool !== 'params' || !freeEdit) {
    if (closeContourOverlay) { closeContourOverlay(); closeContourOverlay = null }
    return
  }
  if (!closeContourOverlay) {
    closeContourOverlay = initContourEditOverlay(canvasRef.value, {
      canvas: canvasRef.value,
      mode: 'character' as const,
      getCoord: (coord: number) => {
        const currentZoom = editingCharacter.value?.view?.zoom || 100
        return getCoord(coord, 'character', currentZoom)
      },
      onRender: () => { renderCanvas() },
    })
    renderCanvas()
  }
})

// 监听工具切换
watch(() => toolStore.tool, async (newTool) => {
  if (import.meta.env.DEV) {
    console.log('[CharacterEditor] watch toolStore.tool triggered:', newTool)
  }
  if (!canvasRef.value) {
    if (import.meta.env.DEV) {
      console.log('[CharacterEditor] watch toolStore.tool: canvas not ready, returning')
    }
    return
  }

  // 骨架自由编辑模式下的工具切换警告
  if (skeletonFreeEdit.value && newTool && newTool !== 'params') {
    const { useDialog } = await import('naive-ui')
    const { useI18n } = await import('vue-i18n')
    const dialog = useDialog()
    const { t } = useI18n()

    const targetTool = newTool as string
    dialog.warning({
      title: t('panels.paramsPanel.skeletonBinding.toolSwitchTitle'),
      content: t('panels.paramsPanel.skeletonBinding.toolSwitchWarning'),
      positiveText: t('panels.paramsPanel.skeletonBinding.toolSwitchIgnore'),
      negativeText: t('panels.paramsPanel.skeletonBinding.toolSwitchStay'),
      onPositiveClick: () => {
        exitSkeletonFreeEdit()
        // 使用 nextTick 避免在 watcher 内部触发递归
        nextTick(() => {
          toolManager.switchTool(targetTool as ToolType)
          renderCanvas()
        })
      },
      onNegativeClick: () => {
        nextTick(() => {
          toolStore.setTool('select')
        })
      },
    })
    return
  }


	// 效果滤镜面板激活时阻止工具切换
	if (effectStore.isActive && newTool && newTool !== "select") {
		const { useMessage } = await import("naive-ui")
		const { useI18n } = await import("vue-i18n")
		const message = useMessage()
		const { t } = useI18n()
		message.warning(t("effects.effectPanelActive"))
		nextTick(() => {
			toolStore.setTool("select")
		})
		return
	}

  // 更新当前工具状态
  currentTool.value = (newTool as ToolType | '') || ''

  if (newTool === 'metrics') {
    // 与选择工具互斥：清空选中与 glyphDragger（switch 后 cleanupDragger 会再执行一次，此处先清选项）
    characterStore.clearSelection()
    characterMetricsDraftStore.hydrateFromEditingCharacter()
  }

  if (newTool === 'grid') {
    characterStore.clearSelection()
  }

  if (newTool) {
    if (import.meta.env.DEV) {
      console.log('[CharacterEditor] watch toolStore.tool: calling toolManager.switchTool:', newTool)
    }
    await toolManager.switchTool(newTool as ToolType)
    renderCanvas()

    // 选择工具激活时，glyphDragger 和 SelectTool 可以同时存在
    // glyphDragger 处理字形组件的骨架拖拽，SelectTool 处理其他组件的选择和变换
    if (newTool === 'select' && (characterStore as any).selectedComponent) {
      initDragger()
    } else if (newTool !== 'select') {
      // 切换到非选择工具时，停用 dragger（其他工具不需要 dragger）
      cleanupDragger()
      selectControl.value = 'null'
    }
  } else {
    // 如果没有工具，清理 dragger
    cleanupDragger()
    selectControl.value = 'null'
  }
})

// 监听SelectTool的selectControl变化（用于鼠标样式）
// 使用定时器定期检查selectControl状态（因为SelectTool内部状态变化不会触发Vue响应式更新）
watch(() => toolStore.tool, (newTool) => {
  if (selectControlCheckInterval) {
    clearInterval(selectControlCheckInterval)
    selectControlCheckInterval = null
  }
  
  if (newTool === 'select') {
    // 当选择工具激活时，定期检查selectControl状态
    selectControlCheckInterval = window.setInterval(() => {
      const selectTool = toolManager.getTool('select') as SelectTool
      if (selectTool) {
        const newControl = selectTool.getSelectControl()
        if (selectControl.value !== newControl) {
          selectControl.value = newControl
        }
      }
    }, 16) // 约60fps
  } else {
    selectControl.value = 'null'
  }
}, { immediate: true })

// 度量模式下切换编辑字符时刷新草稿 bbox
watch(
  () => (characterStore as any).editingCharacter?.uuid,
  () => {
    if (toolStore.tool === 'metrics') {
      characterMetricsDraftStore.hydrateFromEditingCharacter()
    }
  },
)

// 注意：鼠标事件由 dragger 和工具系统的 activate() 方法自动处理
// 不需要在模板中手动绑定 @mousedown, @mousemove, @mouseup

// 效果滤镜预览：参数变化时重新渲染画布
watch(
  () => effectStore.previewVersion,
  () => {
    if (effectStore.isActive) {
      renderCanvas()
    }
  },
)
</script>

<style scoped>
.character-editor {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.toolbar-wrapper {
  flex: 0 0 50px;
  box-sizing: border-box;
}

.editor-content-wrapper {
  flex: 1;
  display: flex;
  flex-direction: row;
  height: 0; /* 配合 flex: 1 使用 */
  overflow: hidden;
}

.left-panel-wrapper {
  height: 100%;
  flex: 0 0 200px;
  border-right: 1px solid var(--dark-4);
  background-color: var(--dark-0);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.left-panel-content {
  flex: 1;
  overflow: hidden;
  height: 0;
  display: flex;
  flex-direction: column;
}

.main-wrapper {
  height: 100%;
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.files-bar-wrapper {
  flex: 0 0 36px;
  border-bottom: 1px solid var(--dark-4);
  background-color: white;
}

.canvas-panel-wrapper {
  flex: 1;
  overflow: hidden;
}

.edit-canvas-wrapper {
  position: relative;
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: var(--dark-1);
}

.metrics-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  z-index: 10;
}

.editor-canvas {
  position: absolute; /* 原工程中使用 absolute，通过 wrapper 的 flex 居中 */
  /* cursor: crosshair; */
}

.editor-canvas:focus {
  outline: none;
}

/* 工具鼠标样式 */
.pen-on-edit {
  cursor: url('@/assets/icons/pen-cursor.cur'), pointer;
}

.rectangle-on-edit, .ellipse-on-edit {
  cursor: crosshair;
}

.polygon-on-edit {
  cursor: url('@/assets/icons/square-solid.svg'), pointer;
}

/* 选择工具控件鼠标样式 */
.rotate-left-top, .rotate-left-bottom {
  cursor: url('@/assets/icons/rotate-right-solid.svg'), pointer;
}

.rotate-right-top, .rotate-right-bottom {
  cursor: url('@/assets/icons/rotate-left-solid.svg'), pointer;
}

.scale-left-top, .scale-right-bottom {
  cursor: nwse-resize;
}

.scale-left-bottom, .scale-right-top {
  cursor: nesw-resize;
}

.right-panel-wrapper {
  height: 100%;
  flex: 0 0 300px;
  border-left: 1px solid var(--dark-4);
  background-color: white;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
}

.parameter-panel-card {
  flex: 1;
  overflow-y: auto;
  height: 100%;
}

.bottom-bar-wrapper {
  flex: 0 0 36px;
  border-top: 1px solid var(--dark-4);
  background-color: white;
}
</style>