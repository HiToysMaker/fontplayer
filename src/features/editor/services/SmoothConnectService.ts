/**
 * 平滑连接服务
 *
 * 将多个组件（起笔 / 运笔 / 收笔 / 衬线等部件）平滑衔接在一起：
 * 1. 取各部件的轮廓，做布尔并集得到一个干净的整体轮廓；
 * 2. 对并集轮廓的尖锐拐角做圆角平滑（切线交点作二次贝塞尔控制点）。
 *
 * 两种模式：
 * - pen：并集 + 圆角 → 单个（或多个）钢笔组件；
 * - group：保留参数化 —— 返回「平滑连接组」字形组件，子组件为原部件（标记不参与渲染），
 *          连接结果由组脚本在渲染时按子部件当前轮廓动态重算（并集 + 圆角），改子部件参数即自动更新。
 */
import { ContourConverter } from '@/core/font/converter'
import type { IComponent, IGlyphComponent, ICustomGlyph, IPenComponent } from '@/core/types'
import { ParameterType } from '@/core/types'
import { createOptimizedPath } from './RemoveOverlapService'
import { genPenContour } from '@/core/utils/contour'
import { genUUID } from '@/utils/uuid'
import { PenComponent } from '@/core/script/PenComponent'
import { roundJunctionCorners, paperResultToPenComponent } from '@/core/script/FPUtils/PenComponentOps'

export type SmoothConnectMode = 'group' | 'pen'

export interface SmoothConnectOptions {
  /** 过渡长度（圆角半径，0~100） */
  radius: number
  mode: SmoothConnectMode
}

export interface SmoothConnectResult {
  groupComponent?: IComponent
  penComponents?: IComponent[]
}

/** 将 cubic 点集（anchor,c1,c2,anchor,…）构建为编辑空间钢笔组件 */
function penPointsToComponent(points: Array<{ x: number; y: number; [k: string]: any }>): IComponent {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const p of points) {
    minX = Math.min(minX, p.x)
    minY = Math.min(minY, p.y)
    maxX = Math.max(maxX, p.x)
    maxY = Math.max(maxY, p.y)
  }
  const flat = points.map((p) => ({ x: p.x, y: p.y }))
  const value: IPenComponent = {
    points,
    strokeColor: '#000',
    fillColor: '',
    closePath: true,
    editMode: false,
    contour: flat.length >= 4 ? (genPenContour(flat, false) as any) : [],
    preview: flat.length >= 4 ? (genPenContour(flat, 'none') as any) : [],
  }
  return {
    uuid: genUUID(),
    type: 'pen',
    name: '平滑连接',
    lock: false,
    visible: true,
    x: minX,
    y: minY,
    w: Math.max(0, maxX - minX),
    h: Math.max(0, maxY - minY),
    rotation: 0,
    flipX: false,
    flipY: false,
    usedInCharacter: true,
    value,
  }
}

/** 组件 → 每个组件一个 PenComponent（分离，便于求两两交点） */
function componentsToPens(components: IComponent[]): PenComponent[] {
  const pens: PenComponent[] = []
  for (const component of components) {
    const contours = ContourConverter.componentsToContoursEditing([component], { x: 0, y: 0 })
    for (const c of contours) {
      const path = createOptimizedPath(c)
      if (!path.curves?.length) {
        path.remove()
        continue
      }
      const pen = paperResultToPenComponent(path)
      path.remove()
      if (pen) pens.push(pen)
    }
  }
  return pens
}

/** pen 模式：仅连接处（交点）圆角 */
function smoothToPen(components: IComponent[], radius: number): IComponent[] {
  const pens = componentsToPens(components)
  if (!pens.length) return []

  const rounded = roundJunctionCorners(pens, radius)
  if (!rounded) return []
  return [penPointsToComponent(rounded.points)]
}

/** 生成「平滑连接组」脚本主体：并集子部件轮廓 + 圆角，输出单个平滑轮廓 */
export function buildGroupScriptBody(): string {
  return [
    "const _r0 = glyph.getParam('过渡长度')",
    'const radius = (_r0 === null || _r0 === undefined) ? 30 : _r0',
    'const children = (glyph._glyph && glyph._glyph.components) || []',
    '',
    'const collectPens = (child) => {',
    '  const ox = child.ox || 0, oy = child.oy || 0',
    '  let comps = []',
    "  if (child.type === 'glyph') {",
    "    if (typeof instanceManager !== 'undefined') {",
    "      const inst = instanceManager.getInstance(child.uuid, function () { return null }, 'glyph')",
    '      if (inst && inst._components) comps = inst._components',
    '    }',
    "  } else if (child.type === 'pen' && child.value && child.value.points) {",
    '    comps = [{ points: child.value.points }]',
    '  }',
    '  const pens = []',
    '  for (let i = 0; i < comps.length; i++) {',
    '    const c = comps[i]',
    '    if (!c || !c.points || c.points.length < 4) continue',
    '    const np = new FP.PenComponent()',
    "    if (typeof c.getData === 'function') np.setData(c.getData())",
    "    else { np.points = c.points; np.isClosed = true }",
    '    if (ox || oy) {',
    '      for (let j = 0; j < np.points.length; j++) { np.points[j].x += ox; np.points[j].y += oy }',
    '    }',
    '    pens.push(np)',
    '  }',
    '  return pens',
    '}',
    '',
    'const allPens = []',
    'for (let i = 0; i < children.length; i++) {',
    '  const pens = collectPens(children[i])',
    '  for (let j = 0; j < pens.length; j++) allPens.push(pens[j])',
    '}',
    '',
    'if (allPens.length) {',
    '  // 幽灵子部件先加（虚线描边、不填充），便于对照源部件',
    '  for (let k = 0; k < allPens.length; k++) {',
    '    const ghost = new FP.PenComponent()',
    "    if (typeof allPens[k].getData === 'function') ghost.setData(allPens[k].getData())",
    "    ghost.setFillColor('#5b8def')",
    '    ghost.isGhost = true',
    '    glyph.addComponent(ghost)',
    '  }',
    '  // 只圆角「连接处（交点）」附近的拐角，保护部件自身顶点（如月牙尖）；并集最后加（实心填充）',
    '  const smooth = FP.roundJunctionCorners(allPens, radius)',
    '  if (smooth) glyph.addComponent(smooth)',
    '}',
  ].join('\n')
}

/** 构造「平滑连接组」字形组件：子组件 = 原部件（不参与渲染），连接结果由脚本生成 */
function buildGroupComponent(components: IComponent[], radius: number): IComponent {
  const innerUuid = genUUID()
  const glyph: ICustomGlyph = {
    uuid: innerUuid,
    name: '平滑连接组',
    type: 'system',
    components: [],
    orderedList: [],
    parameters: [
      {
        uuid: genUUID(),
        name: '过渡长度',
        type: ParameterType.Number,
        value: radius,
        min: 0,
        max: 100,
      },
    ],
    script: `function script_${innerUuid.replaceAll('-', '_')}(glyph, constantsMap, FP) {\n${buildGroupScriptBody()}\n}`,
  }
  const childComponents: IGlyphComponent[] = []
  const orderedList: Array<{ type: string; uuid: string }> = []

  for (const child of components) {
    const clone = JSON.parse(JSON.stringify(child)) as IGlyphComponent
    // 新 uuid：避免与字符中仍存在的原组件 uuid 冲突（instanceManager 按 uuid 取实例）
    clone.uuid = genUUID()
    // 子部件作为「源」保留，不直接参与渲染；其形状由脚本以「幽灵」蓝色虚线叠加显示。
    // visible=false 确保渲染器跳过它（渲染器按 visible 判断，不看 usedInCharacter），
    // 但组件树/选择仍能找到它（getChildren 遍历 value.components，与 visible 无关）。
    clone.usedInCharacter = false
    clone.visible = false
    childComponents.push(clone)
    orderedList.push({ type: 'component', uuid: clone.uuid })
  }
  glyph.components = childComponents
  glyph.orderedList = orderedList

  return {
    uuid: genUUID(),
    type: 'glyph',
    name: '平滑连接组',
    lock: false,
    visible: true,
    x: 0,
    y: 0,
    w: 0,
    h: 0,
    rotation: 0,
    flipX: false,
    flipY: false,
    usedInCharacter: true,
    ox: 0,
    oy: 0,
    value: glyph as any,
  }
}

/** 主入口：平滑连接多个组件 */
export function smoothConnectComponents(
  components: IComponent[],
  options: SmoothConnectOptions,
): SmoothConnectResult {
  if (components.length < 2) return {}

  if (options.mode === 'pen') {
    return { penComponents: smoothToPen(components, options.radius) }
  }
  return { groupComponent: buildGroupComponent(components, options.radius) }
}
