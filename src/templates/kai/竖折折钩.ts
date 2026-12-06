import { CustomGlyph } from "@/core/instance/CustomGlyph";
import { instanceManager } from "@/core/instance/InstanceManager";
import { ICustomGlyph } from "@/core/types";
import { refline, range } from "@/utils/glyph";
import { FP } from "@/core/script/FPUtils";
import { applySkeletonTransformation, glyphSkeletonBind } from "@/features/glyphSkeletonBind";
import { updateSkeletonTransformation } from "@/templates/kai/skeletonTransformation";
import { minSegment, maxSegment } from "./constants";
// 竖折折钩的骨架转骨骼函数
;

// 辅助函数
const normalize = (vector: { x: number; y: number }) => {
  const length = Math.sqrt(vector.x ** 2 + vector.y ** 2);
  return length > 0 ? { x: vector.x / length, y: vector.y / length } : { x: 0, y: 0 };
};

const createIdentityMatrix = () => [1, 0, 0, 1, 0, 0];

const quadraticBezierPoint = (p0: any, p1: any, p2: any, t: number) => {
  const x = (1 - t) ** 2 * p0.x + 2 * (1 - t) * t * p1.x + t ** 2 * p2.x;
  const y = (1 - t) ** 2 * p0.y + 2 * (1 - t) * t * p1.y + t ** 2 * p2.y;
  return { x, y };
};


const instanceBasicGlyph_shu_zhe_zhe_gou = (plainGlyph: ICustomGlyph, glyphInstance?: CustomGlyph) => {
  const glyph = glyphInstance ?? instanceManager.getInstance(
    plainGlyph.uuid,
    () => new CustomGlyph(plainGlyph),
    "glyph",
  ) as unknown as CustomGlyph
  if (!glyph) return
  glyph._glyph = plainGlyph
  glyph.clear()
  const params = {
    shu_horizontalSpan: glyph.getParam('竖-水平延伸'),
    shu_verticalSpan: glyph.getParam('竖-竖直延伸'),
    zhe1_horizontalSpan: glyph.getParam('折1-水平延伸'),
    zhe1_verticalSpan: glyph.getParam('折1-竖直延伸'),
    zhe2_horizontalSpan: glyph.getParam('折2-水平延伸'),
    zhe2_verticalSpan: glyph.getParam('折2-竖直延伸'),
    gou_horizontalSpan: glyph.getParam('钩-水平延伸'),
    gou_verticalSpan: glyph.getParam('钩-竖直延伸'),
    skeletonRefPos: glyph.getParam('参考位置'),
    weight: glyph.getParam('字重') || 40,
  }

  updateGlyphByParams(params, glyph)

  return
}

const bindSkeletonGlyph_shu_zhe_zhe_gou = (plainGlyph: ICustomGlyph) => {
  const inst = instanceManager.getInstance(plainGlyph.uuid, () => new CustomGlyph(plainGlyph), 'glyph') as any
  if (!inst) return
  glyphSkeletonBind(inst)
}

const distance = (p1, p2) => {
  return Math.sqrt((p1.x - p2.x) * (p1.x - p2.x) + (p1.y - p2.y) * (p1.y - p2.y))
}

const getBend = (start, end, bendCursor, bendDegree) => {
  const horizontalSpan = Math.abs(end.x - start.x)
  const verticalSpan = Math.abs(end.y - start.y)
  const cursor_x = start.x + bendCursor * horizontalSpan
  const cursor_y = start.y + bendCursor * verticalSpan
  const angle = Math.atan2(verticalSpan, horizontalSpan)
  
  const bend = {
    x: cursor_x + bendDegree * Math.sin(angle),
    y: cursor_y + bendDegree * Math.cos(angle),
  }

  return bend
}

const updateGlyphByParams = (params, glyph) => {
  const {
    shu_horizontalSpan,
    shu_verticalSpan,
    zhe1_horizontalSpan,
    zhe1_verticalSpan,
    zhe2_horizontalSpan,
    zhe2_verticalSpan,
    gou_horizontalSpan,
    gou_verticalSpan,
    skeletonRefPos,
    weight,
  } = params

  const { ox : _ox, oy : _oy } = glyph._glyph.skeleton

  const ox = 500
  const oy = 500
  const x0 = 250 + _ox || 0
  const y0 = 250 + _oy || 0

  // 竖
  let shu_start, shu_end
  const shu_start_ref = new FP.Joint(
    'shu_start_ref',
    {
      x: x0,
      y: y0,
    },
  )
  const shu_end_ref = new FP.Joint(
    'shu_end_ref',
    {
      x: shu_start_ref.x + shu_horizontalSpan,
      y: shu_start_ref.y + shu_verticalSpan,
    },
  )
  if (skeletonRefPos === 1) {
    // 骨架参考位置为右侧（上侧）
    shu_start = new FP.Joint(
      'shu_start',
      {
        x: shu_start_ref.x - weight / 2,
        y: shu_start_ref.y,
      },
    )
    shu_end = new FP.Joint(
      'shu_end',
      {
        x: shu_end_ref.x - weight / 2,
        y: shu_end_ref.y,
      },
    )
  } else if (skeletonRefPos === 2) {
    // 骨架参考位置为左侧（下侧）
    shu_start = new FP.Joint(
      'shu_start',
      {
        x: shu_start_ref.x + weight / 2,
        y: shu_start_ref.y,
      },
    )
    shu_end = new FP.Joint(
      'shu_end',
      {
        x: shu_end_ref.x + weight / 2,
        y: shu_end_ref.y,
      },
    )
  } else {
    // 默认骨架参考位置，即骨架参考位置为中间实际绘制的骨架位置
    shu_start = new FP.Joint(
      'shu_start',
      {
        x: shu_start_ref.x,
        y: shu_start_ref.y,
      },
    )
    shu_end = new FP.Joint(
      'shu_end',
      {
        x: shu_end_ref.x,
        y: shu_end_ref.y,
      },
    )
  }
  glyph.addJoint(shu_start_ref)
  glyph.addJoint(shu_end_ref)
  glyph.addRefLine(refline(shu_start_ref, shu_end_ref, 'ref'))

  // 折1
  const zhe1_start = new FP.Joint(
    'zhe1_start',
    {
      x: shu_end.x,
      y: shu_end.y,
    },
  )
  const zhe1_end = new FP.Joint(
    'zhe1_end',
    {
      x: zhe1_start.x + zhe1_horizontalSpan,
      y: zhe1_start.y - zhe1_verticalSpan,
    },
  )

  // 折2
  const zhe2_start = new FP.Joint(
    'zhe2_start',
    {
      x: zhe1_end.x,
      y: zhe1_end.y,
    },
  )
  const zhe2_end = new FP.Joint(
    'zhe2_end',
    {
      x: zhe2_start.x - zhe2_horizontalSpan,
      y: zhe2_start.y + zhe2_verticalSpan,
    },
  )

  // 钩
  const gou_start = new FP.Joint(
    'gou_start',
    {
      x: zhe2_start.x - zhe2_horizontalSpan,
      y: zhe2_start.y + zhe2_verticalSpan,
    },
  )
  const gou_end = new FP.Joint(
    'gou_end',
    {
      x: gou_start.x - gou_horizontalSpan,
      y: gou_start.y + gou_verticalSpan,
    },
  )

  glyph.addJoint(shu_start)
  glyph.addJoint(shu_end)
  glyph.addJoint(zhe1_start)
  glyph.addJoint(zhe1_end)
  glyph.addJoint(zhe2_start)
  glyph.addJoint(zhe2_end)
  glyph.addJoint(gou_start)
  glyph.addJoint(gou_end)

  const skeleton = {
    shu_start,
    shu_end,
    zhe1_start,
    zhe1_end,
    zhe2_start,
    zhe2_end,
    gou_start,
    gou_end,
  }

  glyph.addRefLine(refline(shu_start, shu_end))
  glyph.addRefLine(refline(zhe1_start, zhe1_end))
  glyph.addRefLine(refline(zhe2_start, zhe2_end))
  glyph.addRefLine(refline(gou_start, gou_end))

  glyph.getSkeleton = () => {
    return skeleton
  }
}

const computeParamsByJoints = (jointsMap, glyph) => {
  const { shu_start, shu_end, zhe1_start, zhe1_end, zhe2_start, zhe2_end, gou_start, gou_end } = jointsMap
  // 锁定区间 (min===max) 的参数是设计常量, 不参与重算 —
  // 否则会把手绘轮廓拟合出的微调值 (如 竖-水平延伸=-10) 夹成 0, 拖拽任何关节时整竖跳动
  const spanValue = (value, paramName) => {
    const r = glyph.getParamRange(paramName)
    if (r && r.min === r.max) {
      return glyph.getParam(paramName) ?? r.min
    }
    return range(value, r)
  }
  const shu_horizontalSpan = spanValue(shu_end.x - shu_start.x, '竖-水平延伸')
  const shu_verticalSpan = spanValue(shu_end.y - shu_start.y, '竖-竖直延伸')
  const zhe1_horizontalSpan = spanValue(zhe1_end.x - zhe1_start.x, '折1-水平延伸')
  const zhe1_verticalSpan = spanValue(zhe1_start.y - zhe1_end.y, '折1-竖直延伸')
  const zhe2_horizontalSpan = spanValue(zhe2_start.x - zhe2_end.x, '折2-水平延伸')
  const zhe2_verticalSpan = spanValue(zhe2_end.y - zhe2_start.y, '折2-竖直延伸')
  const gou_horizontalSpan = spanValue(gou_start.x - gou_end.x, '钩-水平延伸')
  const gou_verticalSpan = spanValue(gou_end.y - gou_start.y, '钩-竖直延伸')
  return {
    shu_horizontalSpan,
    shu_verticalSpan,
    zhe1_horizontalSpan,
    zhe1_verticalSpan,
    zhe2_horizontalSpan,
    zhe2_verticalSpan,
    gou_horizontalSpan,
    gou_verticalSpan,
    skeletonRefPos: glyph.getParam('参考位置'),
    weight: glyph.getParam('字重') || 40,
  }
}

const updateSkeletonListener_before_bind_shu_zhe_zhe_gou = (glyph: CustomGlyph) => {
  const getJointsMap = (data) => {
    const { draggingJoint, deltaX, deltaY } = data
    const jointsMap = Object.assign({}, glyph.tempData)
    switch (draggingJoint.name) {
      case 'shu_start': {
        const deltaX = data.deltaX
        const deltaY = data.deltaY
        
        if (glyph._glyph.skeleton) {
          glyph._glyph.skeleton.ox = (glyph.tempData.ox || 0) + deltaX
          glyph._glyph.skeleton.oy = (glyph.tempData.oy || 0) + deltaY
        }
        
        Object.keys(jointsMap).forEach(key => {
          if (glyph.tempData[key] && glyph.tempData[key].x && glyph.tempData[key].y) {
            jointsMap[key] = {
              x: glyph.tempData[key].x + deltaX,
              y: glyph.tempData[key].y + deltaY,
            }
          }
        })
        break
      }
      case 'shu_end': {
        jointsMap['shu_end'] = {
          x: glyph.tempData['shu_end'].x + deltaX,
          y: glyph.tempData['shu_end'].y + deltaY,
        }
        jointsMap['zhe1_start'] = {
          x: glyph.tempData['zhe1_start'].x + deltaX,
          y: glyph.tempData['zhe1_start'].y + deltaY,
        }
        jointsMap['zhe1_end'] = {
          x: glyph.tempData['zhe1_end'].x + deltaX,
          y: glyph.tempData['zhe1_end'].y + deltaY,
        }
        jointsMap['zhe2_start'] = {
          x: glyph.tempData['zhe2_start'].x + deltaX,
          y: glyph.tempData['zhe2_start'].y + deltaY,
        }
        jointsMap['zhe2_end'] = {
          x: glyph.tempData['zhe2_end'].x + deltaX,
          y: glyph.tempData['zhe2_end'].y + deltaY,
        }
        jointsMap['gou_start'] = {
          x: glyph.tempData['gou_start'].x + deltaX,
          y: glyph.tempData['gou_start'].y + deltaY,
        }
        jointsMap['gou_end'] = {
          x: glyph.tempData['gou_end'].x + deltaX,
          y: glyph.tempData['gou_end'].y + deltaY,
        }
        break
      }
      case 'zhe1_start': {
        jointsMap['shu_end'] = {
          x: glyph.tempData['shu_end'].x + deltaX,
          y: glyph.tempData['shu_end'].y + deltaY,
        }
        jointsMap['zhe1_start'] = {
          x: glyph.tempData['zhe1_start'].x + deltaX,
          y: glyph.tempData['zhe1_start'].y + deltaY,
        }
        jointsMap['zhe1_end'] = {
          x: glyph.tempData['zhe1_end'].x + deltaX,
          y: glyph.tempData['zhe1_end'].y + deltaY,
        }
        jointsMap['zhe2_start'] = {
          x: glyph.tempData['zhe2_start'].x + deltaX,
          y: glyph.tempData['zhe2_start'].y + deltaY,
        }
        jointsMap['zhe2_end'] = {
          x: glyph.tempData['zhe2_end'].x + deltaX,
          y: glyph.tempData['zhe2_end'].y + deltaY,
        }
        jointsMap['gou_start'] = {
          x: glyph.tempData['gou_start'].x + deltaX,
          y: glyph.tempData['gou_start'].y + deltaY,
        }
        jointsMap['gou_end'] = {
          x: glyph.tempData['gou_end'].x + deltaX,
          y: glyph.tempData['gou_end'].y + deltaY,
        }
        break
      }
      case 'zhe1_end': {
        jointsMap['zhe1_end'] = {
          x: glyph.tempData['zhe1_end'].x + deltaX,
          y: glyph.tempData['zhe1_end'].y + deltaY,
        }
        jointsMap['zhe2_start'] = {
          x: glyph.tempData['zhe2_start'].x + deltaX,
          y: glyph.tempData['zhe2_start'].y + deltaY,
        }
        jointsMap['zhe2_end'] = {
          x: glyph.tempData['zhe2_end'].x + deltaX,
          y: glyph.tempData['zhe2_end'].y + deltaY,
        }
        jointsMap['gou_start'] = {
          x: glyph.tempData['gou_start'].x + deltaX,
          y: glyph.tempData['gou_start'].y + deltaY,
        }
        jointsMap['gou_end'] = {
          x: glyph.tempData['gou_end'].x + deltaX,
          y: glyph.tempData['gou_end'].y + deltaY,
        }
        break
      }
      case 'zhe2_start': {
        jointsMap['zhe1_end'] = {
          x: glyph.tempData['zhe1_end'].x + deltaX,
          y: glyph.tempData['zhe1_end'].y + deltaY,
        }
        jointsMap['zhe2_start'] = {
          x: glyph.tempData['zhe2_start'].x + deltaX,
          y: glyph.tempData['zhe2_start'].y + deltaY,
        }
        jointsMap['zhe2_end'] = {
          x: glyph.tempData['zhe2_end'].x + deltaX,
          y: glyph.tempData['zhe2_end'].y + deltaY,
        }
        jointsMap['gou_start'] = {
          x: glyph.tempData['gou_start'].x + deltaX,
          y: glyph.tempData['gou_start'].y + deltaY,
        }
        jointsMap['gou_end'] = {
          x: glyph.tempData['gou_end'].x + deltaX,
          y: glyph.tempData['gou_end'].y + deltaY,
        }
        break
      }
      case 'zhe2_end': {
        jointsMap['zhe2_end'] = {
          x: glyph.tempData['zhe2_end'].x + deltaX,
          y: glyph.tempData['zhe2_end'].y + deltaY,
        }
        jointsMap['gou_start'] = {
          x: glyph.tempData['gou_start'].x + deltaX,
          y: glyph.tempData['gou_start'].y + deltaY,
        }
        jointsMap['gou_end'] = {
          x: glyph.tempData['gou_end'].x + deltaX,
          y: glyph.tempData['gou_end'].y + deltaY,
        }
        break
      }
      case 'gou_start': {
        jointsMap['zhe2_end'] = {
          x: glyph.tempData['zhe2_end'].x + deltaX,
          y: glyph.tempData['zhe2_end'].y + deltaY,
        }
        jointsMap['gou_start'] = {
          x: glyph.tempData['gou_start'].x + deltaX,
          y: glyph.tempData['gou_start'].y + deltaY,
        }
        jointsMap['gou_end'] = {
          x: glyph.tempData['gou_end'].x + deltaX,
          y: glyph.tempData['gou_end'].y + deltaY,
        }
        break
      }
      case 'gou_end': {
        jointsMap['gou_end'] = {
          x: glyph.tempData['gou_end'].x + deltaX,
          y: glyph.tempData['gou_end'].y + deltaY,
        }
        break
      }
    }
    return jointsMap
  }

  glyph.onSkeletonDragStart = (data) => {
    const { draggingJoint } = data
    glyph.tempData = {}
    glyph.tempData.ox = glyph._glyph.skeleton.ox
    glyph.tempData.oy = glyph._glyph.skeleton.oy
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
    const jointsMap = getJointsMap(data)
    const _params = computeParamsByJoints(jointsMap, glyph)
    updateGlyphByParams(_params, glyph)
  }
  
  glyph.onSkeletonDragEnd = (data) => {
    if (!glyph.tempData) return
    glyph.clear()
    const jointsMap = getJointsMap(data)
    const _params = computeParamsByJoints(jointsMap, glyph)
    updateGlyphByParams(_params, glyph)
    glyph.setParam('竖-水平延伸', _params.shu_horizontalSpan)
    glyph.setParam('竖-竖直延伸', _params.shu_verticalSpan)
    glyph.setParam('折1-水平延伸', _params.zhe1_horizontalSpan)
    glyph.setParam('折1-竖直延伸', _params.zhe1_verticalSpan)
    glyph.setParam('折2-水平延伸', _params.zhe2_horizontalSpan)
    glyph.setParam('折2-竖直延伸', _params.zhe2_verticalSpan)
    glyph.setParam('钩-水平延伸', _params.gou_horizontalSpan)
    glyph.setParam('钩-竖直延伸', _params.gou_verticalSpan)
    glyph.tempData = null
  }
}

const updateSkeletonListener_after_bind_shu_zhe_zhe_gou = (glyph: CustomGlyph) => {
  const getJointsMap = (data) => {
    const { draggingJoint, deltaX, deltaY } = data
    const jointsMap = Object.assign({}, glyph.tempData)
    switch (draggingJoint.name) {
      case 'shu_end': {
        jointsMap['shu_end'] = {
          x: glyph.tempData['shu_end'].x + deltaX,
          y: glyph.tempData['shu_end'].y + deltaY,
        }
        jointsMap['zhe1_start'] = {
          x: glyph.tempData['zhe1_start'].x + deltaX,
          y: glyph.tempData['zhe1_start'].y + deltaY,
        }
        jointsMap['zhe1_end'] = {
          x: glyph.tempData['zhe1_end'].x + deltaX,
          y: glyph.tempData['zhe1_end'].y + deltaY,
        }
        jointsMap['zhe2_start'] = {
          x: glyph.tempData['zhe2_start'].x + deltaX,
          y: glyph.tempData['zhe2_start'].y + deltaY,
        }
        jointsMap['zhe2_end'] = {
          x: glyph.tempData['zhe2_end'].x + deltaX,
          y: glyph.tempData['zhe2_end'].y + deltaY,
        }
        jointsMap['gou_start'] = {
          x: glyph.tempData['gou_start'].x + deltaX,
          y: glyph.tempData['gou_start'].y + deltaY,
        }
        jointsMap['gou_end'] = {
          x: glyph.tempData['gou_end'].x + deltaX,
          y: glyph.tempData['gou_end'].y + deltaY,
        }
        break
      }
      case 'zhe1_start': {
        jointsMap['shu_end'] = {
          x: glyph.tempData['shu_end'].x + deltaX,
          y: glyph.tempData['shu_end'].y + deltaY,
        }
        jointsMap['zhe1_start'] = {
          x: glyph.tempData['zhe1_start'].x + deltaX,
          y: glyph.tempData['zhe1_start'].y + deltaY,
        }
        jointsMap['zhe1_end'] = {
          x: glyph.tempData['zhe1_end'].x + deltaX,
          y: glyph.tempData['zhe1_end'].y + deltaY,
        }
        jointsMap['zhe2_start'] = {
          x: glyph.tempData['zhe2_start'].x + deltaX,
          y: glyph.tempData['zhe2_start'].y + deltaY,
        }
        jointsMap['zhe2_end'] = {
          x: glyph.tempData['zhe2_end'].x + deltaX,
          y: glyph.tempData['zhe2_end'].y + deltaY,
        }
        jointsMap['gou_start'] = {
          x: glyph.tempData['gou_start'].x + deltaX,
          y: glyph.tempData['gou_start'].y + deltaY,
        }
        jointsMap['gou_end'] = {
          x: glyph.tempData['gou_end'].x + deltaX,
          y: glyph.tempData['gou_end'].y + deltaY,
        }
        break
      }
      case 'zhe1_end': {
        jointsMap['zhe1_end'] = {
          x: glyph.tempData['zhe1_end'].x + deltaX,
          y: glyph.tempData['zhe1_end'].y + deltaY,
        }
        jointsMap['zhe2_start'] = {
          x: glyph.tempData['zhe2_start'].x + deltaX,
          y: glyph.tempData['zhe2_start'].y + deltaY,
        }
        jointsMap['zhe2_end'] = {
          x: glyph.tempData['zhe2_end'].x + deltaX,
          y: glyph.tempData['zhe2_end'].y + deltaY,
        }
        jointsMap['gou_start'] = {
          x: glyph.tempData['gou_start'].x + deltaX,
          y: glyph.tempData['gou_start'].y + deltaY,
        }
        jointsMap['gou_end'] = {
          x: glyph.tempData['gou_end'].x + deltaX,
          y: glyph.tempData['gou_end'].y + deltaY,
        }
        break
      }
      case 'zhe2_start': {
        jointsMap['zhe1_end'] = {
          x: glyph.tempData['zhe1_end'].x + deltaX,
          y: glyph.tempData['zhe1_end'].y + deltaY,
        }
        jointsMap['zhe2_start'] = {
          x: glyph.tempData['zhe2_start'].x + deltaX,
          y: glyph.tempData['zhe2_start'].y + deltaY,
        }
        jointsMap['zhe2_end'] = {
          x: glyph.tempData['zhe2_end'].x + deltaX,
          y: glyph.tempData['zhe2_end'].y + deltaY,
        }
        jointsMap['gou_start'] = {
          x: glyph.tempData['gou_start'].x + deltaX,
          y: glyph.tempData['gou_start'].y + deltaY,
        }
        jointsMap['gou_end'] = {
          x: glyph.tempData['gou_end'].x + deltaX,
          y: glyph.tempData['gou_end'].y + deltaY,
        }
        break
      }
      case 'zhe2_end': {
        jointsMap['zhe2_end'] = {
          x: glyph.tempData['zhe2_end'].x + deltaX,
          y: glyph.tempData['zhe2_end'].y + deltaY,
        }
        jointsMap['gou_start'] = {
          x: glyph.tempData['gou_start'].x + deltaX,
          y: glyph.tempData['gou_start'].y + deltaY,
        }
        jointsMap['gou_end'] = {
          x: glyph.tempData['gou_end'].x + deltaX,
          y: glyph.tempData['gou_end'].y + deltaY,
        }
        break
      }
      case 'gou_start': {
        jointsMap['zhe2_end'] = {
          x: glyph.tempData['zhe2_end'].x + deltaX,
          y: glyph.tempData['zhe2_end'].y + deltaY,
        }
        jointsMap['gou_start'] = {
          x: glyph.tempData['gou_start'].x + deltaX,
          y: glyph.tempData['gou_start'].y + deltaY,
        }
        jointsMap['gou_end'] = {
          x: glyph.tempData['gou_end'].x + deltaX,
          y: glyph.tempData['gou_end'].y + deltaY,
        }
        break
      }
      case 'gou_end': {
        jointsMap['gou_end'] = {
          x: glyph.tempData['gou_end'].x + deltaX,
          y: glyph.tempData['gou_end'].y + deltaY,
        }
        break
      }
    }
    return jointsMap
  }

  glyph.onSkeletonDragStart = (data) => {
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
    const jointsMap = getJointsMap(data)
    const _params = computeParamsByJoints(jointsMap, glyph)
    updateGlyphByParams(_params, glyph)
    updateSkeletonTransformation(glyph)
  }
  
  glyph.onSkeletonDragEnd = (data) => {
    if (!glyph.tempData) return
    glyph.clear()
    const jointsMap = getJointsMap(data)
    const _params = computeParamsByJoints(jointsMap, glyph)
    updateGlyphByParams(_params, glyph)
    updateSkeletonTransformation(glyph)
    glyph.setParam('竖-水平延伸', _params.shu_horizontalSpan)
    glyph.setParam('竖-竖直延伸', _params.shu_verticalSpan)
    glyph.setParam('折1-水平延伸', _params.zhe1_horizontalSpan)
    glyph.setParam('折1-竖直延伸', _params.zhe1_verticalSpan)
    glyph.setParam('折2-水平延伸', _params.zhe2_horizontalSpan)
    glyph.setParam('折2-竖直延伸', _params.zhe2_verticalSpan)
    glyph.setParam('钩-水平延伸', _params.gou_horizontalSpan)
    glyph.setParam('钩-竖直延伸', _params.gou_verticalSpan)
    glyph.tempData = null
  }
}

const updateParamsByJoints = (_params, glyph) => {
  const { shu_horizontalSpan, shu_verticalSpan, zhe1_horizontalSpan, zhe1_verticalSpan, zhe2_horizontalSpan, zhe2_verticalSpan, gou_horizontalSpan, gou_verticalSpan } = _params
  glyph.setParam('竖-水平延伸', shu_horizontalSpan)
  glyph.setParam('竖-竖直延伸', shu_verticalSpan)
  glyph.setParam('折1-水平延伸', zhe1_horizontalSpan)
  glyph.setParam('折1-竖直延伸', zhe1_verticalSpan)
  glyph.setParam('折2-水平延伸', zhe2_horizontalSpan)
  glyph.setParam('折2-竖直延伸', zhe2_verticalSpan)
  glyph.setParam('钩-水平延伸', gou_horizontalSpan)
  glyph.setParam('钩-竖直延伸', gou_verticalSpan)
}

export {
  instanceBasicGlyph_shu_zhe_zhe_gou,
  bindSkeletonGlyph_shu_zhe_zhe_gou,
  updateSkeletonListener_after_bind_shu_zhe_zhe_gou,
  updateSkeletonListener_before_bind_shu_zhe_zhe_gou,
  computeParamsByJoints,
  updateParamsByJoints,
}