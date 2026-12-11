import { ref } from 'vue'

const rule1 = [
  {
    name: '横',
    params: [
      {
        name: '竖直延伸',
        min: -150,
        max: 150,
      },
    ]
  },
  {
    name: '竖',
    params: [
      {
        name: '水平延伸',
        min: -150,
        max: 150,
      },
    ]
  },
  {
    name: '横撇',
    uuid: 'lbMVwrKP_q4p1oPHu4anJ',
    params: [
      {
        name: '横-竖直延伸',
        min: -150,
        max: 150,
      },
    ]
  },
  {
    name: '横折折撇',
    uuid: 'EPBo33qt9wCQ1qYj1u71k',
    params: [
      {
        name: '横-竖直延伸',
        min: -150,
        max: 150,
      },
      {
        name: '折2-竖直延伸',
        min: -150,
        max: 150,
      },
    ]
  },
  {
    name: '竖挑',
    uuid: 'aiqF1SoB4nhfEDkhRmB3k',
    params: [
      {
        name: '竖-水平延伸',
        default: 0,
        min: -150,
        max: 150,
      },
    ]
  },
  {
    name: '横折挑',
    uuid: 'JYSKwaS9xvilKQMcRZ3E0',
    params: [
      {
        name: '横-竖直延伸',
        min: -150,
        max: 150,
      },
      {
        name: '折-水平延伸',
        min: -150,
        max: 150,
      },
    ]
  },
  {
    name: '竖钩',
    uuid: '1Qdp3QzLK64BtwctXszQZ',
    params: [
      {
        name: '竖-水平延伸',
        min: -150,
        max: 150,
      },
    ]
  },
  {
    name: '横钩',
    uuid: 'YENGMQs6EL4dBiMrf1-nh',
    params: [
      {
        name: '横-竖直延伸',
        min: -150,
        max: 150,
      },
    ]
  },
  {
    name: '竖弯钩',
    uuid: 'fr4w85QKX0poi7nSBmjFK',
    params: [
      {
        name: '竖-水平延伸',
        default: 0,
        min: -150,
        max: 150,
      },
    ]
  },
  {
    name: '竖折折钩',
    uuid: 'FuEXpS2xyTJA73Z2WcrOz',
    params: [
      {
        name: '竖-水平延伸',
        min: -150,
        max: 150,
      },
      {
        name: '折1-竖直延伸',
        min: -150,
        max: 150,
      },
      {
        name: '折2-水平延伸',
        min: -150,
        max: 150,
      },
    ]
  },
  {
    name: '横折钩',
    uuid: 'c8Pd8VSPjClASnXbxipaV',
    params: [
      {
        name: '横-竖直延伸',
        min: -150,
        max: 150,
      },
      {
        name: '折-水平延伸',
        min: -150,
        max: 150,
      },
    ]
  },
  {
    name: '横弯钩',
    uuid: '3RKgyX_a2ZvPsfushHJg2',
    params: [
      {
        name: '横-竖直延伸',
        min: -150,
        max: 150,
      },
    ]
  },
  {
    name: '横折弯钩',
    uuid: 'R6GeGWSWvEc-yqfuzSuKo',
    params: [
      {
        name: '横-竖直延伸',
        min: -150,
        max: 150,
      },
    ]
  },
  {
    name: '横撇弯钩',
    uuid: 'F6ywDDM5lvSxM5XkMnT35',
    params: [
      {
        name: '横-竖直延伸',
        min: -150,
        max: 150,
      },
    ]
  },
  {
    name: '横折折弯钩',
    uuid: 'vLtc_ON5tYCc27bn2gl9f',
    params: [
      {
        name: '横-竖直延伸',
        min: -150,
        max: 150,
      },
      {
        name: '折1-水平延伸',
        min: -150,
        max: 150,
      },
      {
        name: '折2-竖直延伸',
        min: -150,
        max: 150,
      },
      {
        name: '弯-水平延伸',
        min: -150,
        max: 150,
      },
    ]
  },
  {
    name: '横折',
    uuid: 'SeF5EncRABMJnvz2sfGC0',
    params: [
      {
        name: '横-竖直延伸',
        min: -150,
        max: 150,
      },
      {
        name: '折-水平延伸',
        min: -150,
        max: 150,
      },
    ]
  },
  {
    name: '横折2',
    uuid: 'IInqUl_DAjYg-8Tmw_NHE',
    params: [
      {
        name: '横-竖直延伸',
        min: -150,
        max: 150,
      },
      {
        name: '折-水平延伸',
        min: -150,
        max: 150,
      },
    ]
  },
  {
    name: '二横折',
    uuid: 'Di0BaW5M-zifjadwEdyPh',
    params: [
      {
        name: '横1-竖直延伸',
        min: -150,
        max: 150,
      },
      {
        name: '折1-水平延伸',
        min: -150,
        max: 150,
      },
      {
        name: '横2-竖直延伸',
        min: -150,
        max: 150,
      },
      {
        name: '折2-水平延伸',
        min: -150,
        max: 150,
      },
    ]
  },
  {
    name: '竖折',
    uuid: 'MqIp7k0ZDGTDWdQIrVHD0',
    params: [
      {
        name: '竖-水平延伸',
        min: -150,
        max: 150,
      },
      {
        name: '折-竖直延伸',
        min: -150,
        max: 150,
      },
    ]
  },
  {
    name: '竖弯',
    uuid: 'oyP7Yql1-auw4uJDNpxxw',
    params: [
      {
        name: '竖-水平延伸',
        default: 0,
        min: -150,
        max: 150,
      },
    ]
  },
  {
    name: '横折弯',
    uuid: '3ogIJZDcPTAUT67ob1mmH',
    params: [
      {
        name: '横-竖直延伸',
        min: -150,
        max: 150,
      },
      {
        name: '折-水平延伸',
        min: -150,
        max: 150,
      },
    ]
  }
]

/** 带此 tag 的工程（字玩默认模板）中，笔画延伸参数始终使用本规则 min/max；约束开关也仅在此 tag 下显示 */
export const DEFAULT_TEMPLATE_PROJECT_TAG = '字玩默认模板工程'

/** 模板菜单导入的模板笔画风格：这些风格的字形同样使用本规则约束（与工程 tag 无关） */
export const RESTRICT_TEMPLATE_STYLES = ['字玩标准黑体', '字玩标准宋体']

/**
 * 「参数约束」开关状态（GlyphEditPanel 的开关与骨架拖拽参数更新共用）：
 * 开启时约束作用域内命中规则的延伸参数被锁定——面板输入禁用，
 * 拖拽骨架也不得改写（见 glyphDragger/core/ScriptExecutor）。
 */
export const paramRestrictEnabled = ref(true)

/** 判断字形是否处于约束作用域（默认模板工程，或约束模板风格的字形） */
export function isRestrictScope(projectTag: string | undefined, glyphStyle: string | undefined): boolean {
  if (projectTag === DEFAULT_TEMPLATE_PROJECT_TAG) return true
  return !!glyphStyle && RESTRICT_TEMPLATE_STYLES.includes(glyphStyle)
}

/**
 * 返回字形参数应使用的约束 min/max。
 * 仅约束作用域（默认模板工程 / 约束模板风格字形）+ 字形名/参数名命中规则时返回，
 * 其余情况返回 null（使用原始数据）。
 */
export function getRestrictRuleMinMax(
  projectTag: string | undefined,
  glyphStyle: string | undefined,
  glyphName: string,
  paramName: string,
): { min?: number; max?: number } | null {
  if (!isRestrictScope(projectTag, glyphStyle)) return null
  if (!glyphName || !paramName) return null
  const rule = rule1.find((r: any) => r.name === glyphName)
  if (!rule) return null
  const p = rule.params.find((p: any) => p.name === paramName)
  if (!p) return null
  return { min: p.min, max: p.max }
}

/**
 * 约束开关开启时，命中规则的延伸参数返回锁定范围（min = max = 锁定值）。
 * 骨架拖拽按 getParamRange 夹取关键点位置时保持不动（不倾斜），
 * 面板输入同样按锁定范围渲染；开关关闭时返回 null（使用规则 min/max ±150）。
 * 锁定值：参数烤入的默认值 ?? 规则 default ?? 参数当前值。
 */
export function getRestrictLockedRange(
  projectTag: string | undefined,
  glyphStyle: string | undefined,
  glyphName: string,
  paramName: string,
  param: { value?: number | string; default?: number } | undefined,
): { min: number; max: number } | null {
  if (!paramRestrictEnabled.value) return null
  if (!isRestrictScope(projectTag, glyphStyle)) return null
  const ruleParam = rule1.find((r: any) => r.name === glyphName)?.params?.find(
    (p: any) => p.name === paramName,
  )
  if (!ruleParam) return null
  let locked: number | undefined = param?.default
  if (locked === undefined) locked = (ruleParam as any)?.default
  if (locked === undefined && typeof param?.value === 'number') locked = param.value
  if (locked === undefined) locked = ruleParam.min ?? 0
  return { min: locked, max: locked }
}

/**
 * 将字形数据中命中规则的延伸参数 min/max 修正为规则值，并把当前值烤入为约束默认值
 * （导入时 value 即数据默认值；开启「参数约束」时值回到此默认）。
 * 用于导入时数据迁移（默认模板导入 / 模板菜单导入的标准黑体与标准宋体笔画）。
 */
export function applyRestrictRuleMinMaxToGlyph(glyph: any): void {
  if (!glyph || !Array.isArray(glyph.parameters)) return
  const rule = rule1.find((r: any) => r.name === glyph.name)
  if (!rule) return
  for (const rp of rule.params) {
    const p = glyph.parameters.find((x: any) => x.name === rp.name)
    if (!p) continue
    p.min = rp.min
    p.max = rp.max
    // 烤入约束默认值：仅首次（已保存的默认值不被后续编辑覆盖）
    if (p.default === undefined) p.default = p.value
  }
}

/**
 * 对组件树中命中约束模板风格（字玩标准黑体/字玩标准宋体）的字形组件，
 * 递归应用 restrict 规则（min/max 覆盖 + 默认值烤入）。
 * 用于默认模板 .fpz 导入时，字符组件内嵌字形数据的迁移。
 */
export function applyRestrictOverrideToComponentTree(components: any[] | undefined): void {
  if (!Array.isArray(components)) return
  for (const comp of components) {
    if (!comp || comp.type !== 'glyph' || !comp.value) continue
    const value = comp.value as any
    if (value.style && RESTRICT_TEMPLATE_STYLES.includes(value.style)) {
      applyRestrictRuleMinMaxToGlyph(value)
    }
    applyRestrictOverrideToComponentTree(value.components)
  }
}

export { rule1 }