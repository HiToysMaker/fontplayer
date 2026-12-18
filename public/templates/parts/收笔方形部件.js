// 收笔方形部件：以指定边长的方形为基准，左侧竖直边固定（用于连接运笔），
// 从左上/左下两点向右作倾斜线交右侧竖线，取交点并施加角位移得到右上/右下顶点，
// 构成右侧切角四边形；再对「上/右/下」三边做二次贝塞尔曲线化（负凹正凸）。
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
  rightCurve: glyph.getParam('右-弯曲度'),
  bottomCurve: glyph.getParam('下-弯曲度'),
}

const rad = (deg) => (deg * Math.PI) / 180

const normalize = (v) => {
  const len = Math.sqrt(v.x * v.x + v.y * v.y) || 1
  return { x: v.x / len, y: v.y / len }
}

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
  const { tl, bl, tr, br, rightBend } = skeleton
  const { topCurve, bottomCurve } = params

  // 边长由半圆上/下顶点竖直距离反解（拖 bl 改变边长）
  const side = bl.y - tl.y
  const center = { x: (tl.x + tr.x + br.x + bl.x) / 4, y: (tl.y + tr.y + br.y + bl.y) / 4 }

  const pen = new FP.PenComponent()
  pen.beginPath()
  pen.moveTo(tl.x, tl.y)

  // 上边：tl → tr
  const topBend = bendForEdge(tl, tr, topCurve, center, side)
  pen.quadraticBezierTo(topBend.x, topBend.y, tr.x, tr.y)

  // 右边：tr → br（用侧边拐点关节 rightBend）
  pen.quadraticBezierTo(rightBend.x, rightBend.y, br.x, br.y)

  // 下边：br → bl
  const bottomBend = bendForEdge(br, bl, bottomCurve, center, side)
  pen.quadraticBezierTo(bottomBend.x, bottomBend.y, bl.x, bl.y)

  // 左边：bl → tl（向左凸的半圆，半径 = 边长/2，端点水平相切，便于伸入运笔平滑连接）
  {
    const yMid = (bl.y + tl.y) / 2
    const r = Math.abs(bl.y - tl.y) / 2
    const k = (4 / 3) * Math.tan(Math.PI / 8)
    // 段1：bl → 左顶点（切线：起点向左，顶点向上）
    pen.bezierTo(bl.x - k * r, bl.y, bl.x - r, yMid + k * r, bl.x - r, yMid)
    // 段2：左顶点 → tl（切线：顶点向上，终点向右）
    pen.bezierTo(bl.x - r, yMid - k * r, tl.x - k * r, tl.y, tl.x, tl.y)
  }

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
  glyph.setParam('右-弯曲度', _params.rightCurve)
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
  const { tl, bl, tr0, br0, tr, br, rightBend } = jointsMap

  // 边长：由半圆上/下顶点（tl/bl）的竖直距离反解
  const side = range(bl.y - tl.y, glyph.getParamRange('边长'))
  const yTop = cy - side / 2
  const yBottom = cy + side / 2

  const topSlant = range((Math.atan2(tr0.y - yTop, side) * 180) / Math.PI, glyph.getParamRange('上倾斜度'))
  const bottomSlant = range((Math.atan2(br0.y - yBottom, side) * 180) / Math.PI, glyph.getParamRange('下倾斜度'))
  const topDX = range(tr.x - tr0.x, glyph.getParamRange('上角X位移'))
  const topDY = range(tr.y - tr0.y, glyph.getParamRange('上角Y位移'))
  const bottomDX = range(br.x - br0.x, glyph.getParamRange('下角X位移'))
  const bottomDY = range(br.y - br0.y, glyph.getParamRange('下角Y位移'))

  // 右-弯曲度：由侧边拐点 rightBend 相对右边缘中点沿外法线的偏移反解
  const midRight = { x: (tr.x + br.x) / 2, y: (tr.y + br.y) / 2 }
  const dRight = normalize({ x: br.x - tr.x, y: br.y - tr.y })
  let nRight = { x: -dRight.y, y: dRight.x }
  const centerQ = { x: (tl.x + tr.x + br.x + bl.x) / 4, y: (tl.y + tr.y + br.y + bl.y) / 4 }
  if (nRight.x * (midRight.x - centerQ.x) + nRight.y * (midRight.y - centerQ.y) < 0) {
    nRight = { x: -nRight.x, y: -nRight.y }
  }
  const rightCurve = range(
    ((rightBend.x - midRight.x) * nRight.x + (rightBend.y - midRight.y) * nRight.y) / (side * 0.5),
    glyph.getParamRange('右-弯曲度'),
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
    rightCurve,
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
  const { side, topSlant, bottomSlant, topDX, topDY, bottomDX, bottomDY, topCurve, rightCurve, bottomCurve } = p

  const xR = cx + side / 2
  const xL = cx - side / 2
  const yTop = cy - side / 2
  const yBottom = cy + side / 2

  // 左侧两点（半圆上/下顶点）
  const tl = new FP.Joint('tl', { x: xL, y: yTop })
  const bl = new FP.Joint('bl', { x: xL, y: yBottom })

  // 倾斜线（自左向右）与右侧竖线交点（切角基准点，位移前）
  const tr0 = new FP.Joint('tr0', { x: xR, y: yTop + side * Math.tan(rad(topSlant)) })
  const br0 = new FP.Joint('br0', { x: xR, y: yBottom + side * Math.tan(rad(bottomSlant)) })

  // 角位移得到右上/右下顶点（位移后）
  const tr = new FP.Joint('tr', { x: tr0.x + topDX, y: tr0.y + topDY })
  const br = new FP.Joint('br', { x: br0.x + bottomDX, y: br0.y + bottomDY })

  // 侧边拐点（右边缘 bend 点），拖拽改变右-弯曲度
  const centerQ = { x: (tl.x + tr.x + br.x + bl.x) / 4, y: (tl.y + tr.y + br.y + bl.y) / 4 }
  const rightBendPt = bendForEdge(tr, br, rightCurve, centerQ, side)
  const rightBend = new FP.Joint('rightBend', { x: rightBendPt.x, y: rightBendPt.y })

  glyph.addJoint(tl)
  glyph.addJoint(bl)
  glyph.addJoint(tr0)
  glyph.addJoint(br0)
  glyph.addJoint(tr)
  glyph.addJoint(br)
  glyph.addJoint(rightBend)

  glyph.addRefLine(refline(tl, tr0))
  glyph.addRefLine(refline(bl, br0))
  glyph.addRefLine(refline(tr0, tr))
  glyph.addRefLine(refline(br0, br))
  glyph.addRefLine(refline(tr, rightBend))
  glyph.addRefLine(refline(rightBend, br))

  const skeleton = {
    tl,
    bl,
    tr0,
    br0,
    tr,
    br,
    rightBend,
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
