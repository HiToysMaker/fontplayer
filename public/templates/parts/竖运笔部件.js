// 竖运笔部件：拼装含竖子笔画的运笔主体。
// 竖直延伸控制长度，水平延伸控制倾斜度；左右凹曲度控制左右轮廓凹凸（负凹正凸），
// 左右弧曲度控制曲线手柄长度；平缓过渡在中间留一段直线以保证连续。
const ox = 500
const oy = 500
const cx = 500
const cy = 500

const params = {
  horizontalSpan: glyph.getParam('水平延伸'),
  verticalSpan: glyph.getParam('竖直延伸'),
  leftConcave: glyph.getParam('左凹曲度'),
  leftArc: glyph.getParam('左弧曲度'),
  rightConcave: glyph.getParam('右凹曲度'),
  rightArc: glyph.getParam('右弧曲度'),
  flatRatio: glyph.getParam('平缓过渡'),
  weight: glyph.getParam('字重'),
}

const normalize = (v) => {
  const len = Math.sqrt(v.x * v.x + v.y * v.y) || 1
  return { x: v.x / len, y: v.y / len }
}
const distance = (a, b) => Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2)
const midpoint = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })

const bezierBetween = (pen, A, B, Q, arcCurvature) => {
  const handleScale = 1 + arcCurvature * 0.5
  if (Math.abs(arcCurvature) < 1e-6) {
    pen.quadraticBezierTo(Q.x, Q.y, B.x, B.y)
  } else {
    const c1 = { x: A.x + (2 / 3) * handleScale * (Q.x - A.x), y: A.y + (2 / 3) * handleScale * (Q.y - A.y) }
    const c2 = { x: B.x + (2 / 3) * handleScale * (Q.x - B.x), y: B.y + (2 / 3) * handleScale * (Q.y - B.y) }
    pen.bezierTo(c1.x, c1.y, c2.x, c2.y, B.x, B.y)
  }
}

const drawEdge = (pen, A, B, bulge, arcCurvature, flatRatio, outwardNormal) => {
  const d = normalize({ x: B.x - A.x, y: B.y - A.y })
  const n = outwardNormal
  if (flatRatio <= 1e-6) {
    const M = midpoint(A, B)
    const Q = { x: M.x + bulge * n.x, y: M.y + bulge * n.y }
    bezierBetween(pen, A, B, Q, arcCurvature)
    return
  }
  const L = distance(A, B)
  const flatLen = L * Math.min(1, Math.max(0, flatRatio))
  const endLen = (L - flatLen) / 2
  const P1 = { x: A.x + endLen * d.x + bulge * n.x, y: A.y + endLen * d.y + bulge * n.y }
  const C1 = { x: P1.x - endLen * 0.5 * d.x, y: P1.y - endLen * 0.5 * d.y }
  bezierBetween(pen, A, P1, C1, arcCurvature)
  const P2 = { x: B.x - endLen * d.x + bulge * n.x, y: B.y - endLen * d.y + bulge * n.y }
  pen.lineTo(P2.x, P2.y)
  const C2 = { x: P2.x + endLen * 0.5 * d.x, y: P2.y + endLen * 0.5 * d.y }
  bezierBetween(pen, P2, B, C2, arcCurvature)
}

const getComponents = (skeleton) => {
  const { start, end } = skeleton
  const { leftConcave, leftArc, rightConcave, rightArc, flatRatio, weight } = params

  const W = Math.max(1, weight)

  const S = start
  const E = end

  const d = normalize({ x: E.x - S.x, y: E.y - S.y })
  const perp = { x: -d.y, y: d.x }
  const left = perp.x <= 0 ? { x: perp.x, y: perp.y } : { x: -perp.x, y: -perp.y }
  const right = { x: -left.x, y: -left.y }

  const LS = { x: S.x + (W / 2) * left.x, y: S.y + (W / 2) * left.y }
  const LE = { x: E.x + (W / 2) * left.x, y: E.y + (W / 2) * left.y }
  const RE = { x: E.x + (W / 2) * right.x, y: E.y + (W / 2) * right.y }
  const RS = { x: S.x + (W / 2) * right.x, y: S.y + (W / 2) * right.y }

  const pen = new FP.PenComponent()
  pen.beginPath()
  pen.moveTo(LS.x, LS.y)

  // 左轮廓
  drawEdge(pen, LS, LE, leftConcave * W * 0.5, leftArc, flatRatio, left)
  // 下端
  pen.lineTo(RE.x, RE.y)
  // 右轮廓
  drawEdge(pen, RE, RS, rightConcave * W * 0.5, rightArc, flatRatio, right)
  // 上端
  pen.lineTo(LS.x, LS.y)

  pen.closePath()
  return [pen]
}

const range = (value, range) => {
  if (value < range.min) {
    return range.min
  } else if (value > range.max) {
    return range.max
  }
  return value
}

const getJointsMap = (data) => {
  const { draggingJoint, deltaX, deltaY } = data
  const jointsMap = Object.assign({}, glyph.tempData)
  jointsMap[draggingJoint.name] = {
    name: draggingJoint.name,
    x: glyph.tempData[draggingJoint.name].x + deltaX,
    y: glyph.tempData[draggingJoint.name].y + deltaY,
  }
  return jointsMap
}

const computeParamsByJoints = (jointsMap) => {
  const { start, end } = jointsMap
  const verticalSpan = range(end.y - start.y, glyph.getParamRange('竖直延伸'))
  const horizontalSpan = range(end.x - start.x, glyph.getParamRange('水平延伸'))
  return {
    horizontalSpan,
    verticalSpan,
    leftConcave: glyph.getParam('左凹曲度'),
    leftArc: glyph.getParam('左弧曲度'),
    rightConcave: glyph.getParam('右凹曲度'),
    rightArc: glyph.getParam('右弧曲度'),
    flatRatio: glyph.getParam('平缓过渡'),
    weight: glyph.getParam('字重'),
  }
}

const refline = (p1, p2, type) => {
  const refline = {
    name: `${p1.name}-${p2.name}`,
    start: p1.name,
    end: p2.name,
  }
  if (type) {
    refline.type = type
  }
  return refline
}

const updateGlyphByParams = (params) => {
  const { horizontalSpan, verticalSpan } = params

  const L = Math.max(1, verticalSpan)
  const slant = horizontalSpan

  const start = new FP.Joint('start', {
    x: cx - slant / 2,
    y: cy - L / 2,
  })
  const end = new FP.Joint('end', {
    x: cx + slant / 2,
    y: cy + L / 2,
  })
  glyph.addJoint(start)
  glyph.addJoint(end)

  const skeleton = { start, end }

  glyph.addRefLine(refline(start, end))

  const components = getComponents(skeleton)
  for (const c of components) {
    glyph.addComponent(c)
  }

  glyph.getSkeleton = () => {
    return skeleton
  }
  glyph.getComponentsBySkeleton = (s) => {
    return getComponents(s)
  }
}

glyph.onSkeletonDragStart = (data) => {
  // joint 数据格式：{x, y, name}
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
  updateGlyphByParams(computeParamsByJoints(getJointsMap(data)))
}

glyph.onSkeletonDragEnd = (data) => {
  if (!glyph.tempData) return
  glyph.clear()
  const _params = computeParamsByJoints(getJointsMap(data))
  updateGlyphByParams(_params)
  glyph.setParam('竖直延伸', _params.verticalSpan)
  glyph.setParam('水平延伸', _params.horizontalSpan)
  glyph.tempData = null
}

updateGlyphByParams(params)
