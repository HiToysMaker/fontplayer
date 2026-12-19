// 圆形部件：以一个指定半径的圆形为基准，取起点与终点的连线，
// 沿连线中垂线取凹曲度 * 半径长度的点作为拐点，构造凹/凸月牙形。
// 弧曲度用于把手柄长度在二次贝塞尔（0）基础上缩短（负）或增长（正）。
// 骨架：center（圆心，位置参考点，整体平移）、start（起点）、end（终点）、bend（拐点）、
// radiusPoint（右侧最远点，拖拽调半径）；辅助线 start→bend、bend→end、center→radiusPoint。
const ox = 500
const oy = 500
const cx = 500
const cy = 500

const params = {
  radius: glyph.getParam('半径'),
  startAngle: glyph.getParam('起点位置'),
  endAngle: glyph.getParam('终点位置'),
  concave: glyph.getParam('凹曲度'),
  arcCurvature: glyph.getParam('弧曲度'),
}

const rad = (deg) => (deg * Math.PI) / 180

// 注意：画布 y 轴朝下，这里对 y 取反，使「角度增大」对应屏幕上右→上→左→下的逆时针
const pointOnCircle = (radius, deg) => ({
  x: cx + radius * Math.cos(rad(deg)),
  y: cy - radius * Math.sin(rad(deg)),
})

// 由圆上点反解角度（0..360），与 pointOnCircle 的 y 取反约定一致
const angleOf = (p) => {
  const deg = (Math.atan2(-(p.y - cy), p.x - cx) * 180) / Math.PI
  return ((deg % 360) + 360) % 360
}

// 将圆弧（从 startDeg 到 endDeg，角度增大方向即数学正方向）转为三次贝塞尔曲线段
const arcToCurves = (center, radius, startDeg, endDeg) => {
  let a0 = ((startDeg % 360) + 360) % 360
  let a1 = ((endDeg % 360) + 360) % 360
  let sweep = a1 - a0
  if (sweep <= 0) sweep += 360
  const segments = Math.max(1, Math.ceil(sweep / 90))
  const curves = []
  for (let i = 0; i < segments; i++) {
    const s = rad(a0 + (sweep / segments) * i)
    const e = rad(a0 + (sweep / segments) * (i + 1))
    const p0 = { x: center.x + radius * Math.cos(s), y: center.y - radius * Math.sin(s) }
    const p1 = { x: center.x + radius * Math.cos(e), y: center.y - radius * Math.sin(e) }
    const half = (e - s) / 2
    const k = (4 / 3) * Math.tan(half / 2)
    const c1 = {
      x: p0.x - k * radius * Math.sin(s),
      y: p0.y - k * radius * Math.cos(s),
    }
    const c2 = {
      x: p1.x + k * radius * Math.sin(e),
      y: p1.y + k * radius * Math.cos(e),
    }
    curves.push({ start: p0, control1: c1, control2: c2, end: p1 })
  }
  return curves
}

const reverseCurves = (curves) => {
  const out = []
  for (let i = curves.length - 1; i >= 0; i--) {
    const c = curves[i]
    out.push({
      start: c.end,
      control1: c.control2,
      control2: c.control1,
      end: c.start,
    })
  }
  return out
}

const normalize = (v) => {
  const len = Math.sqrt(v.x * v.x + v.y * v.y) || 1
  return { x: v.x / len, y: v.y / len }
}

const getJointsMap = (data) => {
  const { draggingJoint, deltaX, deltaY } = data
  const jointsMap = Object.assign({}, glyph.tempData)
  const name = draggingJoint.name
  if (jointsMap[name]) {
    jointsMap[name] = {
      name,
      x: glyph.tempData[name].x + deltaX,
      y: glyph.tempData[name].y + deltaY,
    }
  }
  return jointsMap
}

glyph.onSkeletonDragStart = (data) => {
  const { draggingJoint } = data
  glyph.tempData = {}
  glyph.getJoints().map((joint) => {
    glyph.tempData[joint.name] = { name: joint.name, x: joint.x, y: joint.y }
  })
}

const range = (value, range) => Math.min(range.max, Math.max(range.min, value))

const refline = (p1, p2, type) => {
  const r = { name: `${p1.name}-${p2.name}`, start: p1.name, end: p2.name }
  if (type) r.type = type
  return r
}

const computeParamsByJoints = (jointsMap) => {
  const { start, end, bend, radiusPoint } = jointsMap

  // 半径：由右侧最远点决定；若它与起/终点重合，则以起/终点为准（避免与起终点角度冲突）
  let radiusSrc = radiusPoint || start
  if (radiusPoint && start && end) {
    const dStart = Math.hypot(radiusPoint.x - start.x, radiusPoint.y - start.y)
    const dEnd = Math.hypot(radiusPoint.x - end.x, radiusPoint.y - end.y)
    if (dStart < 1e-3 || dEnd < 1e-3) radiusSrc = start
  }
  const radius = range(
    Math.hypot(radiusSrc.x - cx, radiusSrc.y - cy),
    glyph.getParamRange('半径'),
  )
  // 起/终点位置由圆上点反解角度（y 取反），夹取 [0,360]
  const startAngle = range(angleOf(start), glyph.getParamRange('起点位置'))
  const endAngle = range(angleOf(end), glyph.getParamRange('终点位置'))

  // 凹曲度：bend 相对 mid 在 awayDir 方向上的有符号投影 / radius
  const mid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }
  const awayDir = normalize({ x: mid.x - cx, y: mid.y - cy })
  const concave = range(
    ((bend.x - mid.x) * awayDir.x + (bend.y - mid.y) * awayDir.y) / radius,
    glyph.getParamRange('凹曲度'),
  )

  return {
    radius,
    startAngle,
    endAngle,
    concave,
    arcCurvature: glyph.getParam('弧曲度'),
  }
}

const setParamsFromParams = (p) => {
  glyph.setParam('半径', p.radius)
  glyph.setParam('起点位置', p.startAngle)
  glyph.setParam('终点位置', p.endAngle)
  glyph.setParam('凹曲度', p.concave)
}

glyph.onSkeletonDrag = (data) => {
  if (!glyph.tempData) return
  glyph.clear()
  const p = computeParamsByJoints(getJointsMap(data))
  updateGlyphByParams(p)
}

glyph.onSkeletonDragEnd = (data) => {
  if (!glyph.tempData) return
  glyph.clear()
  const p = computeParamsByJoints(getJointsMap(data))
  updateGlyphByParams(p)
  setParamsFromParams(p)
  glyph.tempData = null
}

const updateGlyphByParams = (p) => {
  const { radius, startAngle, endAngle, concave } = p

  // 圆心：位置参考点（首个关节，用于整体平移）
  const center = new FP.Joint('center', { x: cx, y: cy })
  const start = new FP.Joint('start', pointOnCircle(radius, startAngle))
  const end = new FP.Joint('end', pointOnCircle(radius, endAngle))
  // 右侧最远点（角度 0°），拖拽改变半径
  const radiusPoint = new FP.Joint('radiusPoint', pointOnCircle(radius, 0))

  const mid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }
  const awayDir = normalize({ x: mid.x - cx, y: mid.y - cy })
  const bend = new FP.Joint('bend', {
    x: mid.x + concave * radius * awayDir.x,
    y: mid.y + concave * radius * awayDir.y,
  })

  glyph.addJoint(center)
  glyph.addJoint(start)
  glyph.addJoint(end)
  glyph.addJoint(bend)
  glyph.addJoint(radiusPoint)

  const skeleton = {
    center,
    start,
    end,
    bend,
    radiusPoint,
  }

  glyph.addRefLine(refline(start, bend))
  glyph.addRefLine(refline(bend, end))
  glyph.addRefLine(refline(center, radiusPoint))

  const components = getComponents(skeleton)
  for (const c of components) {
    glyph.addComponent(c)
  }

  glyph.getSkeleton = () => skeleton
  glyph.getComponentsBySkeleton = (s) => getComponents(s)
}

const getComponents = (skeleton) => {
  const { start, end, bend } = skeleton
  const { arcCurvature } = params

  const p0 = start
  const p1 = end

  // 弧段所需的半径与角度由骨架反解（start/end 落在圆上，distance(start, center) 即半径）
  const radius = Math.hypot(p0.x - cx, p0.y - cy)
  const startAngle = angleOf(p0)
  const endAngle = angleOf(p1)

  const pen = new FP.PenComponent()
  pen.beginPath()
  pen.moveTo(p0.x, p0.y)

  // 起点 → 终点：二次贝塞尔（弧曲度为 0）或三次贝塞尔（手柄随弧曲度伸缩）
  // 起终点重合（mod 360）时弦退化为一个点，跳过，避免凹曲度产生尖刺
  const chordLength = Math.hypot(p1.x - p0.x, p1.y - p0.y)
  if (chordLength > 1e-6) {
    const handleScale = 1 + arcCurvature * 0.5
    if (Math.abs(arcCurvature) < 1e-6) {
      pen.quadraticBezierTo(bend.x, bend.y, p1.x, p1.y)
    } else {
      const c1 = {
        x: p0.x + (2 / 3) * handleScale * (bend.x - p0.x),
        y: p0.y + (2 / 3) * handleScale * (bend.y - p0.y),
      }
      const c2 = {
        x: p1.x + (2 / 3) * handleScale * (bend.x - p1.x),
        y: p1.y + (2 / 3) * handleScale * (bend.y - p1.y),
      }
      pen.bezierTo(c1.x, c1.y, c2.x, c2.y, p1.x, p1.y)
    }
  }

  // 终点 → 起点：沿圆（反向弧）回到起点，闭合月牙
  const arcCurves = reverseCurves(arcToCurves({ x: cx, y: cy }, radius, startAngle, endAngle))
  for (const c of arcCurves) {
    pen.bezierTo(c.control1.x, c.control1.y, c.control2.x, c.control2.y, c.end.x, c.end.y)
  }

  pen.closePath()
  return [pen]
}

updateGlyphByParams(params)
