// 梯形衬线部件：横的收笔衬线。上/下宽度为梯形上下边长，高度为梯形的高。
// 圆角（0~1）只圆化顶部左右两个顶角；下边两个顶尖保持原样。
const ox = 500
const oy = 500
const cx = 500
const cy = 500

const params = {
  topWidth: glyph.getParam('上宽度'),
  bottomWidth: glyph.getParam('下宽度'),
  height: glyph.getParam('高度'),
  cornerRadius: glyph.getParam('圆角'),
}

const normalize = (v) => {
  const len = Math.sqrt(v.x * v.x + v.y * v.y) || 1
  return { x: v.x / len, y: v.y / len }
}
const distance = (a, b) => Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2)

// 短弧（圆心 center，从 p0 到 p1，取 |扫角| < π 的一段）转三次贝塞尔
const shortArcBetween = (center, p0, p1) => {
  const r = distance(center, p0)
  const a0 = Math.atan2(p0.y - center.y, p0.x - center.x)
  const a1 = Math.atan2(p1.y - center.y, p1.x - center.x)
  let sweep = a1 - a0
  while (sweep > Math.PI) sweep -= 2 * Math.PI
  while (sweep <= -Math.PI) sweep += 2 * Math.PI
  const segments = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2)))
  const curves = []
  for (let i = 0; i < segments; i++) {
    const s = a0 + (sweep / segments) * i
    const e = a0 + (sweep / segments) * (i + 1)
    const q0 = { x: center.x + r * Math.cos(s), y: center.y + r * Math.sin(s) }
    const q1 = { x: center.x + r * Math.cos(e), y: center.y + r * Math.sin(e) }
    const half = (e - s) / 2
    const k = (4 / 3) * Math.tan(half / 2)
    const c1 = { x: q0.x + k * r * -Math.sin(s), y: q0.y + k * r * Math.cos(s) }
    const c2 = { x: q1.x - k * r * -Math.sin(e), y: q1.y - k * r * Math.cos(e) }
    curves.push({ start: q0, control1: c1, control2: c2, end: q1 })
  }
  return curves
}

// 对顶点 C（两邻点 prev、next）做圆角；返回 { tPrev, tNext, center, r } 或 null
const roundCorner = (prev, C, next, radius) => {
  if (radius <= 1e-6) return null
  const ePrev = normalize({ x: prev.x - C.x, y: prev.y - C.y })
  const eNext = normalize({ x: next.x - C.x, y: next.y - C.y })
  const dot = Math.min(1, Math.max(-1, ePrev.x * eNext.x + ePrev.y * eNext.y))
  const theta = Math.acos(dot)
  const tanHalf = Math.tan(theta / 2)
  // 沿边最大可用距离
  const lenPrev = distance(prev, C)
  const lenNext = distance(next, C)
  const maxAlong = Math.min(lenPrev, lenNext)
  const rAlong = Math.min(radius, maxAlong)
  const r = rAlong * tanHalf
  const tPrev = { x: C.x + rAlong * ePrev.x, y: C.y + rAlong * ePrev.y }
  const tNext = { x: C.x + rAlong * eNext.x, y: C.y + rAlong * eNext.y }
  const bisector = normalize({ x: ePrev.x + eNext.x, y: ePrev.y + eNext.y })
  const d = r / Math.sin(theta / 2)
  const center = { x: C.x + d * bisector.x, y: C.y + d * bisector.y }
  return { tPrev, tNext, center, r }
}

const getJointsMap = (data) => {
  let { draggingJoint, deltaX, deltaY } = data
  const jointsMap = Object.assign({}, glyph.tempData)
  switch (draggingJoint.name) {
    case 'tl': {
      jointsMap['tl'] = {
        x: glyph.tempData['tl'].x + deltaX,
        y: glyph.tempData['tl'].y + deltaY,
      }
      break
    }
    case 'tr': {
      jointsMap['tr'] = {
        x: glyph.tempData['tr'].x + deltaX,
        y: glyph.tempData['tr'].y + deltaY,
      }
      break
    }
    case 'bl': {
      jointsMap['bl'] = {
        x: glyph.tempData['bl'].x + deltaX,
        y: glyph.tempData['bl'].y + deltaY,
      }
      break
    }
    case 'br': {
      jointsMap['br'] = {
        x: glyph.tempData['br'].x + deltaX,
        y: glyph.tempData['br'].y + deltaY,
      }
      break
    }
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

const updateParamsByJoints = (params) => {
  const {
    topWidth,
    bottomWidth,
    height,
  } = params
  glyph.setParam('上宽度', topWidth)
  glyph.setParam('下宽度', bottomWidth)
  glyph.setParam('高度', height)
}

glyph.onSkeletonDragEnd = (data) => {
  if (!glyph.tempData) return
  glyph.clear()
  // joint数据格式：{x, y, name}
  const jointsMap = getJointsMap(data)
  const _params = computeParamsByJoints(jointsMap)
  updateGlyphByParams(_params)
  glyph.setParam('上宽度', _params.topWidth)
  glyph.setParam('下宽度', _params.bottomWidth)
  glyph.setParam('高度', _params.height)
  glyph.tempData = null
}

const range = (value, range) => {
  if (value < range.min) {
    return range.min
  } else if (value > range.max) {
    return range.max
  }
  return value
}

const computeParamsByJoints = (jointsMap) => {
  const { tl, tr, bl, br } = jointsMap
  const topWidth_range = glyph.getParamRange('上宽度')
  const topWidth = range(tr.x - tl.x, topWidth_range)
  const bottomWidth_range = glyph.getParamRange('下宽度')
  const bottomWidth = range(br.x - bl.x, bottomWidth_range)
  const height_range = glyph.getParamRange('高度')
  // 高度用上下边的平均 y 差反解，使拖拽上边任意点（tl/tr）都能改变高度（对称）
  const height = range((bl.y + br.y) / 2 - (tl.y + tr.y) / 2, height_range)
  return {
    topWidth,
    bottomWidth,
    height,
    cornerRadius: glyph.getParam('圆角'),
  }
}

const refline = (p1, p2, type) => {
  const refline =  {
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
  const { topWidth, bottomWidth, height } = params

  // 下边中心：位置基准（首个关节，整体平移，不改变参数）
  const bottomCenter = new FP.Joint('bottomCenter', { x: cx, y: cy + height / 2 })
  const tl = new FP.Joint('tl', { x: cx - topWidth / 2, y: cy - height / 2 })
  const tr = new FP.Joint('tr', { x: cx + topWidth / 2, y: cy - height / 2 })
  const br = new FP.Joint('br', { x: cx + bottomWidth / 2, y: cy + height / 2 })
  const bl = new FP.Joint('bl', { x: cx - bottomWidth / 2, y: cy + height / 2 })
  glyph.addJoint(bottomCenter)
  glyph.addJoint(tl)
  glyph.addJoint(tr)
  glyph.addJoint(bl)
  glyph.addJoint(br)

  const skeleton = {
    bottomCenter,
    tl,
    tr,
    bl,
    br,
  }

  glyph.addRefLine(refline(tl, tr))
  glyph.addRefLine(refline(bl, br))
  glyph.addRefLine(refline(tl, bl))
  glyph.addRefLine(refline(tr, br))

  const components = getComponents(skeleton)
  for (let i = 0; i < components.length; i++) {
    glyph.addComponent(components[i])
  }

  glyph.getSkeleton = () => {
    return skeleton
  }
  glyph.getComponentsBySkeleton = (skeleton) => {
    return getComponents(skeleton)
  }
}

const getComponents = (skeleton) => {
  const { tl, tr, bl, br } = skeleton
  const cornerRadius = params.cornerRadius
  const tw = Math.max(1, tr.x - tl.x)

  const t = Math.min(1, Math.max(0, cornerRadius))
  const leftRound = roundCorner(bl, tl, tr, t * Math.min(tw, distance(bl, tl)))
  const rightRound = roundCorner(tl, tr, br, t * Math.min(tw, distance(br, tr)))

  const pen = new FP.PenComponent()
  pen.beginPath()
  pen.moveTo(bl.x, bl.y)

  // 左边 → 左上圆角
  if (leftRound) {
    pen.lineTo(leftRound.tPrev.x, leftRound.tPrev.y)
    const arc = shortArcBetween(leftRound.center, leftRound.tPrev, leftRound.tNext)
    for (const c of arc) {
      pen.bezierTo(c.control1.x, c.control1.y, c.control2.x, c.control2.y, c.end.x, c.end.y)
    }
    // 上边 → 右上圆角
    if (rightRound) {
      pen.lineTo(rightRound.tPrev.x, rightRound.tPrev.y)
      const arcR = shortArcBetween(rightRound.center, rightRound.tPrev, rightRound.tNext)
      for (const c of arcR) {
        pen.bezierTo(c.control1.x, c.control1.y, c.control2.x, c.control2.y, c.end.x, c.end.y)
      }
      pen.lineTo(br.x, br.y)
    } else {
      pen.lineTo(tr.x, tr.y)
      pen.lineTo(br.x, br.y)
    }
  } else {
    if (rightRound) {
      pen.lineTo(tl.x, tl.y)
      pen.lineTo(rightRound.tPrev.x, rightRound.tPrev.y)
      const arcR = shortArcBetween(rightRound.center, rightRound.tPrev, rightRound.tNext)
      for (const c of arcR) {
        pen.bezierTo(c.control1.x, c.control1.y, c.control2.x, c.control2.y, c.end.x, c.end.y)
      }
      pen.lineTo(br.x, br.y)
    } else {
      pen.lineTo(tl.x, tl.y)
      pen.lineTo(tr.x, tr.y)
      pen.lineTo(br.x, br.y)
    }
  }

  // 底边 br → bl
  pen.lineTo(bl.x, bl.y)
  pen.closePath()
  return [pen]
}

updateGlyphByParams(params)

glyph.computeParamsByJoints = computeParamsByJoints
glyph.updateParamsByJoints = updateParamsByJoints
