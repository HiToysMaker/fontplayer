// 圆弧衬线部件：横的收笔衬线。宽度为类半圆下边长，高度为类半圆的高。
// 高恰好为宽度一半时是半圆，否则为上部曲线、下部水平直线的类半圆。
// 弧曲度改变上部曲线控制手柄长度（0 为自然圆弧，正增长负缩短）。
const ox = 500
const oy = 500
const cx = 500
const cy = 500

const params = {
  width: glyph.getParam('宽度'),
  height: glyph.getParam('高度'),
  arcCurvature: glyph.getParam('弧曲度'),
}

// 从 p0 到 p1 的圆弧（角度增大方向），控制手柄按 handleScale 伸缩
const arcToCurvesScaled = (center, r, p0, p1, handleScale) => {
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
    const k = (4 / 3) * Math.tan(half / 2) * handleScale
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
    arcCurvature: glyph.getParam('弧曲度'),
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
  const arcCurvature = params.arcCurvature
  const w = Math.max(1, br.x - bl.x)
  const h = Math.max(0.1, bl.y - apex.y)

  // 过 bl、br、apex 的圆：半径与圆心
  const R = (w * w + 4 * h * h) / (8 * h)
  const center = { x: apex.x, y: apex.y + R }

  const handleScale = 1 + arcCurvature * 0.5

  const pen = new FP.PenComponent()
  pen.beginPath()
  pen.moveTo(bl.x, bl.y)

  // 上部曲线：bl → br（经过 apex），手柄随弧曲度伸缩
  const arc = arcToCurvesScaled(center, R, bl, br, handleScale)
  for (const c of arc) {
    pen.bezierTo(c.control1.x, c.control1.y, c.control2.x, c.control2.y, c.end.x, c.end.y)
  }

  // 下部水平直线 br → bl
  pen.lineTo(bl.x, bl.y)
  pen.closePath()
  return [pen]
}

updateGlyphByParams(params)

glyph.computeParamsByJoints = computeParamsByJoints
glyph.updateParamsByJoints = updateParamsByJoints
