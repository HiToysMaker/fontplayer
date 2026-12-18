// 水平三角衬线部件：横的收笔衬线。宽度为三角形下边长，高度为三角形的高。
// 圆角（0~1）只圆化顶部顶角，值越大圆角半径越大；下边两个顶尖保持原样。
const ox = 500
const oy = 500
const cx = 500
const cy = 500

const params = {
  width: glyph.getParam('宽度'),
  height: glyph.getParam('高度'),
  cornerRadius: glyph.getParam('圆角'),
}

// 圆心 center、半径 r、从点 p0 到点 p1 的圆弧（角度增大方向）转为三次贝塞尔
const arcBetween = (center, r, p0, p1) => {
  const a0 = Math.atan2(p0.y - center.y, p0.x - center.x)
  const a1 = Math.atan2(p1.y - center.y, p1.x - center.x)
  let sweep = a1 - a0
  while (sweep <= 0) sweep += 2 * Math.PI
  const segments = Math.max(1, Math.ceil(sweep / (Math.PI / 2)))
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

const getJointsMap = (data) => {
  let { draggingJoint, deltaX, deltaY } = data
  const jointsMap = Object.assign({}, glyph.tempData)
  switch (draggingJoint.name) {
    case 'apex': {
      jointsMap['apex'] = {
        x: glyph.tempData['apex'].x,
        y: glyph.tempData['apex'].y + deltaY,
      }
      break
    }
    case 'bl': {
      jointsMap['bl'] = {
        x: glyph.tempData['bl'].x + deltaX,
        y: glyph.tempData['bl'].y,
      }
      break
    }
    case 'br': {
      jointsMap['br'] = {
        x: glyph.tempData['br'].x + deltaX,
        y: glyph.tempData['br'].y,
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
    width,
    height,
  } = params
  glyph.setParam('宽度', width)
  glyph.setParam('高度', height)
}

glyph.onSkeletonDragEnd = (data) => {
  if (!glyph.tempData) return
  glyph.clear()
  // joint数据格式：{x, y, name}
  const jointsMap = getJointsMap(data)
  const _params = computeParamsByJoints(jointsMap)
  updateGlyphByParams(_params)
  glyph.setParam('宽度', _params.width)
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
  const { apex, bl, br } = jointsMap
  const width_range = glyph.getParamRange('宽度')
  const width = range(br.x - bl.x, width_range)
  const height_range = glyph.getParamRange('高度')
  const height = range(bl.y - apex.y, height_range)
  return {
    width,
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
  const { width, height } = params

  // 下边中心：位置基准（首个关节，整体平移，不改变参数）
  const bottomCenter = new FP.Joint('bottomCenter', { x: cx, y: cy + height / 2 })
  const apex = new FP.Joint('apex', { x: cx, y: cy - height / 2 })
  const bl = new FP.Joint('bl', { x: cx - width / 2, y: cy + height / 2 })
  const br = new FP.Joint('br', { x: cx + width / 2, y: cy + height / 2 })
  glyph.addJoint(bottomCenter)
  glyph.addJoint(apex)
  glyph.addJoint(bl)
  glyph.addJoint(br)

  const skeleton = {
    bottomCenter,
    apex,
    bl,
    br,
  }

  glyph.addRefLine(refline(bottomCenter, apex))
  glyph.addRefLine(refline(apex, bl))
  glyph.addRefLine(refline(apex, br))
  glyph.addRefLine(refline(bl, br))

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
  const { apex, bl, br } = skeleton
  const cornerRadius = params.cornerRadius
  const w = Math.max(1, br.x - bl.x)
  const h = Math.max(1, bl.y - apex.y)

  const pen = new FP.PenComponent()
  pen.beginPath()
  pen.moveTo(bl.x, bl.y)

  if (cornerRadius <= 1e-6) {
    // 尖角：直接连到顶点
    pen.lineTo(apex.x, apex.y)
    pen.lineTo(br.x, br.y)
  } else {
    const t = Math.min(1, Math.max(0, cornerRadius))
    const halfAngle = Math.atan((w / 2) / h)
    const edgeLen = Math.sqrt((w / 2) ** 2 + h ** 2)
    // 切点沿边距顶点的距离，圆角为 1 时切点到达底角
    const rAlong = t * edgeLen
    const r = rAlong * Math.tan(halfAngle)
    const d = r / Math.sin(halfAngle)
    // 圆心在角平分线（顶点正下方）
    const center = { x: apex.x, y: apex.y + d }

    // 左切点、右切点
    const uLeft = { x: (bl.x - apex.x) / edgeLen, y: (bl.y - apex.y) / edgeLen }
    const uRight = { x: (br.x - apex.x) / edgeLen, y: (br.y - apex.y) / edgeLen }
    const t1 = { x: apex.x + rAlong * uLeft.x, y: apex.y + rAlong * uLeft.y }
    const t2 = { x: apex.x + rAlong * uRight.x, y: apex.y + rAlong * uRight.y }

    pen.lineTo(t1.x, t1.y)
    const arc = arcBetween(center, r, t1, t2)
    for (const c of arc) {
      pen.bezierTo(c.control1.x, c.control1.y, c.control2.x, c.control2.y, c.end.x, c.end.y)
    }
    pen.lineTo(br.x, br.y)
  }

  // 底边 br → bl
  pen.lineTo(bl.x, bl.y)
  pen.closePath()
  return [pen]
}

updateGlyphByParams(params)

glyph.computeParamsByJoints = computeParamsByJoints
glyph.updateParamsByJoints = updateParamsByJoints
