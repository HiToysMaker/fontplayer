// 起笔方形部件：以指定边长的方形为基准，右侧竖直边固定（用于连接运笔），
// 从右上/右下两点向左作倾斜线交左侧竖线，取交点并施加角位移得到左上/左下顶点，
// 构成左侧切角四边形；再对「上/左/下」三边做二次贝塞尔曲线化（负凹正凸）。
const ox = 500
const oy = 500
const cx = 500
const cy = 500

const params = {
  side: glyph.getParam('边长'),
  topSlant: glyph.getParam('上倾斜度'),
  bottomSlant: glyph.getParam('下倾斜度'),
  topDX: glyph.getParam('上角X位移'),
  topDY: glyph.getParam('上角Y位移'),
  bottomDX: glyph.getParam('下角X位移'),
  bottomDY: glyph.getParam('下角Y位移'),
  topCurve: glyph.getParam('上-弯曲度'),
  leftCurve: glyph.getParam('左-弯曲度'),
  bottomCurve: glyph.getParam('下-弯曲度'),
}

const rad = (deg) => (deg * Math.PI) / 180

const normalize = (v) => {
  const len = Math.sqrt(v.x * v.x + v.y * v.y) || 1
  return { x: v.x / len, y: v.y / len }
}

// 对一条边 p0→p1 依据曲率（负凹正凸）求二次贝塞尔拐点：
// 取边中点，沿「背离四边形中心」的外法线偏移 curvature * side * 0.5
const bendForEdge = (p0, p1, curvature, center, side) => {
  const mid = { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 }
  const d = normalize({ x: p1.x - p0.x, y: p1.y - p0.y })
  let n = { x: -d.y, y: d.x }
  const out = normalize({ x: mid.x - center.x, y: mid.y - center.y })
  if (n.x * out.x + n.y * out.y < 0) {
    n = { x: -n.x, y: -n.y }
  }
  return {
    x: mid.x + curvature * side * 0.5 * n.x,
    y: mid.y + curvature * side * 0.5 * n.y,
  }
}

const getComponents = (skeleton) => {
  const { tl, bl, tr, br, leftBend } = skeleton
  const { topCurve, bottomCurve } = params

  // 边长由半圆上下顶点竖直距离反解（拖 br 改变边长）
  const side = br.y - tr.y
  const center = { x: (tl.x + tr.x + br.x + bl.x) / 4, y: (tl.y + tr.y + br.y + bl.y) / 4 }

  const pen = new FP.PenComponent()
  pen.beginPath()
  pen.moveTo(tl.x, tl.y)

  // 上边：tl → tr
  const topBend = bendForEdge(tl, tr, topCurve, center, side)
  pen.quadraticBezierTo(topBend.x, topBend.y, tr.x, tr.y)

  // 右边：tr → br（向右凸的半圆，半径 = 边长/2，端点水平相切，便于伸入运笔平滑连接）
  {
    const yMid = (tr.y + br.y) / 2
    const r = Math.abs(br.y - tr.y) / 2
    const k = (4 / 3) * Math.tan(Math.PI / 8)
    // 段1：tr → 右顶点（切线：起点向右，顶点向下）
    pen.bezierTo(tr.x + k * r, tr.y, tr.x + r, yMid - k * r, tr.x + r, yMid)
    // 段2：右顶点 → br（切线：顶点向下，终点向左）
    pen.bezierTo(tr.x + r, yMid + k * r, br.x + k * r, br.y, br.x, br.y)
  }

  // 下边：br → bl
  const bottomBend = bendForEdge(br, bl, bottomCurve, center, side)
  pen.quadraticBezierTo(bottomBend.x, bottomBend.y, bl.x, bl.y)

  // 左边：bl → tl（用侧边拐点关节 leftBend）
  pen.quadraticBezierTo(leftBend.x, leftBend.y, tl.x, tl.y)

  pen.closePath()
  return [pen]
}

const getJointsMap = (data) => {
  const { draggingJoint, deltaX, deltaY } = data
  const jointsMap = Object.assign({}, glyph.tempData)
  // delta 是相对 mousedown 的累计位移，必须用「快照 + delta」生成新对象，不能 += 累加（否则二次累加漂移）
  const j = glyph.tempData[draggingJoint.name]
  if (j) {
    jointsMap[draggingJoint.name] = { name: j.name, x: j.x + deltaX, y: j.y + deltaY }
  }
  return jointsMap
}

glyph.onSkeletonDragStart = (data) => {
  // joint数据格式：{x, y, name}
  const { draggingJoint } = data
  glyph.tempData = {}
  glyph.getJoints().map((joint) => {
    const _joint = {
      name: joint.name,
      x: joint.x,
      y: joint.y,
    }
    glyph.tempData[_joint.name] = _joint
  })
}

glyph.onSkeletonDrag = (data) => {
  if (!glyph.tempData) return
  glyph.clear()
  // joint数据格式：{x, y, name}
  const jointsMap = getJointsMap(data)
  const _params = computeParamsByJoints(jointsMap)
  updateGlyphByParams(_params)
}

glyph.onSkeletonDragEnd = (data) => {
  if (!glyph.tempData) return
  glyph.clear()
  // joint数据格式：{x, y, name}
  const jointsMap = getJointsMap(data)
  const _params = computeParamsByJoints(jointsMap)
  updateGlyphByParams(_params)
  glyph.setParam('上倾斜度', _params.topSlant)
  glyph.setParam('下倾斜度', _params.bottomSlant)
  glyph.setParam('上角X位移', _params.topDX)
  glyph.setParam('上角Y位移', _params.topDY)
  glyph.setParam('下角X位移', _params.bottomDX)
  glyph.setParam('下角Y位移', _params.bottomDY)
  glyph.setParam('边长', _params.side)
  glyph.setParam('左-弯曲度', _params.leftCurve)
  glyph.tempData = null
}

const range = (value, r) => {
  if (value < r.min) {
    return r.min
  } else if (value > r.max) {
    return r.max
  }
  return value
}

const computeParamsByJoints = (jointsMap) => {
  const { tr, br, tl0, bl0, tl, bl, leftBend } = jointsMap

  // 边长：由半圆上/下顶点（tr/br）的竖直距离反解
  const side = range(br.y - tr.y, glyph.getParamRange('边长'))
  const yTop = cy - side / 2
  const yBottom = cy + side / 2

  const topSlant = range((Math.atan2(tl0.y - yTop, side) * 180) / Math.PI, glyph.getParamRange('上倾斜度'))
  const bottomSlant = range((Math.atan2(bl0.y - yBottom, side) * 180) / Math.PI, glyph.getParamRange('下倾斜度'))
  const topDX = range(tl.x - tl0.x, glyph.getParamRange('上角X位移'))
  const topDY = range(tl.y - tl0.y, glyph.getParamRange('上角Y位移'))
  const bottomDX = range(bl.x - bl0.x, glyph.getParamRange('下角X位移'))
  const bottomDY = range(bl.y - bl0.y, glyph.getParamRange('下角Y位移'))

  // 左-弯曲度：由侧边拐点 leftBend 相对左边缘中点沿外法线的偏移反解
  const midLeft = { x: (bl.x + tl.x) / 2, y: (bl.y + tl.y) / 2 }
  const dLeft = normalize({ x: tl.x - bl.x, y: tl.y - bl.y })
  let nLeft = { x: -dLeft.y, y: dLeft.x }
  const centerQ = { x: (tl.x + tr.x + br.x + bl.x) / 4, y: (tl.y + tr.y + br.y + bl.y) / 4 }
  if (nLeft.x * (midLeft.x - centerQ.x) + nLeft.y * (midLeft.y - centerQ.y) < 0) {
    nLeft = { x: -nLeft.x, y: -nLeft.y }
  }
  const leftCurve = range(
    ((leftBend.x - midLeft.x) * nLeft.x + (leftBend.y - midLeft.y) * nLeft.y) / (side * 0.5),
    glyph.getParamRange('左-弯曲度'),
  )

  return {
    side,
    topSlant,
    bottomSlant,
    topDX,
    topDY,
    bottomDX,
    bottomDY,
    topCurve: glyph.getParam('上-弯曲度'),
    leftCurve,
    bottomCurve: glyph.getParam('下-弯曲度'),
  }
}

const refline = (p1, p2, type) => {
  const rl = {
    name: `${p1.name}-${p2.name}`,
    start: p1.name,
    end: p2.name,
  }
  if (type) {
    rl.type = type
  }
  return rl
}

const updateGlyphByParams = (p) => {
  const { side, topSlant, bottomSlant, topDX, topDY, bottomDX, bottomDY, topCurve, leftCurve, bottomCurve } = p

  const xR = cx + side / 2
  const xL = cx - side / 2
  const yTop = cy - side / 2
  const yBottom = cy + side / 2

  // 右侧两点（半圆上/下顶点）
  const tr = new FP.Joint('tr', { x: xR, y: yTop })
  const br = new FP.Joint('br', { x: xR, y: yBottom })

  // 倾斜线与左侧竖线交点（切角基准点，位移前）
  const tl0 = new FP.Joint('tl0', { x: xL, y: yTop + side * Math.tan(rad(topSlant)) })
  const bl0 = new FP.Joint('bl0', { x: xL, y: yBottom + side * Math.tan(rad(bottomSlant)) })

  // 角位移得到左上/左下顶点（位移后）
  const tl = new FP.Joint('tl', { x: tl0.x + topDX, y: tl0.y + topDY })
  const bl = new FP.Joint('bl', { x: bl0.x + bottomDX, y: bl0.y + bottomDY })

  // 侧边拐点（左边缘 bend 点），拖拽改变左-弯曲度
  const centerQ = { x: (tl.x + tr.x + br.x + bl.x) / 4, y: (tl.y + tr.y + br.y + bl.y) / 4 }
  const leftBendPt = bendForEdge(bl, tl, leftCurve, centerQ, side)
  const leftBend = new FP.Joint('leftBend', { x: leftBendPt.x, y: leftBendPt.y })

  glyph.addJoint(tr)
  glyph.addJoint(br)
  glyph.addJoint(tl0)
  glyph.addJoint(bl0)
  glyph.addJoint(tl)
  glyph.addJoint(bl)
  glyph.addJoint(leftBend)

  glyph.addRefLine(refline(tr, tl0))
  glyph.addRefLine(refline(br, bl0))
  glyph.addRefLine(refline(tl0, tl))
  glyph.addRefLine(refline(bl0, bl))
  glyph.addRefLine(refline(bl, leftBend))
  glyph.addRefLine(refline(leftBend, tl))

  const skeleton = {
    tr,
    br,
    tl0,
    bl0,
    tl,
    bl,
    leftBend,
  }

  glyph.getSkeleton = () => {
    return skeleton
  }
  glyph.getComponentsBySkeleton = (s) => {
    return getComponents(s)
  }

  const components = getComponents(skeleton)
  for (const c of components) {
    glyph.addComponent(c)
  }
}

updateGlyphByParams(params)
