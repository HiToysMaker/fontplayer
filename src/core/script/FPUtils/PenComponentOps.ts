import { PenComponent } from "../PenComponent";
import { paper } from '@/core/utils/paperGlobal'
import { genUUID } from '@/utils/uuid'
import type { IContour } from '@/core/font/types'
import { PathType } from '@/core/font/types'

/**
 * 关键帧关节数据：可以是 Joint 实例数组或 key-value 对象
 */
type JointData = { name: string; x: number; y: number }

/**
 * 关键帧接口
 * 每个关键帧包含一组参数值、一个钢笔组件和可选的关节数组
 */
interface IKeyframe {
	paramPairs: Array<{ name: string, value: number }>;
	component?: PenComponent;
	/** 关节数据，支持 Joint 实例数组或 { name: Joint } 对象两种形式 */
	joints?: Array<{ name: string; x: number; y: number }> | Record<string, { name: string; x: number; y: number }>;
}

/**
 * interpolateFromKeyframes 的返回值
 */
interface IInterpolationResult {
	component?: PenComponent;
	joints: Array<JointData>;
}

/**
 * 将 joints 统一规范化为数组形式
 * 支持 Joint 实例数组和 { name: Joint } 对象两种输入
 */
const normalizeJoints = (
	joints: IKeyframe['joints'],
): Array<JointData> | null => {
	if (!joints) return null

	// 数组形式：直接提取坐标
	if (Array.isArray(joints)) {
		return joints.map((j) => ({
			name: j.name,
			x: j.x,
			y: j.y,
		}))
	}

	// 对象形式：按插入顺序转为数组
	if (typeof joints === 'object') {
		return Object.values(joints).map((j: any) => ({
			name: j.name,
			x: j.x,
			y: j.y,
		}))
	}

	return null
}

/**
 * 根据参数值在关键帧之间进行线性插值，返回插值后的钢笔组件和关节数组
 *
 * 算法说明：
 * - 使用主参数（paramPairs 中的第一个参数）作为插值轴
 * - 在主参数轴上查找目标值两侧的关键帧
 * - 对两个关键帧组件中每个点的 x、y 坐标进行线性插值（lerp）
 * - 若关键帧提供了 joints，同样对关节坐标进行线性插值
 * - 若目标值超出关键帧范围，则 clamp 到最近的关键帧
 * - 若目标值精确匹配某个关键帧的参数值，则返回该关键帧的克隆
 *
 * 使用示例（参见 public/templates/private/icons/可变换脸型.js）：
 * ```js
 * const keyframes = [
 *   {
 *     component: pen1,
 *     joints: skeleton,
 *     paramPairs: [{ name: 'degree', value: 0 }],
 *   },
 *   {
 *     component: pen2,
 *     joints: [p0_45, p01_45, ...],
 *     paramPairs: [{ name: 'degree', value: 45 }],
 *   },
 * ]
 * const { component: pen, joints: newSkeleton } = FP.interpolateFromKeyframes(
 *   keyframes,
 *   [{ name: 'degree', value: degree }],
 * )
 * ```
 *
 * @param keyframes - 关键帧数组，每个关键帧包含参数值、钢笔组件和可选的关节数据
 * @param paramPairs - 目标参数值对，主插值轴为第一个参数
 * @returns 包含插值后组件和关节数组的结果对象，若关键帧为空则返回 null
 */
const interpolateFromKeyframes = (
	keyframes: Array<IKeyframe>,
	paramPairs: Array<{ name: string, value: number }>,
): IInterpolationResult | null => {
	// 边界检查：关键帧为空
	if (!keyframes || keyframes.length === 0) {
		if (import.meta.env.DEV) {
			console.warn('[interpolateFromKeyframes] No keyframes provided, returning null')
		}
		return null
	}

	// 单个关键帧：直接克隆返回
	if (keyframes.length === 1) {
		const kf = keyframes[0]
		let comp: PenComponent | undefined = undefined
		if (kf.component) {
			comp = new PenComponent()
			comp.setData(kf.component.getData())
		}
		const joints = normalizeJoints(kf.joints) || []
		return { component: comp, joints }
	}

	// 无目标参数：返回第一个关键帧的克隆
	if (!paramPairs || paramPairs.length === 0) {
		if (import.meta.env.DEV) {
			console.warn('[interpolateFromKeyframes] No paramPairs provided, returning first keyframe')
		}
		const kf = keyframes[0]
		let comp: PenComponent | undefined = undefined
		if (kf.component) {
			comp = new PenComponent()
			comp.setData(kf.component.getData())
		}
		const joints = normalizeJoints(kf.joints) || []
		return { component: comp, joints }
	}

	// 判断关键帧中可插值的数据类型
	const hasComponents = keyframes.every(kf => kf.component != null)
	const hasJoints = keyframes.some(kf => kf.joints != null)

	if (!hasComponents && !hasJoints) {
		if (import.meta.env.DEV) {
			console.warn('[interpolateFromKeyframes] No components or joints found in keyframes')
		}
		return null
	}

	// 验证所有关键帧组件具有相同的点结构（仅在有关键帧包含组件时）
	let pointCount = 0
	if (hasComponents) {
		pointCount = keyframes[0].component!.points.length
		for (let i = 1; i < keyframes.length; i++) {
			if (keyframes[i].component!.points.length !== pointCount) {
				if (import.meta.env.DEV) {
					console.error(
						`[interpolateFromKeyframes] Keyframe point count mismatch: ` +
						`keyframe[0] has ${pointCount} points, keyframe[${i}] has ${keyframes[i].component!.points.length} points`,
					)
				}
				return null
			}
		}
	}

	// 使用主参数（paramPairs 中的第一个参数）作为插值轴
	const primaryParam = paramPairs[0]
	const primaryName = primaryParam.name
	const targetValue = primaryParam.value

	// 为每个关键帧提取主参数值
	const sortedKeyframes = keyframes.map((kf) => {
		const param = kf.paramPairs.find((p) => p.name === primaryName)
		return {
			keyframe: kf,
			primaryValue: param ? param.value : 0,
		}
	})

	// 按主参数值升序排序
	sortedKeyframes.sort((a, b) => a.primaryValue - b.primaryValue)

	// 查找目标值所在区间的两个关键帧（支持外推）
	const lastIdx = sortedKeyframes.length - 1
	let lowKf = sortedKeyframes[0]
	let highKf = sortedKeyframes[lastIdx]

	if (targetValue <= sortedKeyframes[0].primaryValue) {
		// 外推：目标值在最小关键帧左侧，用前两个关键帧的趋势向外延伸
		lowKf = sortedKeyframes[0]
		highKf = sortedKeyframes.length > 1 ? sortedKeyframes[1] : sortedKeyframes[0]
	} else if (targetValue >= sortedKeyframes[lastIdx].primaryValue) {
		// 外推：目标值在最大关键帧右侧，用最后两个关键帧的趋势向外延伸
		lowKf = sortedKeyframes.length > 1 ? sortedKeyframes[lastIdx - 1] : sortedKeyframes[lastIdx]
		highKf = sortedKeyframes[lastIdx]
	} else {
		// 内插：在关键帧范围内，查找所在区间
		for (let i = 0; i < sortedKeyframes.length - 1; i++) {
			if (
				targetValue >= sortedKeyframes[i].primaryValue &&
				targetValue <= sortedKeyframes[i + 1].primaryValue
			) {
				lowKf = sortedKeyframes[i]
				highKf = sortedKeyframes[i + 1]
				break
			}
		}
	}

	// 计算插值权重 t（允许超出 [0, 1] 范围以支持外推）
	const range = highKf.primaryValue - lowKf.primaryValue
	const t = range === 0 ? 0 : (targetValue - lowKf.primaryValue) / range

	if (import.meta.env.DEV) {
		const mode = t < 0 ? 'extrapolate-left' : t > 1 ? 'extrapolate-right' : 'interpolate'
		console.log(
			`[interpolateFromKeyframes] ${mode} '${primaryName}': ` +
			`low=${lowKf.primaryValue}, high=${highKf.primaryValue}, target=${targetValue}, t=${t.toFixed(4)}`,
		)
	}

	// --- 组件点插值 ---

	let resultComp: PenComponent | undefined = undefined

	if (hasComponents) {
		// 基于 low 关键帧克隆创建结果组件
		resultComp = new PenComponent()
		resultComp.setData(lowKf.keyframe.component!.getData())

		// 对每个点进行线性插值：result = low + (high - low) * t
		const lowPoints = lowKf.keyframe.component!.points
		const highPoints = highKf.keyframe.component!.points

		for (let i = 0; i < pointCount; i++) {
			const lp = lowPoints[i]
			const hp = highPoints[i]
			resultComp.points[i] = {
				...resultComp.points[i],
				x: lp.x + (hp.x - lp.x) * t,
				y: lp.y + (hp.y - lp.y) * t,
			}
		}

		// 清除计算缓存（contour、preview 等将在后续渲染管线中重新计算）
		resultComp.contour = []
		resultComp.preview = []
	}

	// --- 关节插值 ---

	const lowJoints = normalizeJoints(lowKf.keyframe.joints)
	const highJoints = normalizeJoints(highKf.keyframe.joints)
	let resultJoints: Array<JointData> = []

	if (lowJoints && highJoints && lowJoints.length === highJoints.length) {
		resultJoints = lowJoints.map((lowJoint, i) => {
			const highJoint = highJoints[i]
			return {
				name: lowJoint.name,
				x: lowJoint.x + (highJoint.x - lowJoint.x) * t,
				y: lowJoint.y + (highJoint.y - lowJoint.y) * t,
			}
		})

		if (import.meta.env.DEV) {
			console.log(
				`[interpolateFromKeyframes] Joints interpolated: ${resultJoints.length} joints`,
			)
		}
	} else if (lowJoints || highJoints) {
		// 只有一个关键帧提供了 joints，或关节数量不一致
		if (import.meta.env.DEV) {
			console.warn(
				'[interpolateFromKeyframes] Joints mismatch between keyframes: ' +
				`low has ${lowJoints?.length ?? 0}, high has ${highJoints?.length ?? 0}. ` +
				'Returning joints from the closer keyframe.',
			)
		}
		// 返回更接近目标值的关键帧的关节
		resultJoints = t < 0.5 ? (lowJoints || []) : (highJoints || [])
	} else {
		// 两个关键帧都没有提供 joints
		resultJoints = []
	}

	return { component: resultComp, joints: resultJoints }
}

// ==================== 工具函数：PenComponent ↔ Contour ↔ Paper.Path ====================

/**
 * 将 PenComponent 的点数组转换为轮廓（IContour）
 * PenComponent 点格式：[anchor0, ctrl1, ctrl2, anchor1, ctrl1, ctrl2, ...]
 * 与 genPenContour 算法一致：每 3 个点组成一段三次贝塞尔曲线
 */
const penPointsToContour = (points: Array<{ x: number; y: number }>): IContour => {
	const contour: IContour = []
	for (let i = 0; i < points.length - 1; i += 3) {
		if (i + 3 >= points.length) break
		contour.push({
			type: PathType.CUBIC_BEZIER as const,
			start:  { x: points[i].x,     y: points[i].y },
			end:    { x: points[i + 3].x, y: points[i + 3].y },
			control1: { x: points[i + 1].x, y: points[i + 1].y },
			control2: { x: points[i + 2].x, y: points[i + 2].y },
		})
	}
	return contour
}

/**
 * 将轮廓转换为 Paper.js Path
 */
const contourToPaperPath = (contour: IContour): paper.Path => {
	const path = new paper.Path()
	if (contour.length === 0) return path

	const seg0 = contour[0]
	path.moveTo(new paper.Point(seg0.start.x, seg0.start.y))
	let lastX = seg0.start.x
	let lastY = seg0.start.y

	for (const segment of contour) {
		if (segment.type === PathType.LINE) {
			path.lineTo(new paper.Point(segment.end.x, segment.end.y))
			lastX = segment.end.x
			lastY = segment.end.y
		} else if (segment.type === PathType.CUBIC_BEZIER) {
			path.cubicCurveTo(
				new paper.Point(segment.control1.x, segment.control1.y),
				new paper.Point(segment.control2.x, segment.control2.y),
				new paper.Point(segment.end.x, segment.end.y),
			)
			lastX = segment.end.x
			lastY = segment.end.y
		} else if (segment.type === PathType.QUADRATIC_BEZIER) {
			const startPt = new paper.Point(lastX, lastY)
			const control = new paper.Point(segment.control.x, segment.control.y)
			const endPt = new paper.Point(segment.end.x, segment.end.y)
			const c1 = startPt.multiply(1 / 3).add(control.multiply(2 / 3))
			const c2 = endPt.multiply(1 / 3).add(control.multiply(2 / 3))
			path.cubicCurveTo(c1, c2, endPt)
			lastX = segment.end.x
			lastY = segment.end.y
		}
	}

	path.closePath()
	return path
}

/**
 * 将 Paper.js Path 转换为轮廓（IContour）
 */
const paperPathToContour = (path: paper.Path): IContour => {
	const contour: IContour = []
	if (!path.curves || path.curves.length === 0) return contour

	for (const curve of path.curves) {
		const p0 = curve.point1
		const p1 = p0.add(curve.handle1)
		const p2 = curve.point2.add(curve.handle2)
		const p3 = curve.point2

		contour.push({
			type: PathType.CUBIC_BEZIER as const,
			start: { x: p0.x, y: p0.y },
			control1: { x: p1.x, y: p1.y },
			control2: { x: p2.x, y: p2.y },
			end: { x: p3.x, y: p3.y },
		})
	}

	return contour
}

/**
 * 将轮廓转换回 PenComponent 的点数组
 * 轮廓格式：[{start, control1, control2, end}, ...]
 * 输出格式：[anchor0, ctrl1_0, ctrl2_0, anchor1, ctrl1_1, ctrl2_1, ...]
 * 对于闭合路径，最后一个 anchor 等于第一个 anchor
 */
const contourToPenPoints = (
	contour: IContour,
): Array<{ uuid: string; type: string; x: number; y: number; origin: string | null }> => {
	const points: Array<{ uuid: string; type: string; x: number; y: number; origin: string | null }> = []

	if (contour.length === 0) return points

	// 第一个锚点
	const firstAnchorUuid = genUUID()
	points.push({
		uuid: firstAnchorUuid,
		type: 'anchor',
		x: contour[0].start.x,
		y: contour[0].start.y,
		origin: null,
	})

	for (let i = 0; i < contour.length; i++) {
		const seg = contour[i]
		const anchorUuid = genUUID()

		// control1 — origin 指向前一个锚点
		points.push({
			uuid: genUUID(),
			type: 'control',
			x: ('control1' in seg ? seg.control1.x : seg.start.x),
			y: ('control1' in seg ? seg.control1.y : seg.start.y),
			origin: points[points.length - 1].uuid,
		})

		// control2 — origin 指向当前段的目标锚点
		points.push({
			uuid: genUUID(),
			type: 'control',
			x: ('control2' in seg ? seg.control2.x : seg.end.x),
			y: ('control2' in seg ? seg.control2.y : seg.end.y),
			origin: anchorUuid,
		})

		// 锚点
		points.push({
			uuid: anchorUuid,
			type: 'anchor',
			x: seg.end.x,
			y: seg.end.y,
			origin: null,
		})
	}

	// 闭合路径末尾保留锚点+controls，确保 penPointsToContour 能生成闭合段贝塞尔曲线
	// 之前 pop 掉最后 3 点导致 Paper.js 布尔运算输入丢失最后一段曲线

	return points
}

/**
 * 将 PenComponent 转换为 Paper.js Path
 */
const penComponentToPaperPath = (pen: PenComponent): paper.Path => {
	const contour = penPointsToContour(pen.points)
	return contourToPaperPath(contour)
}

/**
 * 将 Paper.js 布尔运算结果转换为新的 PenComponent
 * 若结果为 CompoundPath，取面积最大的子路径
 */
const paperResultToPenComponent = (result: paper.PathItem): PenComponent | null => {
	if (!result || (result as any).isEmpty?.()) return null

	// 处理 CompoundPath：找到面积最大的子路径
	const children = (result as any).children
	let bestPath: paper.Path | null = null
	let maxArea = -Infinity

	if (children && children.length > 0) {
		for (const child of children) {
			if (child instanceof paper.Path && child.curves && child.curves.length > 0) {
				const area = Math.abs((child as any).area ?? 0)
				if (area > maxArea) {
					maxArea = area
					bestPath = child
				}
			}
		}
	} else if (result instanceof paper.Path && result.curves && result.curves.length > 0) {
		bestPath = result
	}

	if (!bestPath || bestPath.curves.length === 0) return null

	const contour = paperPathToContour(bestPath)
	const points = contourToPenPoints(contour)

	if (points.length < 4) return null

	const comp = new PenComponent()
	comp.points = points
	comp.isClosed = true
	// 清除计算缓存
	comp.contour = []
	comp.preview = []

	return comp
}

/**
 * 将 Paper.js 布尔运算结果转换为 PenComponent 数组
 * CompoundPath 的每个子路径各自为一个 PenComponent（如圆环的外圆+内孔）
 */
const paperResultToPenComponents = (result: paper.PathItem): PenComponent[] => {
	if (!result || (result as any).isEmpty?.()) return []

	const children = (result as any).children
	const paths: paper.Path[] = []

	if (children && children.length > 0) {
		for (const child of children) {
			if (child instanceof paper.Path && child.curves && child.curves.length > 0) {
				paths.push(child)
			}
		}
	} else if (result instanceof paper.Path && result.curves && result.curves.length > 0) {
		paths.push(result)
	}

	const components: PenComponent[] = []
	for (const path of paths) {
		const contour = paperPathToContour(path)
		const points = contourToPenPoints(contour)
		if (points.length >= 4) {
			const comp = new PenComponent()
			comp.points = points
			comp.isClosed = true
			comp.contour = []
			comp.preview = []
			components.push(comp)
		}
	}

	return components
}

/**
 * 布尔运算通用执行函数
 */
const executeBooleanOp = (
	pen1: PenComponent,
	pen2: PenComponent,
	operation: 'unite' | 'intersect' | 'subtract',
): PenComponent | null => {
	if (!pen1 || !pen1.points || pen1.points.length < 4) {
		if (import.meta.env.DEV) {
			console.warn(`[PenComponentOps] ${operation}: pen1 has insufficient points`)
		}
		return null
	}
	if (!pen2 || !pen2.points || pen2.points.length < 4) {
		if (import.meta.env.DEV) {
			console.warn(`[PenComponentOps] ${operation}: pen2 has insufficient points`)
		}
		return null
	}

	try {
		const path1 = penComponentToPaperPath(pen1)
		const path2 = penComponentToPaperPath(pen2)

		let result: paper.PathItem
		if (operation === 'unite') {
			result = path1.unite(path2) as paper.PathItem
		} else if (operation === 'intersect') {
			result = path1.intersect(path2) as paper.PathItem
		} else {
			result = path1.subtract(path2) as paper.PathItem
		}

		// 诊断：打印 Paper.js 布尔运算结果的所有曲线
		if (import.meta.env.DEV) {
			const children = (result as any).children
			const paths: paper.Path[] = (children && children.length > 0)
				? children.filter((c: any) => c instanceof paper.Path)
				: (result instanceof paper.Path ? [result] : [])
			for (let pi = 0; pi < paths.length; pi++) {
				const p = paths[pi]
				const curves = p.curves || []
				console.log(
					`[PenComponentOps] ${operation} result path[${pi}]: ` +
					`curves=${curves.length}, closed=${p.closed}, area=${Math.abs((p as any).area ?? 0).toFixed(1)}`
				)
				for (let ci = 0; ci < curves.length; ci++) {
					const c = curves[ci]
					const h1len = Math.sqrt(c.handle1.x ** 2 + c.handle1.y ** 2).toFixed(2)
					const h2len = Math.sqrt(c.handle2.x ** 2 + c.handle2.y ** 2).toFixed(2)
					const isLinear = h1len === '0.00' && h2len === '0.00'
					console.log(
						`  curve[${ci}]: ` +
						`p0=(${c.point1.x.toFixed(1)},${c.point1.y.toFixed(1)}) ` +
						`→ p3=(${c.point2.x.toFixed(1)},${c.point2.y.toFixed(1)}) ` +
						`h1len=${h1len} h2len=${h2len}${isLinear ? ' LINEAR' : ''}`
					)
				}
			}
		}

		// 清理临时 paper 路径
		path1.remove()
		path2.remove()

		const penResult = paperResultToPenComponent(result)

		// 清理结果 paper 路径
		if (result) result.remove()

		if (!penResult) {
			if (import.meta.env.DEV) {
				console.warn(`[PenComponentOps] ${operation}: boolean operation produced empty result`)
			}
			return null
		}

		if (import.meta.env.DEV) {
			console.log(
				`[PenComponentOps] ${operation}: pen1(${pen1.points.length}pts) + pen2(${pen2.points.length}pts) → result(${penResult.points.length}pts)`,
			)
		}

		return penResult
	} catch (e) {
		if (import.meta.env.DEV) {
			console.error(`[PenComponentOps] ${operation} failed:`, e)
		}
		return null
	}
}

// ==================== 公开方法 ====================

/**
 * 对钢笔组件进行旋转变换
 * 围绕指定中心点旋转给定的角度（单位为度，360°制），返回旋转后的新组件
 *
 * @param pen - 要旋转的钢笔组件
 * @param angle - 旋转角度（度），正值顺时针旋转
 * @param center - 旋转中心点
 * @returns 旋转后的新 PenComponent
 */
const rotatePenComponent = (
	pen: PenComponent,
	angle: number,
	center: { x: number; y: number },
): PenComponent => {
	const comp = new PenComponent()
	comp.setData(pen.getData())

	const angleRad = (angle * Math.PI) / 180
	const cosA = Math.cos(angleRad)
	const sinA = Math.sin(angleRad)

	for (let i = 0; i < comp.points.length; i++) {
		const dx = comp.points[i].x - center.x
		const dy = comp.points[i].y - center.y
		comp.points[i] = {
			...comp.points[i],
			x: center.x + dx * cosA - dy * sinA,
			y: center.y + dx * sinA + dy * cosA,
		}
	}

	// 清除计算缓存
	comp.contour = []
	comp.preview = []

	if (import.meta.env.DEV) {
		console.log(
			`[PenComponentOps] rotate: angle=${angle}°, center=(${center.x},${center.y}), points=${comp.points.length}`,
		)
	}

	return comp
}

/**
 * 布尔差集运算：pen1 - pen2
 * 从 pen1 中减去 pen2 的区域，返回结果中面积最大的部分
 *
 * @param pen1 - 被减钢笔组件
 * @param pen2 - 减去区域钢笔组件
 * @returns 差集运算后的新 PenComponent，结果为空时返回 null
 */
const subtractOp = (pen1: PenComponent, pen2: PenComponent): PenComponent | null => {
	return executeBooleanOp(pen1, pen2, 'subtract')
}

/**
 * 布尔交集运算：pen1 ∩ pen2
 * 取 pen1 和 pen2 重叠的区域
 *
 * @param pen1 - 第一个钢笔组件
 * @param pen2 - 第二个钢笔组件
 * @returns 交集运算后的新 PenComponent，结果为空时返回 null
 */
const intersectOp = (pen1: PenComponent, pen2: PenComponent): PenComponent | null => {
	return executeBooleanOp(pen1, pen2, 'intersect')
}

/**
 * 布尔并集运算：pen1 ∪ pen2
 * 合并 pen1 和 pen2 的区域
 *
 * @param pen1 - 第一个钢笔组件
 * @param pen2 - 第二个钢笔组件
 * @returns 并集运算后的新 PenComponent，结果为空时返回 null
 */
const unionOp = (pen1: PenComponent, pen2: PenComponent): PenComponent | null => {
	return executeBooleanOp(pen1, pen2, 'unite')
}

/**
 * 布尔差集运算（全部轮廓）：pen1 - pen2
 * 与 subtractOp 不同，CompoundPath 的每个子路径各自返回一个 PenComponent
 * 用于圆环等场景（外圆+内孔 → 两个 PenComponent）
 */
const subtractOpAll = (pen1: PenComponent, pen2: PenComponent): PenComponent[] => {
	return executeBooleanOpAll(pen1, pen2, 'subtract')
}

const executeBooleanOpAll = (
	pen1: PenComponent,
	pen2: PenComponent,
	operation: 'unite' | 'intersect' | 'subtract',
): PenComponent[] => {
	if (!pen1 || !pen1.points || pen1.points.length < 4) return []
	if (!pen2 || !pen2.points || pen2.points.length < 4) return []

	try {
		const path1 = penComponentToPaperPath(pen1)
		const path2 = penComponentToPaperPath(pen2)

		let result: paper.PathItem
		if (operation === 'unite') {
			result = path1.unite(path2) as paper.PathItem
		} else if (operation === 'intersect') {
			result = path1.intersect(path2) as paper.PathItem
		} else {
			result = path1.subtract(path2) as paper.PathItem
		}

		path1.remove()
		path2.remove()

		const components = paperResultToPenComponents(result)

		if (result) result.remove()

		return components
	} catch (e) {
		if (import.meta.env.DEV) {
			console.error(`[PenComponentOps] ${operation}All failed:`, e)
		}
		return []
	}
}

/**
 * 对骨架（关节数组）进行旋转变换
 * 围绕指定中心点旋转给定角度（度，360°制），返回旋转后的新关节数组
 *
 * @param skeleton - 关节数组，每项包含 name、x、y
 * @param angle - 旋转角度（度），正值顺时针旋转
 * @param center - 旋转中心点
 * @returns 旋转后的新关节数组
 */
const rotateSkeleton = (
	skeleton: Array<{ name: string; x: number; y: number }>,
	angle: number,
	center: { x: number; y: number },
): Array<{ name: string; x: number; y: number }> => {
	const angleRad = (angle * Math.PI) / 180
	const cosA = Math.cos(angleRad)
	const sinA = Math.sin(angleRad)

	const result = skeleton.map((joint) => {
		const dx = joint.x - center.x
		const dy = joint.y - center.y
		return {
			name: joint.name,
			x: center.x + dx * cosA - dy * sinA,
			y: center.y + dx * sinA + dy * cosA,
		}
	})

	if (import.meta.env.DEV) {
		console.log(
			`[PenComponentOps] rotateSkeleton: angle=${angle}°, center=(${center.x},${center.y}), joints=${result.length}`,
		)
	}

	return result
}

/**
 * 对钢笔组件进行镜像翻转（相对于由两点定义的直线）
 * 返回翻转后的新 PenComponent，不清除原组件数据
 *
 * @param pen - 要翻转的钢笔组件
 * @param p1 - 直线上的第一个点
 * @param p2 - 直线上的第二个点
 * @returns 翻转后的新 PenComponent
 */
const flipPenComponent = (
	pen: PenComponent,
	p1: { x: number; y: number },
	p2: { x: number; y: number },
): PenComponent => {
	const comp = new PenComponent()
	comp.setData(pen.getData())

	const dx = p2.x - p1.x
	const dy = p2.y - p1.y
	const len2 = dx * dx + dy * dy

	// 退化线段退化为关于 p1 点对称
	if (len2 < 1e-10) {
		for (let i = 0; i < comp.points.length; i++) {
			comp.points[i] = {
				...comp.points[i],
				x: 2 * p1.x - comp.points[i].x,
				y: 2 * p1.y - comp.points[i].y,
			}
		}
	} else {
		for (let i = 0; i < comp.points.length; i++) {
			const px = comp.points[i].x
			const py = comp.points[i].y
			// 投影参数 t = ((P-p1)·d) / len²
			const t = ((px - p1.x) * dx + (py - p1.y) * dy) / len2
			// 垂足坐标
			const fx = p1.x + t * dx
			const fy = p1.y + t * dy
			// 镜像点 = 2*垂足 - P
			comp.points[i] = {
				...comp.points[i],
				x: 2 * fx - px,
				y: 2 * fy - py,
			}
		}
	}

	// 清除计算缓存
	comp.contour = []
	comp.preview = []

	if (import.meta.env.DEV) {
		console.log(
			`[PenComponentOps] flip: line=(${p1.x},${p1.y})→(${p2.x},${p2.y}), points=${comp.points.length}`,
		)
	}

	return comp
}

/**
 * 对钢笔组件闭合轮廓的尖锐拐角做圆角平滑。
 * 采样轮廓为折线，转角超过阈值的顶点用二次贝塞尔替换，控制点取原顶点（两切边延长线交点）。
 * radius 为圆角半径（会按相邻边长度自动夹取，保证不重叠）。
 */
const roundCorners = (pen: PenComponent, radius: number): PenComponent => {
	if (!pen || !pen.points || pen.points.length < 4 || radius <= 0) return pen

	try {
		const path = penComponentToPaperPath(pen)
		path.flatten(0.8)
		const pts: Array<{ x: number; y: number }> = []
		for (let i = 0; i < path.segments.length; i++) {
			const s = path.segments[i]
			pts.push({ x: s.point.x, y: s.point.y })
		}
		path.remove()

		if (pts.length < 3) return pen
		const first = pts[0]
		const last = pts[pts.length - 1]
		if (Math.hypot(first.x - last.x, first.y - last.y) < 1e-6) pts.pop()
		if (pts.length < 3) return pen

		const roundedPoints = roundPolylineCorners(pts, radius)
		if (!roundedPoints || roundedPoints.length < 4) return pen

		const comp = new PenComponent()
		comp.points = roundedPoints
		comp.isClosed = true
		comp.contour = []
		comp.preview = []
		return comp
	} catch (e) {
		if (import.meta.env.DEV) {
			console.warn('[PenComponentOps] roundCorners failed:', e)
		}
		return pen
	}
}

const roundPolylineCorners = (
	pts: Array<{ x: number; y: number }>,
	radius: number,
	junctionPoints?: Array<{ x: number; y: number }>,
): Array<{ uuid: string; type: string; x: number; y: number; origin: string | null }> => {
	const n = pts.length
	const norm = (v: { x: number; y: number }) => {
		const l = Math.hypot(v.x, v.y) || 1
		return { x: v.x / l, y: v.y / l }
	}
	const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y)
	const dot = (a: { x: number; y: number }, b: { x: number; y: number }) => a.x * b.x + a.y * b.y
	const sub = (a: { x: number; y: number }, b: { x: number; y: number }) => ({ x: a.x - b.x, y: a.y - b.y })
	const add = (a: { x: number; y: number }, b: { x: number; y: number }) => ({ x: a.x + b.x, y: a.y + b.y })
	const mul = (a: { x: number; y: number }, s: number) => ({ x: a.x * s, y: a.y * s })

	const dIn: Array<{ x: number; y: number }> = new Array(n)
	const dOut: Array<{ x: number; y: number }> = new Array(n)
	const turnDeg: number[] = new Array(n)

	// 第一遍：算每个顶点的入/出方向与转角（0°=直线，90°=直角）
	for (let i = 0; i < n; i++) {
		const prev = pts[(i - 1 + n) % n]
		const cur = pts[i]
		const next = pts[(i + 1) % n]
		const di = norm(sub(prev, cur))
		const dout = norm(sub(next, cur))
		dIn[i] = di
		dOut[i] = dout
		const cosA = dot(di, dout)
		turnDeg[i] = Math.acos(Math.max(-1, Math.min(1, -cosA))) * (180 / Math.PI)
	}

	// 识别「真实拐角」：转角 > 30°（圆弧上的 flatten 密点转角 <1°，不会误判）
	const isCorner = turnDeg.map((t) => t > 30)

	// 第二遍：对每个拐角，求其到前后相邻「真实拐角」的折线长度，用于半径夹取
	// （这样半径不会被 flatten 出来的短小段夹到接近 0，从而漏掉接缝圆角）
	const distToPrevCorner: number[] = new Array(n).fill(0)
	const distToNextCorner: number[] = new Array(n).fill(0)
	for (let i = 0; i < n; i++) {
		if (!isCorner[i]) continue
		let d = 0
		let j = i
		for (let s = 0; s < n; s++) {
			const prev = (j - 1 + n) % n
			d += dist(pts[prev], pts[j])
			if (isCorner[prev]) break
			j = prev
		}
		distToPrevCorner[i] = d
		d = 0
		j = i
		for (let s = 0; s < n; s++) {
			const next = (j + 1) % n
			d += dist(pts[j], pts[next])
			if (isCorner[next]) break
			j = next
		}
		distToNextCorner[i] = d
	}

	// 沿折线走，返回「累计转角」未超过阈值 maxTurn 的最大距离。
	// 曲线边（如月牙弧）切点走太远会越过曲线转折，与边切线方向失配产生毛刺；用此距离限制半径。
	const maxRadiusAlongEdge = (startIdx: number, step: number): number => {
		let acc = 0
		let j = startIdx
		let cumTurn = 0
		let prevDir: { x: number; y: number } | null = null
		for (let s = 0; s < n; s++) {
			const k = (j + step + n) % n
			const d = dist(pts[k], pts[j])
			if (d < 1e-9) break
			const dir = { x: (pts[k].x - pts[j].x) / d, y: (pts[k].y - pts[j].y) / d }
			if (prevDir) {
				const dotp = dir.x * prevDir.x + dir.y * prevDir.y
				const a = Math.acos(Math.max(-1, Math.min(1, dotp)))
				cumTurn += a
				if (cumTurn > Math.PI / 6) return acc // 累计转角 > 30°
			}
			prevDir = dir
			acc += d
			j = k
			if (j === startIdx) break
		}
		return acc
	}

	const rounded: boolean[] = new Array(n)
	const rArr: number[] = new Array(n)
	// 交点容差：并集后拐角可能与真实交点有少量偏移
	const junctionTol = 6
	for (let i = 0; i < n; i++) {
		if (!isCorner[i]) {
			rounded[i] = false
			continue
		}
		// 若指定了交点集，则只圆角「靠近交点」的拐角，保护部件自身的顶点（如月牙尖）
		if (junctionPoints && junctionPoints.length) {
			const p = pts[i]
			const near = junctionPoints.some((j) => Math.hypot(p.x - j.x, p.y - j.y) < junctionTol)
			if (!near) {
				rounded[i] = false
				continue
			}
		}
		const edgeLimit = Math.min(distToPrevCorner[i] * 0.49, distToNextCorner[i] * 0.49)
		// 曲线边限制：半径不超过边「累计转 30°」的距离，避免切点越过曲线转折产生毛刺
		const curveLimit = Math.min(maxRadiusAlongEdge(i, -1), maxRadiusAlongEdge(i, +1))
		// 转角因子：90° 附近允许最大半径；越接近直线（浅角）或回头（尖角），半径越小，
		// 避免大半径在浅角上拉出过长的双向切线、在尖角上切出毛刺。
		let turnFactor = 1
		if (turnDeg[i] > 90) {
			turnFactor = Math.max(0, (180 - turnDeg[i]) / 90) // 90°→1, 135°→0.5, 180°→0
		} else {
			turnFactor = 0.5 + 0.5 * (turnDeg[i] / 90) // 0°→0.5, 45°→0.75, 90°→1
		}
		const r = Math.min(radius, edgeLimit * turnFactor, curveLimit * turnFactor)
		rArr[i] = r
		rounded[i] = r > 0.5
	}

	// 沿折线走 r 距离得到切点（落在边上），并记录切点所在边与边的切线方向，
	// 用于生成「与曲线边相切」的三次贝塞尔圆角（二次贝塞尔只对直边相切，曲线边会失配）。
	const tan1: Array<{ x: number; y: number } | null> = new Array(n).fill(null)
	const tan2: Array<{ x: number; y: number } | null> = new Array(n).fill(null)
	const tan1Dir: Array<{ x: number; y: number }> = new Array(n).fill({ x: 1, y: 0 })
	const tan2Dir: Array<{ x: number; y: number }> = new Array(n).fill({ x: 1, y: 0 })
	const tan2Edge: number[] = new Array(n).fill(-1) // tan2[i] 落在边 pts[j]→pts[(j+1)%n] 上，j=tan2Edge
	for (let i = 0; i < n; i++) {
		if (!rounded[i]) continue
		const r = rArr[i]
		// 向后（prev 方向）沿折线走 r
		let acc = 0
		let j = i
		while (acc < r) {
			const prev = (j - 1 + n) % n
			const d = dist(pts[prev], pts[j])
			if (acc + d >= r) {
				const t = d > 1e-9 ? (r - acc) / d : 0
				tan1[i] = { x: pts[j].x + t * (pts[prev].x - pts[j].x), y: pts[j].y + t * (pts[prev].y - pts[j].y) }
				// 入边方向（沿边朝拐角）：prev → j
				const dx = pts[j].x - pts[prev].x
				const dy = pts[j].y - pts[prev].y
				const l = Math.hypot(dx, dy) || 1
				tan1Dir[i] = { x: dx / l, y: dy / l }
				break
			}
			acc += d
			j = prev
			if (j === i) break
		}
		// 向前（next 方向）沿折线走 r
		acc = 0
		j = i
		while (acc < r) {
			const next = (j + 1) % n
			const d = dist(pts[next], pts[j])
			if (acc + d >= r) {
				const t = d > 1e-9 ? (r - acc) / d : 0
				tan2[i] = { x: pts[j].x + t * (pts[next].x - pts[j].x), y: pts[j].y + t * (pts[next].y - pts[j].y) }
				tan2Edge[i] = j
				// 出边方向（沿边离开拐角）：j → next
				const dx = pts[next].x - pts[j].x
				const dy = pts[next].y - pts[j].y
				const l = Math.hypot(dx, dy) || 1
				tan2Dir[i] = { x: dx / l, y: dy / l }
				break
			}
			acc += d
			j = next
			if (j === i) break
		}
		if (tan2[i] && tan2Edge[i] < 0) tan2Edge[i] = i
	}

	const points: Array<{ uuid: string; type: string; x: number; y: number; origin: string | null }> = []
	const lineTo = (from: { x: number; y: number }, to: { x: number; y: number }) => {
		const endUuid = genUUID()
		points.push({ uuid: genUUID(), type: 'control', x: from.x, y: from.y, origin: points[points.length - 1].uuid })
		points.push({ uuid: genUUID(), type: 'control', x: to.x, y: to.y, origin: endUuid })
		points.push({ uuid: endUuid, type: 'anchor', x: to.x, y: to.y, origin: null })
	}
	const bezierTo = (c1: { x: number; y: number }, c2: { x: number; y: number }, to: { x: number; y: number }) => {
		const endUuid = genUUID()
		points.push({ uuid: genUUID(), type: 'control', x: c1.x, y: c1.y, origin: points[points.length - 1].uuid })
		points.push({ uuid: genUUID(), type: 'control', x: c2.x, y: c2.y, origin: endUuid })
		points.push({ uuid: endUuid, type: 'anchor', x: to.x, y: to.y, origin: null })
	}

	// 起始锚点：顶点0 若圆角则取其出边切点 tan2[0]，否则取顶点0
	const start = rounded[0] && tan2[0] ? tan2[0] : pts[0]
	points.push({ uuid: genUUID(), type: 'anchor', x: start.x, y: start.y, origin: null })

	// 沿折线「跳步」遍历：圆角拐角画入边线 + 圆角，并跳过被圆角覆盖的中间点（避免重描回退产生毛刺）
	const i0 = rounded[0] && tan2Edge[0] >= 0 ? (tan2Edge[0] + 1) % n : 0
	let cur = start
	let i = i0
	let guard = 0
	while (guard++ <= n + 1) {
		const idx = ((i % n) + n) % n
		const nextIdx = (idx + 1) % n
		if (rounded[nextIdx] && tan1[nextIdx] && tan2[nextIdx]) {
			lineTo(cur, tan1[nextIdx]!)
			// 三次贝塞尔圆角：控制点沿边的切线方向，与曲线边相切（二次贝塞尔只对直边相切）
			const rr = rArr[nextIdx]
			const k = 0.55 * rr
			const c1 = { x: tan1[nextIdx]!.x + tan1Dir[nextIdx].x * k, y: tan1[nextIdx]!.y + tan1Dir[nextIdx].y * k }
			const c2 = { x: tan2[nextIdx]!.x - tan2Dir[nextIdx].x * k, y: tan2[nextIdx]!.y - tan2Dir[nextIdx].y * k }
			bezierTo(c1, c2, tan2[nextIdx]!)
			cur = tan2[nextIdx]!
			i = (tan2Edge[nextIdx] + 1) % n
		} else {
			lineTo(cur, pts[nextIdx])
			cur = pts[nextIdx]
			i = nextIdx
		}
		if (i === i0) break
	}

	return points
}

/**
 * 忽略并集里的小凸起（delta）：圆头字重（边长）与运笔字重（字重）差异很小时，
 * 连接处会产出「高度很小、转角明显」的微小凸起；把它们去掉，得到更连贯的轮廓。
 * 只处理「靠近交点」的点，避免误删部件自身轮廓上的平滑弧点（如月牙弧）。
 */
const removeSmallBumps = (
	pts: Array<{ x: number; y: number }>,
	maxHeight: number,
	junctionPoints?: Array<{ x: number; y: number }>,
): Array<{ x: number; y: number }> => {
	const n = pts.length
	if (n < 4) return pts
	const tol = 6
	const out: Array<{ x: number; y: number }> = []
	for (let i = 0; i < n; i++) {
		const prev = pts[(i - 1 + n) % n]
		const cur = pts[i]
		const next = pts[(i + 1) % n]
		// 高度：cur 到 prev-next 弦的距离
		const dx = next.x - prev.x
		const dy = next.y - prev.y
		const len = Math.hypot(dx, dy) || 1
		const height = Math.abs((cur.x - prev.x) * dy - (cur.y - prev.y) * dx) / len
		// 转角
		const d1x = prev.x - cur.x, d1y = prev.y - cur.y
		const d2x = next.x - cur.x, d2y = next.y - cur.y
		const l1 = Math.hypot(d1x, d1y) || 1, l2 = Math.hypot(d2x, d2y) || 1
		const dotp = (d1x / l1) * (d2x / l2) + (d1y / l1) * (d2y / l2)
		const turn = Math.acos(Math.max(-1, Math.min(1, -dotp))) * (180 / Math.PI)
		// 只删除「靠近交点」的小凸起（高度小且转角明显）
		const nearJunction = junctionPoints && junctionPoints.length
			? junctionPoints.some((j) => Math.hypot(cur.x - j.x, cur.y - j.y) < tol)
			: true
		if (nearJunction && height < maxHeight && turn > 10) continue
		out.push(cur)
	}
	return out.length >= 3 ? out : pts
}

/**
 * 对多个部件做「仅连接处圆角」的平滑：
 * 1. 求两两轮廓的交点（连接处）；
 * 2. 并集得到整体轮廓；
 * 3. 只对「靠近交点」的拐角做圆角（保护部件自身的顶点，如月牙尖）。
 */
const roundJunctionCorners = (pens: PenComponent[], radius: number): PenComponent | null => {
	if (!pens || pens.length === 0 || radius <= 0) return null
	if (pens.length === 1) return roundCorners(pens[0], radius)

	try {
		const paths = pens.map((p) => penComponentToPaperPath(p))

		// 求两两交点
		const junctions: Array<{ x: number; y: number }> = []
		for (let i = 0; i < paths.length; i++) {
			for (let j = i + 1; j < paths.length; j++) {
				const inters = paths[i].getIntersections(paths[j])
				for (const inter of inters) {
					junctions.push({ x: inter.point.x, y: inter.point.y })
				}
			}
		}

		// 并集（及时移除中间结果，避免 paper 项目累积路径导致内存泄漏）
		let merged: paper.PathItem = paths[0].clone()
		for (let i = 1; i < paths.length; i++) {
			const next = merged.unite(paths[i]) as paper.PathItem
			if (next && next !== merged) {
				merged.remove()
				merged = next
			}
		}
		for (const p of paths) p.remove()

		const mergedPen = paperResultToPenComponent(merged as paper.PathItem)
		if (merged) merged.remove()
		if (!mergedPen) return null

		// flatten + 只圆角交点附近
		const path = penComponentToPaperPath(mergedPen)
		path.flatten(0.8)
		const pts: Array<{ x: number; y: number }> = []
		for (const s of path.segments) {
			pts.push({ x: s.point.x, y: s.point.y })
		}
		path.remove()

		if (pts.length < 3) return mergedPen
		const first = pts[0]
		const last = pts[pts.length - 1]
		if (Math.hypot(first.x - last.x, first.y - last.y) < 1e-6) pts.pop()
		if (pts.length < 3) return mergedPen

		// 忽略小 delta：只去掉「连接处」的小凸起（圆头字重≈运笔字重时产生的微小凸起），保留部件自身弧线
		const cleanedPts = removeSmallBumps(pts, 6, junctions)

		const roundedPoints = roundPolylineCorners(cleanedPts, radius, junctions)
		if (!roundedPoints || roundedPoints.length < 4) return mergedPen

		const comp = new PenComponent()
		comp.points = roundedPoints
		comp.isClosed = true
		comp.contour = []
		comp.preview = []
		return comp
	} catch (e) {
		if (import.meta.env.DEV) {
			console.warn('[PenComponentOps] roundJunctionCorners failed:', e)
		}
		return null
	}
}

export { interpolateFromKeyframes, rotatePenComponent, flipPenComponent, rotateSkeleton, subtractOp, intersectOp, unionOp, subtractOpAll, roundCorners, roundJunctionCorners, paperResultToPenComponent, paperResultToPenComponents }
export type { IKeyframe, IInterpolationResult, JointData }
