/**
 * 多边形 → 钢笔路径：拟合预览状态（CharacterEditor 画布 overlay 消费）
 *
 * 预览点为「绝对坐标」（组件变换已烘焙），转换后的钢笔组件 x/y/w/h=包围盒、
 * rotation/flip 归零（与识别图片钢笔组件同约定），渲染为恒等映射；
 * 因此 CharacterEditor 只需叠加网格布局变换即可绘制，预览与转换后完全一致。
 */
import { reactive } from 'vue'

export interface PenPointDraft {
  uuid: string
  x: number
  y: number
  type: 'anchor' | 'control'
  origin: string | null
  isShow: boolean
}

export const polygonToPenPreview = reactive({
  active: false,
  componentUUID: '',
  points: [] as PenPointDraft[],
  closePath: false,
})

export function setPolygonToPenPreview(
  componentUUID: string,
  points: PenPointDraft[],
  closePath: boolean,
): void {
  polygonToPenPreview.active = true
  polygonToPenPreview.componentUUID = componentUUID
  polygonToPenPreview.points = points
  polygonToPenPreview.closePath = closePath
}

export function clearPolygonToPenPreview(): void {
  polygonToPenPreview.active = false
  polygonToPenPreview.componentUUID = ''
  polygonToPenPreview.points = []
  polygonToPenPreview.closePath = false
}
