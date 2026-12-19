/**
 * 字玩部件模板参数定义 —— 唯一数据源。
 *
 * 供 templatesHandlers.importTemplateParts 使用：点击「部件模板」菜单时，
 * 读取此表为每个部件构建参数列表，并从 public/templates/parts/<name>.js 加载脚本，
 * 最终生成到 file.comp_glyphs（部件字形 tab）。
 */

import { genUUID } from '@/utils/uuid'
import { ParameterType, type IParameter } from '@/core/types'

export type PartParamDef = {
  name: string
  default: number
  min: number
  max: number
}

export type PartDef = {
  name: string
  /** 部件类别（用于分组展示，可选） */
  category?: '起笔' | '运笔' | '收笔' | '衬线'
  params: PartParamDef[]
}

export const parts: PartDef[] = [
  {
    name: '圆形部件',
    category: '起笔',
    params: [
      { name: '半径', default: 100, min: 10, max: 200 },
      { name: '起点位置', default: 130, min: 0, max: 360 },
      { name: '终点位置', default: 330, min: 0, max: 360 },
      { name: '凹曲度', default: -0.3, min: -1, max: 1 },
      { name: '弧曲度', default: 0, min: -1, max: 1 },
    ],
  },
  {
    name: '起笔方形部件',
    category: '起笔',
    params: [
      { name: '边长', default: 100, min: 10, max: 300 },
      { name: '上倾斜度', default: -22, min: -60, max: 60 },
      { name: '下倾斜度', default: 13, min: -60, max: 60 },
      { name: '上角X位移', default: -40, min: -200, max: 200 },
      { name: '上角Y位移', default: 0, min: -200, max: 200 },
      { name: '下角X位移', default: 0, min: -200, max: 200 },
      { name: '下角Y位移', default: 15, min: -200, max: 200 },
      { name: '上-弯曲度', default: -0.36, min: -1, max: 1 },
      { name: '左-弯曲度', default: 0.43, min: -1, max: 1 },
      { name: '下-弯曲度', default: -0.35, min: -1, max: 1 },
    ],
  },
  {
    name: '收笔方形部件',
    category: '收笔',
    params: [
      { name: '边长', default: 100, min: 10, max: 300 },
      { name: '上倾斜度', default: -13, min: -60, max: 60 },
      { name: '下倾斜度', default: 13, min: -60, max: 60 },
      { name: '上角X位移', default: 49, min: -200, max: 200 },
      { name: '上角Y位移', default: -15, min: -200, max: 200 },
      { name: '下角X位移', default: 0, min: -200, max: 200 },
      { name: '下角Y位移', default: 0, min: -200, max: 200 },
      { name: '上-弯曲度', default: -0.36, min: -1, max: 1 },
      { name: '右-弯曲度', default: 0.28, min: -1, max: 1 },
      { name: '下-弯曲度', default: -0.23, min: -1, max: 1 },
    ],
  },
  {
    name: '横运笔部件',
    category: '运笔',
    params: [
      { name: '水平延伸', default: 400, min: 50, max: 1000 },
      { name: '竖直延伸', default: 0, min: -300, max: 300 },
      { name: '上凹曲度', default: -0.2, min: -1, max: 1 },
      { name: '上弧曲度', default: 0, min: -1, max: 1 },
      { name: '下凹曲度', default: -0.2, min: -1, max: 1 },
      { name: '下弧曲度', default: 0, min: -1, max: 1 },
      { name: '平缓过渡', default: 0, min: 0, max: 1 },
      { name: '字重', default: 100, min: 10, max: 300 },
    ],
  },
  {
    name: '竖运笔部件',
    category: '运笔',
    params: [
      { name: '水平延伸', default: 0, min: -300, max: 300 },
      { name: '竖直延伸', default: 400, min: 50, max: 1000 },
      { name: '左凹曲度', default: -0.2, min: -1, max: 1 },
      { name: '左弧曲度', default: 0, min: -1, max: 1 },
      { name: '右凹曲度', default: -0.2, min: -1, max: 1 },
      { name: '右弧曲度', default: 0, min: -1, max: 1 },
      { name: '平缓过渡', default: 0, min: 0, max: 1 },
      { name: '字重', default: 100, min: 10, max: 300 },
    ],
  },
  {
    name: '水平三角衬线部件',
    category: '衬线',
    params: [
      { name: '宽度', default: 120, min: 10, max: 400 },
      { name: '高度', default: 60, min: 10, max: 400 },
      { name: '圆角', default: 0, min: 0, max: 1 },
    ],
  },
  {
    name: '梯形衬线部件',
    category: '衬线',
    params: [
      { name: '上宽度', default: 80, min: 10, max: 400 },
      { name: '下宽度', default: 140, min: 10, max: 400 },
      { name: '高度', default: 60, min: 10, max: 400 },
      { name: '圆角', default: 0, min: 0, max: 1 },
    ],
  },
  {
    name: '圆弧衬线部件',
    category: '衬线',
    params: [
      { name: '宽度', default: 140, min: 10, max: 400 },
      { name: '高度', default: 70, min: 10, max: 400 },
      { name: '弧曲度', default: 0, min: -1, max: 1 },
    ],
  },
]

/** 根据部件定义构建 IParameter 数组 */
export function paramsFromPart(part: PartDef): IParameter[] {
  return part.params.map((p) => ({
    uuid: genUUID(),
    name: p.name,
    type: ParameterType.Number,
    value: p.default,
    min: p.min,
    max: p.max,
  }))
}
