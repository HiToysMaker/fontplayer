import { CustomGlyph } from "@/core/instance/CustomGlyph";
import { instanceManager } from "@/core/instance/InstanceManager";
import { ICustomGlyph } from "@/core/types";
import { refline, range } from "@/utils/glyph";
import { FP } from "@/core/script/FPUtils";
import { applySkeletonTransformation, glyphSkeletonBind } from "@/features/glyphSkeletonBind";
import { updateSkeletonTransformation } from "@/templates/kai/skeletonTransformation";
import { minSegment, maxSegment } from "./constants";
// 横折弯的骨架转骨骼函数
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


const instanceBasicGlyph_heng_zhe_wan = (plainGlyph: ICustomGlyph, glyphInstance?: CustomGlyph) => {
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
    zhe_horizontalSpan: glyph.getParam('折-水平延伸'),
    zhe_verticalSpan: glyph.getParam('折-竖直延伸'),
    wan_length: glyph.getParam('弯-长度'),
    skeletonRefPos: glyph.getParam('参考位置'),
    weight: glyph.getParam('字重') || 40,
  }

  updateGlyphByParams(params, glyph)

  return
}

const bindSkeletonGlyph_heng_zhe_wan = (plainGlyph: ICustomGlyph) => {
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
    heng_horizontalSpan,
    heng_verticalSpan,
    zhe_horizontalSpan,
    zhe_verticalSpan,
    wan_length,
    skeletonRefPos,
    weight,
  } = params

  const { ox : _ox, oy : _oy } = glyph._glyph.skeleton

  const ox = 500
  const oy = 500
  const x0 = 300 + _ox || 0
  const y0 = 345 + _oy || 0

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

  // 折
  const zhe_start = new FP.Joint(
    'zhe_start',
    {
      x: heng_end.x,
      y: heng_end.y,
    },
  )
  const zhe_end = new FP.Joint(
    'zhe_end',
    {
      x: zhe_start.x - zhe_horizontalSpan,
      y: zhe_start.y + zhe_verticalSpan,
    },
  )

  // 弯
  const wan_start = new FP.Joint(
    'wan_start',
    {
      x: zhe_start.x - zhe_horizontalSpan,
      y: zhe_start.y + zhe_verticalSpan,
    },
  )
  const wan_end = new FP.Joint(
    'wan_end',
    {
      x: wan_start.x + wan_length,
      y: wan_start.y,
    },
  )

  glyph.addJoint(heng_start)
  glyph.addJoint(heng_end)
  glyph.addJoint(zhe_start)
  glyph.addJoint(zhe_end)
  glyph.addJoint(wan_start)
  glyph.addJoint(wan_end)

  const skeleton = {
    heng_start,
    heng_end,
    zhe_start,
    zhe_end,
    wan_start,
    wan_end,
  }

  glyph.addRefLine(refline(heng_start, heng_end))
  glyph.addRefLine(refline(zhe_start, zhe_end))
  glyph.addRefLine(refline(wan_start, wan_end))

  glyph.getSkeleton = () => {
    return skeleton
  }
}

const computeParamsByJoints = (jointsMap, glyph) => {
  const { heng_start, heng_end, zhe_start, zhe_end, wan_start, wan_end } = jointsMap
  const heng_horizontalSpan_range = glyph.getParamRange('横-水平延伸')
  const heng_verticalSpan_range = glyph.getParamRange('横-竖直延伸')
  const zhe_horizontal_span_range = glyph.getParamRange('折-水平延伸')
  const zhe_vertical_span_range = glyph.getParamRange('折-竖直延伸')
  const wan_length_range = glyph.getParamRange('弯-长度')
  const heng_horizontalSpan = range(heng_end.x - heng_start.x, heng_horizontalSpan_range)
  const heng_verticalSpan = range(heng_start.y - heng_end.y, heng_verticalSpan_range)
  const zhe_horizontalSpan = range(zhe_start.x - zhe_end.x, zhe_horizontal_span_range)
  const zhe_verticalSpan = range(zhe_end.y - zhe_start.y, zhe_vertical_span_range)
  const wan_length = range(wan_end.x - wan_start.x, wan_length_range)
  return {
    heng_horizontalSpan,
    heng_verticalSpan,
    zhe_horizontalSpan,
    zhe_verticalSpan,
    wan_length,
    skeletonRefPos: glyph.getParam('参考位置'),
    weight: glyph.getParam('字重') || 40,
  }
}

const updateSkeletonListener_before_bind_heng_zhe_wan = (glyph: CustomGlyph) => {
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
        jointsMap['zhe_start'] = {
          x: glyph.tempData['zhe_start'].x + deltaX,
          y: glyph.tempData['zhe_start'].y + deltaY,
        }
        jointsMap['zhe_end'] = {
          x: glyph.tempData['zhe_end'].x + deltaX,
          y: glyph.tempData['zhe_end'].y + deltaY,
        }
        jointsMap['wan_start'] = {
          x: glyph.tempData['wan_start'].x + deltaX,
          y: glyph.tempData['wan_start'].y + deltaY,
        }
        jointsMap['wan_end'] = {
          x: glyph.tempData['wan_end'].x + deltaX,
          y: glyph.tempData['wan_end'].y + deltaY,
        }
        break
      }
      case 'zhe_start': {
        jointsMap['heng_end'] = {
          x: glyph.tempData['heng_end'].x + deltaX,
          y: glyph.tempData['heng_end'].y + deltaY,
        }
        jointsMap['zhe_start'] = {
          x: glyph.tempData['zhe_start'].x + deltaX,
          y: glyph.tempData['zhe_start'].y + deltaY,
        }
        jointsMap['zhe_end'] = {
          x: glyph.tempData['zhe_end'].x + deltaX,
          y: glyph.tempData['zhe_end'].y + deltaY,
        }
        jointsMap['wan_start'] = {
          x: glyph.tempData['wan_start'].x + deltaX,
          y: glyph.tempData['wan_start'].y + deltaY,
        }
        jointsMap['wan_end'] = {
          x: glyph.tempData['wan_end'].x + deltaX,
          y: glyph.tempData['wan_end'].y + deltaY,
        }
        break
      }
      case 'zhe_end': {
        jointsMap['zhe_end'] = {
          x: glyph.tempData['zhe_end'].x + deltaX,
          y: glyph.tempData['zhe_end'].y + deltaY,
        }
        jointsMap['wan_start'] = {
          x: glyph.tempData['wan_start'].x + deltaX,
          y: glyph.tempData['wan_start'].y + deltaY,
        }
        jointsMap['wan_end'] = {
          x: glyph.tempData['wan_end'].x + deltaX,
          y: glyph.tempData['wan_end'].y + deltaY,
        }
        break
      }
      case 'wan_start': {
        jointsMap['zhe_end'] = {
          x: glyph.tempData['zhe_end'].x + deltaX,
          y: glyph.tempData['zhe_end'].y + deltaY,
        }
        jointsMap['wan_start'] = {
          x: glyph.tempData['wan_start'].x + deltaX,
          y: glyph.tempData['wan_start'].y + deltaY,
        }
        jointsMap['wan_end'] = {
          x: glyph.tempData['wan_end'].x + deltaX,
          y: glyph.tempData['wan_end'].y + deltaY,
        }
        break
      }
      case 'wan_end': {
        jointsMap['wan_end'] = {
          x: glyph.tempData['wan_end'].x + deltaX,
          y: glyph.tempData['wan_end'].y,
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
    glyph.setParam('横-水平延伸', _params.heng_horizontalSpan)
    glyph.setParam('横-竖直延伸', _params.heng_verticalSpan)
    glyph.setParam('折-水平延伸', _params.zhe_horizontalSpan)
    glyph.setParam('折-竖直延伸', _params.zhe_verticalSpan)
    glyph.setParam('弯-长度', _params.wan_length)
    glyph.tempData = null
  }
}

const updateSkeletonListener_after_bind_heng_zhe_wan = (glyph: CustomGlyph) => {
  const getJointsMap = (data) => {
    const { draggingJoint, deltaX, deltaY } = data
    const jointsMap = Object.assign({}, glyph.tempData)
    switch (draggingJoint.name) {
      case 'heng_end': {
        jointsMap['heng_end'] = {
          x: glyph.tempData['heng_end'].x + deltaX,
          y: glyph.tempData['heng_end'].y + deltaY,
        }
        jointsMap['zhe_start'] = {
          x: glyph.tempData['zhe_start'].x + deltaX,
          y: glyph.tempData['zhe_start'].y + deltaY,
        }
        jointsMap['zhe_end'] = {
          x: glyph.tempData['zhe_end'].x + deltaX,
          y: glyph.tempData['zhe_end'].y + deltaY,
        }
        jointsMap['wan_start'] = {
          x: glyph.tempData['wan_start'].x + deltaX,
          y: glyph.tempData['wan_start'].y + deltaY,
        }
        jointsMap['wan_end'] = {
          x: glyph.tempData['wan_end'].x + deltaX,
          y: glyph.tempData['wan_end'].y + deltaY,
        }
        break
      }
      case 'zhe_start': {
        jointsMap['heng_end'] = {
          x: glyph.tempData['heng_end'].x + deltaX,
          y: glyph.tempData['heng_end'].y + deltaY,
        }
        jointsMap['zhe_start'] = {
          x: glyph.tempData['zhe_start'].x + deltaX,
          y: glyph.tempData['zhe_start'].y + deltaY,
        }
        jointsMap['zhe_end'] = {
          x: glyph.tempData['zhe_end'].x + deltaX,
          y: glyph.tempData['zhe_end'].y + deltaY,
        }
        jointsMap['wan_start'] = {
          x: glyph.tempData['wan_start'].x + deltaX,
          y: glyph.tempData['wan_start'].y + deltaY,
        }
        jointsMap['wan_end'] = {
          x: glyph.tempData['wan_end'].x + deltaX,
          y: glyph.tempData['wan_end'].y + deltaY,
        }
        break
      }
      case 'zhe_end': {
        jointsMap['zhe_end'] = {
          x: glyph.tempData['zhe_end'].x + deltaX,
          y: glyph.tempData['zhe_end'].y + deltaY,
        }
        jointsMap['wan_start'] = {
          x: glyph.tempData['wan_start'].x + deltaX,
          y: glyph.tempData['wan_start'].y + deltaY,
        }
        jointsMap['wan_end'] = {
          x: glyph.tempData['wan_end'].x + deltaX,
          y: glyph.tempData['wan_end'].y + deltaY,
        }
        break
      }
      case 'wan_start': {
        jointsMap['zhe_end'] = {
          x: glyph.tempData['zhe_end'].x + deltaX,
          y: glyph.tempData['zhe_end'].y + deltaY,
        }
        jointsMap['wan_start'] = {
          x: glyph.tempData['wan_start'].x + deltaX,
          y: glyph.tempData['wan_start'].y + deltaY,
        }
        jointsMap['wan_end'] = {
          x: glyph.tempData['wan_end'].x + deltaX,
          y: glyph.tempData['wan_end'].y + deltaY,
        }
        break
      }
      case 'wan_end': {
        jointsMap['wan_end'] = {
          x: glyph.tempData['wan_end'].x + deltaX,
          y: glyph.tempData['wan_end'].y,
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
    glyph.setParam('横-水平延伸', _params.heng_horizontalSpan)
    glyph.setParam('横-竖直延伸', _params.heng_verticalSpan)
    glyph.setParam('折-水平延伸', _params.zhe_horizontalSpan)
    glyph.setParam('折-竖直延伸', _params.zhe_verticalSpan)
    glyph.setParam('弯-长度', _params.wan_length)
    glyph.tempData = null
  }
}

const updateParamsByJoints = (_params, glyph) => {
  const { heng_horizontalSpan, heng_verticalSpan, zhe_horizontalSpan, zhe_verticalSpan, wan_length } = _params
  glyph.setParam('横-水平延伸', heng_horizontalSpan)
  glyph.setParam('横-竖直延伸', heng_verticalSpan)
  glyph.setParam('折-水平延伸', zhe_horizontalSpan)
  glyph.setParam('折-竖直延伸', zhe_verticalSpan)
  glyph.setParam('弯-长度', wan_length)
}

export {
  instanceBasicGlyph_heng_zhe_wan,
  bindSkeletonGlyph_heng_zhe_wan,
  updateSkeletonListener_after_bind_heng_zhe_wan,
  updateSkeletonListener_before_bind_heng_zhe_wan,
  computeParamsByJoints,
  updateParamsByJoints,
}