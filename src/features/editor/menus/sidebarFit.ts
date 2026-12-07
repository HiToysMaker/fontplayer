/**
 * 侧栏菜单自适应尺寸计算（纯函数，便于单测）
 *
 * 背景：1366×768 等小高度场景下，11 个固定 60px 的菜单项会溢出侧栏
 * （之前只按视口高度估算，漏算了窗口标题栏/任务栏/WebNoticeBanner 等）。
 * 固定压缩值无法覆盖所有高度，因此改为：实测侧栏可用高度 → 连续缩放每项高度，
 * 低于下限（36px）时把低频项收进「更多」分组，剩余溢出由 overflow:hidden 直接隐藏。
 */
export const SIDEBAR_ITEM_MAX = 60
export const SIDEBAR_ITEM_MIN = 36
export const SIDEBAR_ICON_MAX = 20
export const SIDEBAR_FONT_MAX = 12
export const SIDEBAR_RADIUS_MAX = 14

export interface SidebarFitResult {
  /** 是否折叠为「更多」分组模式（可用高度低于全量下限） */
  collapsed: boolean
  /** 单项高度（含边框盒） */
  itemHeight: number
  /** 项间距（margin-bottom） */
  gap: number
  /** 图标边长 */
  iconSize: number
  /** 标签字号 */
  labelSize: number
  /** 标签行高 */
  labelLineHeight: number
  /** 签名圆角 */
  radius: number
  /** 单项垂直内边距 */
  itemPadY: number
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/**
 * 让 n 项在 avail 高度内放下：每项占 h + floor(h/6)（含最后一项的 margin-bottom，
 * 与原始 60px/10px 的比例一致），解得 h ≤ 6·avail/(7n)，再逐减兜底取整误差。
 */
function fitItemHeight(avail: number, n: number): number {
  let h = Math.floor((6 * avail) / (7 * n))
  while (h > 0 && n * (h + Math.floor(h / 6)) > avail) h--
  return Math.min(SIDEBAR_ITEM_MAX, h)
}

export function computeSidebarFit(
  availableHeight: number,
  fullCount = 11,
  collapsedCount = 8,
): SidebarFitResult {
  const avail = Math.max(0, availableHeight)
  let h = fitItemHeight(avail, fullCount)
  let collapsed = false
  if (h < SIDEBAR_ITEM_MIN) {
    collapsed = true
    h = fitItemHeight(avail, collapsedCount)
  }
  // 极端小高度（低于窗口最小尺寸兜底）钳制在下限，多余部分由 overflow:hidden 隐藏
  h = Math.max(SIDEBAR_ITEM_MIN, h)

  const gap = Math.floor(h / 6)
  const scale = h / SIDEBAR_ITEM_MAX
  const iconSize = clamp(Math.round(SIDEBAR_ICON_MAX * scale), 12, SIDEBAR_ICON_MAX)
  const labelSize = clamp(Math.round(SIDEBAR_FONT_MAX * scale), 10, SIDEBAR_FONT_MAX)
  const labelLineHeight = labelSize >= 12 ? 18 : Math.round(labelSize * 1.4)
  const radius = clamp(Math.round(SIDEBAR_RADIUS_MAX * scale), 8, SIDEBAR_RADIUS_MAX)
  const itemPadY = h >= 50 ? 8 : 4

  return { collapsed, itemHeight: h, gap, iconSize, labelSize, labelLineHeight, radius, itemPadY }
}
