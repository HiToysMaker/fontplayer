/**
 * 多边形顶点 → 钢笔路径点序列（角平分线切线模型，连续响应精度）
 *
 * 每个顶点只计算一条切线 t_i：
 *   方向 = 相邻两边单位方向的角平分线（入边方向 + 出边方向 归一化）；
 *   幅值 = 较短邻边长度 / 3 × s，s = (10 - 精度) / 9 ∈ [0,1]；
 *   入边的 c2 = v_i − t_i，出边的 c1 = v_i + t_i —— 两侧对称共用同一条切线。
 *
 * 由此保证：
 * - 精度 10（s=0）→ 控制点落在顶点上，曲线 = 原多边形折线（完全贴合）；
 * - 精度 1（s=1）→ 每个角以「较短邻边 1/3」为半径平滑过渡；
 * - 每个顶点（含首尾接点）入/出切严格镜像 → 处处 C1 平滑，接点不再折痕；
 * - 幅值 ≤ 较短邻边/3 → 控制点不可能越过对侧端点，短边也不会自交成环。
 *
 * 闭合路径按环绕索引取邻点；开放路径端点用单向切线（沿相邻边、幅值 边长/3 × s）。
 * 输入为「绝对坐标」（调用方已用 transformPoints 烘焙组件变换）。
 */
import { genUUID } from '@/utils/uuid'
import type { PenPointDraft } from './polygonToPenPreview'

type Pt = { x: number; y: number }

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

const norm = (v: Pt): Pt => {
  const len = Math.hypot(v.x, v.y)
  return len < 1e-9 ? { x: 0, y: 0 } : { x: v.x / len, y: v.y / len }
}

function anchor(p: Pt, uuid = genUUID()): PenPointDraft {
  return { uuid, x: p.x, y: p.y, type: 'anchor', origin: null, isShow: true }
}

function control(p: Pt, origin: string, uuid = genUUID()): PenPointDraft {
  return { uuid, x: p.x, y: p.y, type: 'control', origin, isShow: false }
}

export function fitPolygonToPenPoints(pts: Pt[], close: boolean, precision: number): PenPointDraft[] {
  // 输入归一化：闭合多边形若末尾已重复首点（识别图片轮廓、多边形工具 Enter 键闭合
  // 都会追加首点副本），必须先去掉——否则 v0 的 prev 邻居是它自己，切线方向退化，
  // 首尾接点必然出现折痕
  if (close && pts.length >= 3) {
    const first = pts[0]
    const last = pts[pts.length - 1]
    if (Math.hypot(last.x - first.x, last.y - first.y) < 1e-6) {
      pts = pts.slice(0, pts.length - 1)
    }
  }

  const n = pts.length
  if (n === 0) return []
  if (n === 1) return [anchor(pts[0])]

  const s = (10 - clamp(precision, 1, 10)) / 9
  const wrap = (i: number): number => (close ? ((i % n) + n) % n : clamp(i, 0, n - 1))
  const edgeLen = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y)

  // 顶点切线表
  const tangents: Pt[] = []
  for (let i = 0; i < n; i++) {
    const prev = pts[wrap(i - 1)]
    const cur = pts[i]
    const next = pts[wrap(i + 1)]

    if (!close && (i === 0 || i === n - 1)) {
      // 开放端点：单向切线沿相邻边
      const isFirst = i === 0
      const nb = isFirst ? next : prev
      const dir = norm({ x: isFirst ? nb.x - cur.x : cur.x - nb.x, y: isFirst ? nb.y - cur.y : cur.y - nb.y })
      const len = edgeLen(cur, nb)
      tangents.push({ x: dir.x * (len / 3) * s, y: dir.y * (len / 3) * s })
      continue
    }

    const ePrev = norm({ x: cur.x - prev.x, y: cur.y - prev.y })
    const eNext = norm({ x: next.x - cur.x, y: next.y - cur.y })
    let dir = norm({ x: ePrev.x + eNext.x, y: ePrev.y + eNext.y })
    if (dir.x === 0 && dir.y === 0) {
      // 180° 折角退化：取垂直方向
      dir = { x: -ePrev.y, y: ePrev.x }
    }
    const mag = (Math.min(edgeLen(prev, cur), edgeLen(cur, next)) / 3) * s
    tangents.push({ x: dir.x * mag, y: dir.y * mag })
  }

  // 逐边生成：edge i: a = v_i, b = v_{i+1}；c1 = a + t_i，c2 = b − t_{i+1}（两侧对称共用顶点切线）
  const out: PenPointDraft[] = [anchor(pts[0])]
  const edgeCount = close ? n : n - 1
  for (let i = 0; i < edgeCount; i++) {
    const a = pts[wrap(i)]
    const b = pts[wrap(i + 1)]
    const tA = tangents[wrap(i)]
    const tB = tangents[wrap(i + 1)]
    const nextAnchorUuid = genUUID()
    out.push(control({ x: a.x + tA.x, y: a.y + tA.y }, out[out.length - 1].uuid))
    out.push(control({ x: b.x - tB.x, y: b.y - tB.y }, nextAnchorUuid))
    out.push(anchor(b, nextAnchorUuid))
  }

  return out
}
