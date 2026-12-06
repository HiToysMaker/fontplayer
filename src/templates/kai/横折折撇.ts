import { CustomGlyph } from "@/core/instance/CustomGlyph";
import { instanceManager } from "@/core/instance/InstanceManager";
import { ICustomGlyph } from "@/core/types";
import { refline, range } from "@/utils/glyph";
import { FP } from "@/core/script/FPUtils";
import { applySkeletonTransformation, glyphSkeletonBind } from "@/features/glyphSkeletonBind";
import { updateSkeletonTransformation } from "@/templates/kai/skeletonTransformation";
import { minSegment, maxSegment } from "./constants";
// 横折折撇的骨架转骨骼函数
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

const instanceBasicGlyph_heng_zhe_zhe_pie = (plainGlyph: ICustomGlyph, glyphInstance?: CustomGlyph) => {
  const glyph = glyphInstance ?? instanceManager.getInstance(
    plainGlyph.uuid,
    () => new CustomGlyph(plainGlyph),
    "glyph",
  ) as unknown as CustomGlyph
  if (!glyph) return
  glyph._glyph = plainGlyph
  glyph.clear()
  const params = {
    heng_horizontalSpan: glyph.getParam('横-水平延伸'),
    heng_verticalSpan: glyph.getParam('横-竖直延伸'),
    zhe1_horizontalSpan: glyph.getParam('折1-水平延伸'),
    zhe1_verticalSpan: glyph.getParam('折1-竖直延伸'),
    zhe2_horizontalSpan: glyph.getParam('折2-水平延伸'),
    zhe2_verticalSpan: glyph.getParam('折2-竖直延伸'),
    pie_horizontalSpan: glyph.getParam('撇-水平延伸'),
    pie_verticalSpan: glyph.getParam('撇-竖直延伸'),
    pie_bendCursor: glyph.getParam('撇-弯曲游标'),
    skeletonRefPos: glyph.getParam('参考位置'),
    weight: glyph.getParam('字重') || 40,
  }

  updateGlyphByParams(params, glyph)

  return
}

const bindSkeletonGlyph_heng_zhe_zhe_pie = (plainGlyph: ICustomGlyph) => {
  const inst = instanceManager.getInstance(plainGlyph.uuid, () => new CustomGlyph(plainGlyph), 'glyph') as any
  if (!inst) return
  glyphSkeletonBind(inst)
}

const distance = (p1, p2) => {
  return Math.sqrt((p1.x - p2.x) * (p1.x - p2.x) + (p1.y - p2.y) * (p1.y - p2.y))
}

const getBend = (start, end, pie_bendCursor) => {
  const verticalSpan = Math.abs(end.y - start.y)

  const bend = {
    x: start.x,
    y: start.y + pie_bendCursor * verticalSpan,
  }

  return bend
}

const updateGlyphByParams = (params, glyph) => {
  const {
    heng_horizontalSpan,
    heng_verticalSpan,
    zhe1_horizontalSpan,
    zhe1_verticalSpan,
    zhe2_horizontalSpan,
    zhe2_verticalSpan,
    pie_horizontalSpan,
    pie_verticalSpan,
    pie_bendCursor,
    skeletonRefPos,
    weight,
  } = params

  const { ox : _ox, oy : _oy } = glyph._glyph.skeleton

  const ox = 500
  const oy = 500
  const x0 = 390 + _ox || 0
  const y0 = 185 + _oy || 0

  // 横
  let heng_start, heng_end
  const heng_start_ref = new FP.Joint(
    'heng_start_ref',
    {
      x: x0,
      y: y0 + heng_verticalSpan / 2,
    },
  )
  const heng_end_ref = new FP.Joint(
    'heng_end_ref',
    {
      x: heng_start_ref.x + heng_horizontalSpan,
      y: heng_start_ref.y - heng_verticalSpan,
    },
  )
  if (skeletonRefPos === 1) {
    // 骨架参考位置为右侧（上侧）
    heng_start = new FP.Joint(
      'heng_start',
      {
        x: heng_start_ref.x,
        y: heng_start_ref.y + weight / 2,
      },
    )
    heng_end = new FP.Joint(
      'heng_end',
      {
        x: heng_end_ref.x,
        y: heng_end_ref.y + weight / 2,
      },
    )
  } else if (skeletonRefPos === 2) {
    // 骨架参考位置为左侧（下侧）
    heng_start = new FP.Joint(
      'heng_start',
      {
        x: heng_start_ref.x,
        y: heng_start_ref.y - weight / 2,
      },
    )
    heng_end = new FP.Joint(
      'heng_end',
      {
        x: heng_end_ref.x,
        y: heng_end_ref.y - weight / 2,
      },
    )
  } else {
    // 默认骨架参考位置，即骨架参考位置为中间实际绘制的骨架位置
    heng_start = new FP.Joint(
      'heng_start',
      {
        x: heng_start_ref.x,
        y: heng_start_ref.y,
      },
    )
    heng_end = new FP.Joint(
      'heng_end',
      {
        x: heng_end_ref.x,
        y: heng_end_ref.y,
      },
    )
  }
  glyph.addJoint(heng_start_ref)
  glyph.addJoint(heng_end_ref)
  glyph.addRefLine(refline(heng_start_ref, heng_end_ref, 'ref'))

  // 折1
  const zhe1_start = new FP.Joint(
    'zhe1_start',
    {
      x: heng_end.x,
      y: heng_end.y,
    },
  )
  const zhe1_end = new FP.Joint(
    'zhe1_end',
    {
      x: zhe1_start.x - zhe1_horizontalSpan,
      y: zhe1_start.y + zhe1_verticalSpan,
    },
  )

  // 折2
  const zhe2_start = new FP.Joint(
    'zhe2_start',
    {
      x: zhe1_start.x - zhe1_horizontalSpan,
      y: zhe1_start.y + zhe1_verticalSpan,
    },
  )
  const zhe2_end = new FP.Joint(
    'zhe2_end',
    {
      x: zhe2_start.x + zhe2_horizontalSpan,
      y: zhe2_start.y - zhe2_verticalSpan,
    },
  )

  // 撇
  const pie_start = new FP.Joint(
    'pie_start',
    {
      x: zhe2_end.x,
      y: zhe2_end.y,
    },
  )
  const pie_end = new FP.Joint(
    'pie_end',
    {
      x: pie_start.x - pie_horizontalSpan,
      y: pie_start.y + pie_verticalSpan,
    },
  )

  const pie_bend = new FP.Joint(
    'pie_bend',
    {
      x: pie_start.x,
      y: pie_start.y + pie_bendCursor * pie_verticalSpan,
    },
  )

  glyph.addJoint(heng_start)
  glyph.addJoint(heng_end)
  glyph.addJoint(zhe1_start)
  glyph.addJoint(zhe1_end)
  glyph.addJoint(zhe2_start)
  glyph.addJoint(zhe2_end)
  glyph.addJoint(pie_start)
  glyph.addJoint(pie_end)
  glyph.addJoint(pie_bend)

  const skeleton = {
    heng_start,
    heng_end,
    zhe1_start,
    zhe1_end,
    zhe2_start,
    zhe2_end,
    pie_start,
    pie_end,
    pie_bend,
  }

  glyph.addRefLine(refline(heng_start, heng_end))
  glyph.addRefLine(refline(zhe1_start, zhe1_end))
  glyph.addRefLine(refline(zhe2_start, zhe2_end))
  glyph.addRefLine(refline(pie_start, pie_bend))
  glyph.addRefLine(refline(pie_bend, pie_end))

  glyph.getSkeleton = () => {
    return skeleton
  }
}

const computeParamsByJoints = (jointsMap, glyph) => {
  const { heng_start, heng_end, zhe1_start, zhe1_end, zhe2_start, zhe2_end, pie_start, pie_bend, pie_end } = jointsMap
  const heng_horizontalSpan_range = glyph.getParamRange('横-水平延伸')
  const heng_verticalSpan_range = glyph.getParamRange('横-竖直延伸')
  const zhe1_horizontal_span_range = glyph.getParamRange('折1-水平延伸')
  const zhe1_vertical_span_range = glyph.getParamRange('折1-竖直延伸')
  const zhe2_horizontal_span_range = glyph.getParamRange('折2-水平延伸')
  const zhe2_vertical_span_range = glyph.getParamRange('折2-竖直延伸')
  const pie_horizontal_span_range = glyph.getParamRange('撇-水平延伸')
  const pie_vertical_span_range = glyph.getParamRange('撇-竖直延伸')
  const pie_bend_cursor_range = glyph.getParamRange('撇-弯曲游标')
  const heng_horizontalSpan = range(heng_end.x - heng_start.x, heng_horizontalSpan_range)
  const heng_verticalSpan = range(heng_start.y - heng_end.y, heng_verticalSpan_range)
  const zhe1_horizontalSpan = range(zhe1_start.x - zhe1_end.x, zhe1_horizontal_span_range)
  const zhe1_verticalSpan = range(zhe1_end.y - zhe1_start.y, zhe1_vertical_span_range)
  const zhe2_horizontalSpan = range(zhe2_end.x - zhe2_start.x, zhe2_horizontal_span_range)
  const zhe2_verticalSpan = range(zhe2_start.y - zhe2_end.y, zhe2_vertical_span_range)
  const pie_horizontalSpan = range(pie_start.x - pie_end.x, pie_horizontal_span_range)
  const pie_verticalSpan = range(pie_end.y - pie_start.y, pie_vertical_span_range)
  const pie_bendCursor = range((pie_bend.y - pie_start.y) / pie_verticalSpan, pie_bend_cursor_range)
  return {
    heng_horizontalSpan,
    heng_verticalSpan,
    zhe1_horizontalSpan,
    zhe1_verticalSpan,
    zhe2_horizontalSpan,
    zhe2_verticalSpan,
    pie_horizontalSpan,
    pie_verticalSpan,
    pie_bendCursor,
    skeletonRefPos: glyph.getParam('参考位置'),
    weight: glyph.getParam('字重') || 40,
  }
}

const updateSkeletonListener_before_bind_heng_zhe_zhe_pie = (glyph: CustomGlyph) => {
  const getJointsMap = (data) => {
    const { draggingJoint, deltaX, deltaY } = data
    const jointsMap = Object.assign({}, glyph.tempData)
    switch (draggingJoint.name) {
      case 'heng_start': {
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
      case 'heng_end': {
        jointsMap['heng_end'] = {
          x: glyph.tempData['heng_end'].x + deltaX,
          y: glyph.tempData['heng_end'].y + deltaY,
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
        jointsMap['pie_start'] = {
          x: glyph.tempData['pie_start'].x + deltaX,
          y: glyph.tempData['pie_start'].y + deltaY,
        }
        jointsMap['pie_bend'] = {
          x: glyph.tempData['pie_bend'].x + deltaX,
          y: glyph.tempData['pie_bend'].y + deltaY,
        }
        jointsMap['pie_end'] = {
          x: glyph.tempData['pie_end'].x + deltaX,
          y: glyph.tempData['pie_end'].y + deltaY,
        }
        break
      }
      case 'zhe1_start': {
        jointsMap['heng_end'] = {
          x: glyph.tempData['heng_end'].x + deltaX,
          y: glyph.tempData['heng_end'].y + deltaY,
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
        jointsMap['pie_start'] = {
          x: glyph.tempData['pie_start'].x + deltaX,
          y: glyph.tempData['pie_start'].y + deltaY,
        }
        jointsMap['pie_bend'] = {
          x: glyph.tempData['pie_bend'].x + deltaX,
          y: glyph.tempData['pie_bend'].y + deltaY,
        }
        jointsMap['pie_end'] = {
          x: glyph.tempData['pie_end'].x + deltaX,
          y: glyph.tempData['pie_end'].y + deltaY,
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
        jointsMap['pie_start'] = {
          x: glyph.tempData['pie_start'].x + deltaX,
          y: glyph.tempData['pie_start'].y + deltaY,
        }
        jointsMap['pie_bend'] = {
          x: glyph.tempData['pie_bend'].x + deltaX,
          y: glyph.tempData['pie_bend'].y + deltaY,
        }
        jointsMap['pie_end'] = {
          x: glyph.tempData['pie_end'].x + deltaX,
          y: glyph.tempData['pie_end'].y + deltaY,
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
        jointsMap['pie_start'] = {
          x: glyph.tempData['pie_start'].x + deltaX,
          y: glyph.tempData['pie_start'].y + deltaY,
        }
        jointsMap['pie_bend'] = {
          x: glyph.tempData['pie_bend'].x + deltaX,
          y: glyph.tempData['pie_bend'].y + deltaY,
        }
        jointsMap['pie_end'] = {
          x: glyph.tempData['pie_end'].x + deltaX,
          y: glyph.tempData['pie_end'].y + deltaY,
        }
        break
      }
      case 'zhe2_end': {
        jointsMap['zhe2_end'] = {
          x: glyph.tempData['zhe2_end'].x + deltaX,
          y: glyph.tempData['zhe2_end'].y + deltaY,
        }
        jointsMap['pie_start'] = {
          x: glyph.tempData['pie_start'].x + deltaX,
          y: glyph.tempData['pie_start'].y + deltaY,
        }
        jointsMap['pie_bend'] = {
          x: glyph.tempData['pie_bend'].x + deltaX,
          y: glyph.tempData['pie_bend'].y + deltaY,
        }
        jointsMap['pie_end'] = {
          x: glyph.tempData['pie_end'].x + deltaX,
          y: glyph.tempData['pie_end'].y + deltaY,
        }
        break
      }
      case 'pie_start': {
        jointsMap['zhe2_end'] = {
          x: glyph.tempData['zhe2_end'].x + deltaX,
          y: glyph.tempData['zhe2_end'].y + deltaY,
        }
        jointsMap['pie_start'] = {
          x: glyph.tempData['pie_start'].x + deltaX,
          y: glyph.tempData['pie_start'].y + deltaY,
        }
        jointsMap['pie_bend'] = {
          x: glyph.tempData['pie_bend'].x + deltaX,
          y: glyph.tempData['pie_bend'].y + deltaY,
        }
        jointsMap['pie_end'] = {
          x: glyph.tempData['pie_end'].x + deltaX,
          y: glyph.tempData['pie_end'].y + deltaY,
        }
        break
      }
      case 'pie_bend': {
        jointsMap['pie_bend'] = {
          x: glyph.tempData['pie_bend'].x,
          y: glyph.tempData['pie_bend'].y + deltaY,
        }
        break
      }
      case 'pie_end': {
        jointsMap['pie_end'] = {
          x: glyph.tempData['pie_end'].x + deltaX,
          y: glyph.tempData['pie_end'].y + deltaY,
        }
        const newBend = getBend(jointsMap['pie_start'], jointsMap['pie_end'], glyph.tempData.pie_bendCursor)
        jointsMap['pie_bend'] = {
          x: newBend.x,
          y: newBend.y,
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
    glyph.tempData.pie_bendCursor = glyph.getParam('撇-弯曲游标')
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
    glyph.setParam('横-水平延伸', _params.heng_horizontalSpan)
    glyph.setParam('横-竖直延伸', _params.heng_verticalSpan)
    glyph.setParam('折1-水平延伸', _params.zhe1_horizontalSpan)
    glyph.setParam('折1-竖直延伸', _params.zhe1_verticalSpan)
    glyph.setParam('折2-水平延伸', _params.zhe2_horizontalSpan)
    glyph.setParam('折2-竖直延伸', _params.zhe2_verticalSpan)
    glyph.setParam('撇-水平延伸', _params.pie_horizontalSpan)
    glyph.setParam('撇-竖直延伸', _params.pie_verticalSpan)
    glyph.setParam('撇-弯曲游标', _params.pie_bendCursor)
    glyph.tempData = null
  }
}

const updateSkeletonListener_after_bind_heng_zhe_zhe_pie = (glyph: CustomGlyph) => {
  const getJointsMap = (data) => {
    const { draggingJoint, deltaX, deltaY } = data
    const jointsMap = Object.assign({}, glyph.tempData)
    switch (draggingJoint.name) {
      case 'heng_end': {
        jointsMap['heng_end'] = {
          x: glyph.tempData['heng_end'].x + deltaX,
          y: glyph.tempData['heng_end'].y + deltaY,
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
        jointsMap['pie_start'] = {
          x: glyph.tempData['pie_start'].x + deltaX,
          y: glyph.tempData['pie_start'].y + deltaY,
        }
        jointsMap['pie_bend'] = {
          x: glyph.tempData['pie_bend'].x + deltaX,
          y: glyph.tempData['pie_bend'].y + deltaY,
        }
        jointsMap['pie_end'] = {
          x: glyph.tempData['pie_end'].x + deltaX,
          y: glyph.tempData['pie_end'].y + deltaY,
        }
        break
      }
      case 'zhe1_start': {
        jointsMap['heng_end'] = {
          x: glyph.tempData['heng_end'].x + deltaX,
          y: glyph.tempData['heng_end'].y + deltaY,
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
        jointsMap['pie_start'] = {
          x: glyph.tempData['pie_start'].x + deltaX,
          y: glyph.tempData['pie_start'].y + deltaY,
        }
        jointsMap['pie_bend'] = {
          x: glyph.tempData['pie_bend'].x + deltaX,
          y: glyph.tempData['pie_bend'].y + deltaY,
        }
        jointsMap['pie_end'] = {
          x: glyph.tempData['pie_end'].x + deltaX,
          y: glyph.tempData['pie_end'].y + deltaY,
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
        jointsMap['pie_start'] = {
          x: glyph.tempData['pie_start'].x + deltaX,
          y: glyph.tempData['pie_start'].y + deltaY,
        }
        jointsMap['pie_bend'] = {
          x: glyph.tempData['pie_bend'].x + deltaX,
          y: glyph.tempData['pie_bend'].y + deltaY,
        }
        jointsMap['pie_end'] = {
          x: glyph.tempData['pie_end'].x + deltaX,
          y: glyph.tempData['pie_end'].y + deltaY,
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
        jointsMap['pie_start'] = {
          x: glyph.tempData['pie_start'].x + deltaX,
          y: glyph.tempData['pie_start'].y + deltaY,
        }
        jointsMap['pie_bend'] = {
          x: glyph.tempData['pie_bend'].x + deltaX,
          y: glyph.tempData['pie_bend'].y + deltaY,
        }
        jointsMap['pie_end'] = {
          x: glyph.tempData['pie_end'].x + deltaX,
          y: glyph.tempData['pie_end'].y + deltaY,
        }
        break
      }
      case 'zhe2_end': {
        jointsMap['zhe2_end'] = {
          x: glyph.tempData['zhe2_end'].x + deltaX,
          y: glyph.tempData['zhe2_end'].y + deltaY,
        }
        jointsMap['pie_start'] = {
          x: glyph.tempData['pie_start'].x + deltaX,
          y: glyph.tempData['pie_start'].y + deltaY,
        }
        jointsMap['pie_bend'] = {
          x: glyph.tempData['pie_bend'].x + deltaX,
          y: glyph.tempData['pie_bend'].y + deltaY,
        }
        jointsMap['pie_end'] = {
          x: glyph.tempData['pie_end'].x + deltaX,
          y: glyph.tempData['pie_end'].y + deltaY,
        }
        break
      }
      case 'pie_start': {
        jointsMap['zhe2_end'] = {
          x: glyph.tempData['zhe2_end'].x + deltaX,
          y: glyph.tempData['zhe2_end'].y + deltaY,
        }
        jointsMap['pie_start'] = {
          x: glyph.tempData['pie_start'].x + deltaX,
          y: glyph.tempData['pie_start'].y + deltaY,
        }
        jointsMap['pie_bend'] = {
          x: glyph.tempData['pie_bend'].x + deltaX,
          y: glyph.tempData['pie_bend'].y + deltaY,
        }
        jointsMap['pie_end'] = {
          x: glyph.tempData['pie_end'].x + deltaX,
          y: glyph.tempData['pie_end'].y + deltaY,
        }
        break
      }
      case 'pie_bend': {
        jointsMap['pie_bend'] = {
          x: glyph.tempData['pie_bend'].x,
          y: glyph.tempData['pie_bend'].y + deltaY,
        }
        break
      }
      case 'pie_end': {
        jointsMap['pie_end'] = {
          x: glyph.tempData['pie_end'].x + deltaX,
          y: glyph.tempData['pie_end'].y + deltaY,
        }
        const newBend = getBend(jointsMap['pie_start'], jointsMap['pie_end'], glyph.tempData.pie_bendCursor)
        jointsMap['pie_bend'] = {
          x: newBend.x,
          y: newBend.y,
        }
        break
      }
    }
    return jointsMap
  }

  glyph.onSkeletonDragStart = (data) => {
    const { draggingJoint } = data
    glyph.tempData = {}
    glyph.tempData.pie_bendCursor = glyph.getParam('撇-弯曲游标')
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
    glyph.setParam('横-水平延伸', _params.heng_horizontalSpan)
    glyph.setParam('横-竖直延伸', _params.heng_verticalSpan)
    glyph.setParam('折1-水平延伸', _params.zhe1_horizontalSpan)
    glyph.setParam('折1-竖直延伸', _params.zhe1_verticalSpan)
    glyph.setParam('折2-水平延伸', _params.zhe2_horizontalSpan)
    glyph.setParam('折2-竖直延伸', _params.zhe2_verticalSpan)
    glyph.setParam('撇-水平延伸', _params.pie_horizontalSpan)
    glyph.setParam('撇-竖直延伸', _params.pie_verticalSpan)
    glyph.setParam('撇-弯曲游标', _params.pie_bendCursor)
    glyph.tempData = null
  }
}

const updateParamsByJoints = (_params, glyph) => {
  const { heng_horizontalSpan, heng_verticalSpan, zhe1_horizontalSpan, zhe1_verticalSpan, zhe2_horizontalSpan, zhe2_verticalSpan, pie_horizontalSpan, pie_verticalSpan, pie_bendCursor } = _params
  glyph.setParam('横-水平延伸', heng_horizontalSpan)
  glyph.setParam('横-竖直延伸', heng_verticalSpan)
  glyph.setParam('折1-水平延伸', zhe1_horizontalSpan)
  glyph.setParam('折1-竖直延伸', zhe1_verticalSpan)
  glyph.setParam('折2-水平延伸', zhe2_horizontalSpan)
  glyph.setParam('折2-竖直延伸', zhe2_verticalSpan)
  glyph.setParam('撇-水平延伸', pie_horizontalSpan)
  glyph.setParam('撇-竖直延伸', pie_verticalSpan)
  glyph.setParam('撇-弯曲游标', pie_bendCursor)
}

export {
  instanceBasicGlyph_heng_zhe_zhe_pie,
  bindSkeletonGlyph_heng_zhe_zhe_pie,
  updateSkeletonListener_after_bind_heng_zhe_zhe_pie,
  updateSkeletonListener_before_bind_heng_zhe_zhe_pie,
  computeParamsByJoints,
  updateParamsByJoints,
}