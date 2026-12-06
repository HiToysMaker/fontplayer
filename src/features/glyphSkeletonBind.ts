import { getBound } from "../utils/math";
import { bakeComponentTransformIntoPoints } from "@/core/utils/math";
import { CustomGlyph } from "@/core/instance/CustomGlyph";
import { instanceManager } from "@/core/instance/InstanceManager";
import { executeGlyphScript } from "@/core/script/ScriptExecutor";
import type { IPenComponent, IGlyphComponent, ICustomGlyph, IRefLine, IJoint } from "@/core/types";
import {
  buildSampledBindData,
  ensurePointsBonesMap,
  getTransformBuffer,
  getSamplePoint,
  toPersistableBindData,
  releaseStoredBindRuntimeData,
  invalidatePointsBonesMap,
  SAMPLE_TOTAL,
  type Bone,
  type SampledSkeletonBindData,
  type SampledPointBinding,
} from "./skeletonSampling";
import {
  applyFittedSamplesToComponents,
  applyPolylineSamplesToComponents,
  applyOutlineOffsetDeformation,
  buildOutlineOffsetBindData,
  buildRibbonOutline,
  migrateOutlineOffsetBindData,
  smoothSamplePositions,
  transformSamplesWithBones,
} from "./skeletonFitting";
import { measurePenComponentsWeight } from "./glyphWeight";

// ── 拖拽预览模式 ──
// 拖拽过程中跳过曲线拟合, 用采样折线渲染阶段性效果; 松手后由 drag end 恢复拟合
let _previewTransform = false

export function setSkeletonTransformPreview(on: boolean): void {
  _previewTransform = on
}

export function isSkeletonTransformPreview(): boolean {
  return _previewTransform
}

// 导入所有笔画的skeletonToBones函数
import { skeletonToBones_heng } from "@/templates/kai/skeletonBones"
import { skeletonToBones_shu } from "@/templates/kai/skeletonBones"
import { skeletonToBones_pie } from "@/templates/kai/skeletonBones"
import { skeletonToBones_na } from "@/templates/kai/skeletonBones"
import { skeletonToBones_dian } from "@/templates/kai/skeletonBones"
import { skeletonToBones_tiao } from "@/templates/kai/skeletonBones"
import { skeletonToBones_heng_gou } from "@/templates/kai/skeletonBones"
import { skeletonToBones_ping_na } from "@/templates/kai/skeletonBones"
import { skeletonToBones_tiao_na } from "@/templates/kai/skeletonBones"
import { skeletonToBones_pie_dian } from "@/templates/kai/skeletonBones"
import { skeletonToBones_pie_tiao } from "@/templates/kai/skeletonBones"
import { skeletonToBones_heng_pie_wan_gou } from "@/templates/kai/skeletonBones"
import { skeletonToBones_xie_gou } from "@/templates/kai/skeletonBones"
import { skeletonToBones_shu_zhe } from "@/templates/kai/skeletonBones"
import { skeletonToBones_shu_wan_gou } from "@/templates/kai/skeletonBones"
import { skeletonToBones_shu_wan } from "@/templates/kai/skeletonBones"
import { skeletonToBones_shu_tiao } from "@/templates/kai/skeletonBones"
import { skeletonToBones_shu_pie } from "@/templates/kai/skeletonBones"
import { skeletonToBones_heng_zhe_tiao } from "@/templates/kai/skeletonBones"
import { skeletonToBones_heng_zhe2 } from "@/templates/kai/skeletonBones"
import { skeletonToBones_heng_zhe_wan } from "@/templates/kai/skeletonBones"
import { skeletonToBones_er_heng_zhe } from "@/templates/kai/skeletonBones"
import { skeletonToBones_heng_zhe } from "@/templates/kai/skeletonBones"
import { skeletonToBones_heng_zhe_zhe_wan_gou } from "@/templates/kai/skeletonBones"
import { skeletonToBones_heng_zhe_wan_gou } from "@/templates/kai/skeletonBones"
import { skeletonToBones_heng_wan_gou } from "@/templates/kai/skeletonBones"
import { skeletonToBones_heng_zhe_gou } from "@/templates/kai/skeletonBones"
import { skeletonToBones_heng_pie } from "@/templates/kai/skeletonBones"
import { skeletonToBones_heng_zhe_zhe_pie } from "@/templates/kai/skeletonBones"
import { skeletonToBones_shu_zhe_zhe_gou } from "@/templates/kai/skeletonBones"
import { skeletonToBones_shu_gou } from "@/templates/kai/skeletonBones"
import { skeletonToBones_wan_gou } from "@/templates/kai/skeletonBones"

// 与原工程 stores/global.ts 保持一致
const maxSegment = 5
const minSegment = 3
const skeletonThreshold = 1

// Bone 和 SampledPointBinding 类型从 skeletonSampling 导入
// 保持 PointBinding 别名用于向后兼容
type PointBinding = SampledPointBinding

// 骨架类型
type SkeletonType = 'line' | 'curve' | 'heng' | 'shu' | 'pie' | 'na' |
  'heng_gou' | 'shu_pie' | 'heng_pie' | 'heng_na' | 'shu_gou' |
  'heng_zhe' | 'shu_zhe' | 'heng_wan_gou' | 'shu_wan' | 'tiao_na' |
  'pie_tiao' | 'pie_dian' | 'heng_pie_wan_gou' | 'heng_zhe_wan_gou' |
  'heng_zhe_zhe_wan_gou' | 'heng_zhe_zhe_pie' | 'shu_zhe_zhe_gou' |
  'heng_zhe_tiao' | 'heng_zhe_wan' | 'heng_zhe_gou' | 'heng_zhe_pie' |
  'er_heng_zhe' | 'heng_zhe2' | 'shu_tiao' | 'shu_wan_gou' | 'xie_gou' |
  'wan_gou' | 'dian' | 'tiao' | 'ping_na';

/**
 * 绑定前烘焙: 把每支钢笔组件的组件级变换(移动/缩放/旋转/翻转)按渲染器语义烘焙进
 * value.points 并归一化组件(盒=新包围盒、rotation=0、flip 归零)。
 * 烘焙后"原始 points == 字形空间", 采样/拟合写回/自由编辑/笔刷全部自然正确。
 * 无需烘焙的组件(无有效变换)原样跳过。
 */
function bakePenComponentTransformsIntoPoints(penComponents: IGlyphComponent[]): void {
  for (const comp of penComponents) {
    // 锁定保护: 锁定的笔不做烘焙 (保持其点与盒原样)
    if ((comp as any).lock) continue
    const penValue = comp.value as unknown as IPenComponent
    const baked = bakeComponentTransformIntoPoints(penValue.points as Array<{ x: number; y: number }>, {
      x: (comp as any).x,
      y: (comp as any).y,
      w: (comp as any).w,
      h: (comp as any).h,
      rotation: (comp as any).rotation,
      flipX: (comp as any).flipX,
      flipY: (comp as any).flipY,
    })
    if (!baked) continue
    penValue.points = baked.points as any
    ;(comp as any).x = baked.x
    ;(comp as any).y = baked.y
    ;(comp as any).w = baked.w
    ;(comp as any).h = baked.h
    ;(comp as any).rotation = 0
    ;(comp as any).flipX = false
    ;(comp as any).flipY = false
    // 关键: 清轮廓缓存 —— 烘焙改写了 points, 缓存的 contour/preview 已过期;
    // 若不清, 引入字符后列表预览/导出可能复用旧轮廓(位置/形状错误)
    ;(penValue as any).contour = undefined
    ;(penValue as any).preview = undefined
    ;(penValue as any).contour2 = undefined
  }
}

const glyphSkeletonBind = (glyph: CustomGlyph) => {
  const skeleton = glyph.getSkeleton();
  const components = glyph.components;

  // 处理所有Pen类型的组件
  const penComponents = components.filter(comp => comp.type === 'pen') as IGlyphComponent[];
  if (penComponents.length === 0) {
    if (import.meta.env.DEV) { console.warn('No pen components found') };
    return;
  }

  // 烘焙钢笔组件变换进 points(渲染器语义), 归一化组件盒 —— 修复移动/缩放/旋转钢笔后绑定位置错误
  bakePenComponentTransformsIntoPoints(penComponents)

  // 阶段一：骨架分析
  const bones = skeletonToBones(skeleton);

  // 阶段二：密集采样 + 构建绑定数据
  const bindData = buildSampledBindData(penComponents, bones, SAMPLE_TOTAL);

  if (import.meta.env.DEV) {
    const boundsOf = (pts: any[]) => {
      let minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity
      for (const p of pts) {
        if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x
        if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y
      }
      return 'x[' + minX.toFixed(1) + ',' + maxX.toFixed(1) + '] y[' + minY.toFixed(1) + ',' + maxY.toFixed(1) + ']'
    }
    for (const pc of penComponents) {
      const pts = (pc.value as any)?.points
      console.log('[SampledBind] glyphSkeletonBind sampling pen ' + pc.uuid +
        ' n=' + (pts?.length || 0) + ' ' + boundsOf(pts || []))
    }
    const flat = bindData.samplePoints
    const samplePts: Array<{x:number;y:number}> = []
    for (let i = 0; i < flat.length / 2; i++) {
      samplePts.push({ x: flat[i * 2], y: flat[i * 2 + 1] })
    }
    console.log('[SampledBind] glyphSkeletonBind samples n=' + (flat.length / 2) + ' ' + boundsOf(samplePts))
  }

  if (bindData.samplePoints.length === 0) {
    if (import.meta.env.DEV) { console.warn('No pen component points found for sampling') };
    return;
  }

  // 惰性计算骨骼绑定映射
  const pointsBonesMap = ensurePointsBonesMap(bindData, calculatePointBones);

  // 构建向后兼容的存储结构
  // originalPoints: 将扁平数组展开为对象数组（供 weightSetting 等读取）
  const originalPoints: Array<{ x: number; y: number }> = []
  for (let i = 0; i < bindData.samplePoints.length / 2; i++) {
    originalPoints.push(getSamplePoint(bindData.samplePoints, i))
  }

  const skeletonType = detectSkeletonType(skeleton)

  // 参数化轮廓细节迁移绑定: 由骨架参考线 + 字重构建圆帽带子轮廓
  const reflines = (glyph as any).getRefLines?.() ?? []
  const joints = (glyph as any).getJoints?.() ?? []
  const weight = (glyph as any).getParam?.('字重') || 50
  const ribbon = buildRibbonOutline(reflines, joints, weight)
  const outlineOffsetData =
    ribbon.segments.length > 0 ? buildOutlineOffsetBindData(bindData.samplePoints, ribbon) : null

  // 存储绑定信息（向后兼容字段名）
  const storedBindData = {
    bones,
    pointsBonesMap,
    originalPoints,
    skeletonType,
    componentPointRanges: bindData.componentSampleRanges,
    // 新增：采样绑定数据内部引用
    _sampleBindData: bindData,
    // 新增：参数化轮廓细节迁移绑定 (存在时 applySkeletonTransformation 优先使用)
    _outlineOffsetData: outlineOffsetData,
  }

  // 存储到 glyph wrapper
  ;(glyph as any).skeletonBindData = storedBindData

  // 存储到 raw glyph skeleton
  if ((glyph as any)._glyph.skeleton) {
    ;(glyph as any)._glyph.skeleton.skeletonBindData = storedBindData
  }

  return {
    bones,
    pointsBonesMap,
  }
};

// 检测骨架类型
function detectSkeletonType(skeleton: any): SkeletonType {
  const jointNames = Object.keys(skeleton);
  
  if (jointNames.includes('start') && jointNames.includes('end') && !jointNames.includes('bend')) {
    // 只有start和end，判断是横还是竖
    const start = skeleton.start;
    const end = skeleton.end;
    const dx = Math.abs(end.x - start.x);
    const dy = Math.abs(end.y - start.y);
    
    // return dx > dy ? 'horizontal' : 'vertical';
    return 'line'
  } else if (jointNames.includes('start') && jointNames.includes('bend') && jointNames.includes('end')) {
    // 有bend点，判断是撇还是捺
    const start = skeleton.start;
    const bend = skeleton.bend;
    const end = skeleton.end;
    
    // 计算弯曲方向
    const startToBend = { x: bend.x - start.x, y: bend.y - start.y };
    const bendToEnd = { x: end.x - bend.x, y: end.y - bend.y };
    
    // 撇：从右上到左下，捺：从左上到右下
    // 通过比较水平方向的变化来判断
    const startToEndX = end.x - start.x;
    //return startToEndX < 0 ? 'pie' : 'na';
    return 'curve'
  } else if (jointNames.includes('heng_start') && jointNames.includes('heng_end') && jointNames.includes('zhe1_start') && jointNames.includes('zhe1_end') && jointNames.includes('zhe2_start') && jointNames.includes('zhe2_end') && jointNames.includes('wan_start') && jointNames.includes('wan_end') && jointNames.includes('gou_start') && jointNames.includes('gou_end')) {
    // 复合笔画：横折折弯钩类
    return 'heng_zhe_zhe_wan_gou';
  } else if (jointNames.includes('heng_start') && jointNames.includes('heng_end') && jointNames.includes('zhe1_start') && jointNames.includes('zhe1_end') && jointNames.includes('zhe2_start') && jointNames.includes('zhe2_end') && jointNames.includes('pie_start') && jointNames.includes('pie_end')) {
    // 复合笔画：横折折撇类
    return 'heng_zhe_zhe_pie';
  } else if (jointNames.includes('heng1_start') && jointNames.includes('heng1_end') && jointNames.includes('heng2_start') && jointNames.includes('heng2_end') && jointNames.includes('zhe1_start') && jointNames.includes('zhe1_end') && jointNames.includes('zhe2_start') && jointNames.includes('zhe2_end')) {
    // 复合笔画：二横折类
    return 'er_heng_zhe';
  } else if (
    jointNames.includes('heng_start') && jointNames.includes('heng_end') &&
    jointNames.includes('zhe_start') && jointNames.includes('zhe_end') &&
    jointNames.includes('wan_start') && jointNames.includes('wan_end') &&
    jointNames.includes('gou_start') && jointNames.includes('gou_end')) {
    // 复合笔画：横折弯钩类
    return 'heng_zhe_wan_gou';
  } else if (
    jointNames.includes('heng_start') && jointNames.includes('heng_end') &&
    jointNames.includes('zhe_start') && jointNames.includes('zhe_end') &&
    jointNames.includes('wan_start') && jointNames.includes('wan_end')) {
    // 复合笔画：横折弯类
    return 'heng_zhe_wan';
  } else if (jointNames.includes('heng_start') && jointNames.includes('heng_end') && jointNames.includes('zhe_start') && jointNames.includes('zhe_end') && jointNames.includes('gou_start') && jointNames.includes('gou_end')) {
    // 复合笔画：横折钩类
    return 'heng_zhe_gou';
  } else if (jointNames.includes('heng_start') && jointNames.includes('heng_end') && jointNames.includes('zhe_start') && jointNames.includes('zhe_end') && jointNames.includes('tiao_start') && jointNames.includes('tiao_end')) {
    // 复合笔画：横折挑类
    return 'heng_zhe_tiao';
  } else if (jointNames.includes('heng_start') && jointNames.includes('heng_end') && jointNames.includes('zhe_start') && jointNames.includes('zhe_end') && jointNames.includes('pie_start') && jointNames.includes('pie_end')) {
    // 复合笔画：横折撇类
    return 'heng_zhe_pie';
  } else if (jointNames.includes('heng_start') && jointNames.includes('heng_end') && jointNames.includes('pie_start') && jointNames.includes('pie_end') && jointNames.includes('wangou_start') && jointNames.includes('wangou_end')) {
    // 复合笔画：横撇弯钩类
    return 'heng_pie_wan_gou';
  } else if (jointNames.includes('heng_start') && jointNames.includes('heng_end') && jointNames.includes('wan_start') && jointNames.includes('wan_end') && jointNames.includes('gou_start') && jointNames.includes('gou_end')) {
    // 复合笔画：横弯钩类
    return 'heng_wan_gou';
  } else if (jointNames.includes('heng_start') && jointNames.includes('heng_end') && jointNames.includes('pie_start') &&jointNames.includes('pie_bend') && jointNames.includes('pie_end')) {
    // 复合笔画：横撇类
    return 'heng_pie';
  } else if (jointNames.includes('heng_start') && jointNames.includes('heng_end') && jointNames.includes('gou_start') && jointNames.includes('gou_end')) {
    // 复合笔画：横钩类
    return 'heng_gou';
  } else if (jointNames.includes('heng_start') && jointNames.includes('heng_end') && jointNames.includes('zhe_start') && jointNames.includes('zhe_end')) {
    // 复合笔画：横折类
    return 'heng_zhe';
  } else if (jointNames.includes('shu_start') && jointNames.includes('shu_end') && jointNames.includes('zhe1_start') && jointNames.includes('zhe1_end') && jointNames.includes('zhe2_start') && jointNames.includes('zhe2_end') && jointNames.includes('gou_start') && jointNames.includes('gou_end')) {
    // 复合笔画：竖折折钩类
    return 'shu_zhe_zhe_gou';
  } else if (jointNames.includes('shu_start') && jointNames.includes('shu_end') && jointNames.includes('wan_start') && jointNames.includes('wan_end') && jointNames.includes('gou_start') && jointNames.includes('gou_end')) {
    // 复合笔画：竖弯钩类
    return 'shu_wan_gou';
  } else if (jointNames.includes('shu_start') && jointNames.includes('shu_end') && jointNames.includes('gou_start') && jointNames.includes('gou_end')) {
    // 复合笔画：竖钩类
    return 'shu_gou';
  } else if (jointNames.includes('shu_start') && jointNames.includes('shu_end') && jointNames.includes('zhe_start') && jointNames.includes('zhe_end')) {
    // 复合笔画：竖折类
    return 'shu_zhe';
  } else if (jointNames.includes('shu_start') && jointNames.includes('shu_end') && jointNames.includes('wan_start') && jointNames.includes('wan_end')) {
    // 复合笔画：竖弯类
    return 'shu_wan';
  } else if (jointNames.includes('shu_start') && jointNames.includes('shu_end') && jointNames.includes('pie_start') && jointNames.includes('pie_end')) {
    // 复合笔画：竖撇类
    return 'shu_pie';
  } else if (jointNames.includes('shu_start') && jointNames.includes('shu_end') && jointNames.includes('tiao_start') && jointNames.includes('tiao_end')) {
    // 复合笔画：竖挑类
    return 'shu_tiao';
  } else if (jointNames.includes('pie_start') && jointNames.includes('pie_end') && jointNames.includes('tiao_start') && jointNames.includes('tiao_end')) {
    // 复合笔画：撇挑类
    return 'pie_tiao';
  } else if (jointNames.includes('pie_start') && jointNames.includes('pie_end') && jointNames.includes('dian_start') && jointNames.includes('dian_end')) {
    // 复合笔画：撇点类
    return 'pie_dian';
  } else if (jointNames.includes('tiao_start') && jointNames.includes('tiao_end') && jointNames.includes('na_start') && jointNames.includes('na_end')) {
    // 复合笔画：挑捺类
    return 'tiao_na';
  } else if (jointNames.includes('wan_start') && jointNames.includes('wan_end') && jointNames.includes('gou_start') && jointNames.includes('gou_end')) {
    // 复合笔画：弯钩类
    return 'wan_gou';
  } else if (jointNames.includes('xie_start') && jointNames.includes('xie_end') && jointNames.includes('gou_start') && jointNames.includes('gou_end')) {
    // 复合笔画：斜钩类
    return 'xie_gou';
  } else if (jointNames.includes('start') && jointNames.includes('end') && jointNames.includes('bend')) {
    // 点类
    return 'dian';
  } else if (jointNames.includes('start') && jointNames.includes('end')) {
    // 基础笔画：横、竖、撇、捺、挑、平捺
    if (jointNames.includes('heng_start') && jointNames.includes('heng_end')) {
      return 'heng';
    } else if (jointNames.includes('shu_start') && jointNames.includes('shu_end')) {
      return 'shu';
    } else if (jointNames.includes('pie_start') && jointNames.includes('pie_end')) {
      return 'pie';
    } else if (jointNames.includes('na_start') && jointNames.includes('na_end')) {
      return 'na';
    } else if (jointNames.includes('tiao_start') && jointNames.includes('tiao_end')) {
      return 'tiao';
    } else if (jointNames.includes('ping_na_start') && jointNames.includes('ping_na_end')) {
      return 'ping_na';
    }
  }
  
  return 'line'; // 默认
}

// 阶段一：骨架分析 - 将骨架转换为骨骼集合
export function skeletonToBones(skeleton: any): Bone[] {
  const bones: Bone[] = [];
  const jointNames = Object.keys(skeleton);
  
  // 检测骨架类型并调用对应的处理函数
  const skeletonType = detectSkeletonType(skeleton);
  
  if (skeletonType === 'line') {
    // 直线骨架（横、竖）- 离散化为多个骨骼段
    const start = skeleton.start;
    const end = skeleton.end;
    
    // 计算直线总长度
    const totalLength = Math.sqrt((end.x - start.x) ** 2 + (end.y - start.y) ** 2);
    
    // 根据长度确定分段数量，确保每段长度在合理范围内
    const segmentLength = Math.max(20, totalLength / maxSegment); // 每段至少20像素，最多8段
    const segments = Math.max(minSegment, Math.ceil(totalLength / segmentLength)); // 至少3段
    
    for (let i = 0; i < segments; i++) {
      const t1 = i / segments;
      const t2 = (i + 1) / segments;
      
      const p1 = {
        x: start.x + (end.x - start.x) * t1,
        y: start.y + (end.y - start.y) * t1
      };
      const p2 = {
        x: start.x + (end.x - start.x) * t2,
        y: start.y + (end.y - start.y) * t2
      };
      const length = Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2);
      
      const bone: Bone = {
        id: `segment_${i}`,
        start: p1,
        end: p2,
        length,
        bindLength: length,
        uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
        vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
        children: [],
        bindMatrix: createIdentityMatrix(),
        currentMatrix: createIdentityMatrix()
      };
      
      // 设置骨骼层级关系
      if (i > 0) {
        bone.parent = `segment_${i - 1}`;
        bones[i - 1].children.push(bone.id);
      }
      
      bones.push(bone);
    }
    
  } else if (skeletonType === 'curve') {
    // 曲线骨架（撇、捺）- 使用二次贝塞尔曲线
    const start = skeleton.start;
    const bend = skeleton.bend;
    const end = skeleton.end;
    
    // 将贝塞尔曲线离散化为多个骨骼段
    const segments = maxSegment; // 分段数量
    for (let i = 0; i < segments; i++) {
      const t1 = i / segments;
      const t2 = (i + 1) / segments;
      
      const p1 = quadraticBezierPoint(start, bend, end, t1);
      const p2 = quadraticBezierPoint(start, bend, end, t2);
      const length = Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2);
      
      const bone: Bone = {
        id: `segment_${i}`,
        start: p1,
        end: p2,
        length,
        bindLength: length,
        uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
        vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
        children: [],
        bindMatrix: createIdentityMatrix(),
        currentMatrix: createIdentityMatrix()
      };
      
      if (i > 0) {
        bone.parent = `segment_${i - 1}`;
        bones[i - 1].children.push(bone.id);
      }
      
      bones.push(bone);
    }
  } else {
    // 复合笔画 - 调用对应的处理函数
    try {
      const strokeBones = callStrokeSkeletonToBones(skeletonType, skeleton);
      bones.push(...strokeBones);
    } catch (error) {
      if (import.meta.env.DEV) { console.warn(`Failed to process skeleton type ${skeletonType}:`, error) };
      // 回退到默认处理
      return skeletonToBones(skeleton);
    }
  }
  
  // 计算绑定时的变换矩阵
  bones.forEach(bone => {
    if (typeof bone.bindLength !== 'number') {
      bone.bindLength = bone.length;
    }
    bone.bindMatrix = calculateBoneMatrix(bone);
    bone.currentMatrix = [...bone.bindMatrix];
  });
  
  return bones;
}

// 调用对应笔画的骨架转骨骼函数
function callStrokeSkeletonToBones(skeletonType: SkeletonType, skeleton: any): Bone[] {
  try {
    switch (skeletonType) {
      case 'heng_gou':
        return skeletonToBones_heng_gou(skeleton);
      
      case 'shu_pie':
        return skeletonToBones_shu_pie(skeleton);
      
      case 'heng_pie':
        return skeletonToBones_heng_pie(skeleton);
      
      case 'heng_na':
        // 横捺暂时使用捺的处理函数
        return skeletonToBones_na(skeleton);
      
      case 'shu_gou':
        return skeletonToBones_shu_gou(skeleton);
      
      case 'heng_zhe':
        return skeletonToBones_heng_zhe(skeleton);
      
      case 'shu_zhe':
        return skeletonToBones_shu_zhe(skeleton);
      
      case 'heng_wan_gou':
        return skeletonToBones_heng_wan_gou(skeleton);
      
      case 'shu_wan':
        return skeletonToBones_shu_wan(skeleton);
      
      case 'tiao_na':
        return skeletonToBones_tiao_na(skeleton);
      
      case 'pie_tiao':
        return skeletonToBones_pie_tiao(skeleton);
      
      case 'pie_dian':
        return skeletonToBones_pie_dian(skeleton);
      
      case 'heng_pie_wan_gou':
        return skeletonToBones_heng_pie_wan_gou(skeleton);
      
      case 'heng_zhe_wan_gou':
        return skeletonToBones_heng_zhe_wan_gou(skeleton);
      
      case 'heng_zhe_zhe_wan_gou':
        return skeletonToBones_heng_zhe_zhe_wan_gou(skeleton);
      
      case 'heng_zhe_zhe_pie':
        return skeletonToBones_heng_zhe_zhe_pie(skeleton);
      
      case 'shu_zhe_zhe_gou':
        return skeletonToBones_shu_zhe_zhe_gou(skeleton);
      
      case 'heng_zhe_tiao':
        return skeletonToBones_heng_zhe_tiao(skeleton);
      
      case 'heng_zhe_wan':
        return skeletonToBones_heng_zhe_wan(skeleton);
      
      case 'heng_zhe_gou':
        return skeletonToBones_heng_zhe_gou(skeleton);
      
      case 'heng_zhe_pie':
        return skeletonToBones_heng_pie(skeleton);
      
      case 'er_heng_zhe':
        return skeletonToBones_er_heng_zhe(skeleton);
      
      case 'heng_zhe2':
        return skeletonToBones_heng_zhe2(skeleton);
      
      case 'shu_tiao':
        return skeletonToBones_shu_tiao(skeleton);
      
      case 'shu_wan_gou':
        return skeletonToBones_shu_wan_gou(skeleton);
      
      case 'xie_gou':
        return skeletonToBones_xie_gou(skeleton);
      
      case 'wan_gou':
        return skeletonToBones_wan_gou(skeleton);
      
      case 'dian':
        return skeletonToBones_dian(skeleton);
      
      case 'tiao':
        return skeletonToBones_tiao(skeleton);
      
      case 'ping_na':
        return skeletonToBones_ping_na(skeleton);
      
      default:
        if (import.meta.env.DEV) { console.warn(`No specific skeletonToBones function for type: ${skeletonType}`) };
        return [];
    }
  } catch (error) {
    if (import.meta.env.DEV) { console.warn(`Failed to call skeletonToBones for type ${skeletonType}:`, error) };
    return [];
  }
}

// 二次贝塞尔曲线上的点
function quadraticBezierPoint(p0: any, p1: any, p2: any, t: number) {
  const x = (1 - t) ** 2 * p0.x + 2 * (1 - t) * t * p1.x + t ** 2 * p2.x;
  const y = (1 - t) ** 2 * p0.y + 2 * (1 - t) * t * p1.y + t ** 2 * p2.y;
  return { x, y };
}

// 阶段二：从组件中提取控制点
function componentsToPoints(penComponent: IGlyphComponent): Array<{ x: number; y: number }> {
  return (penComponent.value as unknown as IPenComponent).points.map(point => ({
    x: point.x,
    y: point.y
  }));
}

// 阶段二：计算控制点的骨骼绑定
export function calculatePointBones(point: { x: number; y: number }, bones: Bone[], pointIndex: number): PointBinding {
  const binding: PointBinding = {
    pointIndex,
    bones: []
  };
  
  // 验证输入点
  if (!point || typeof point.x !== 'number' || typeof point.y !== 'number' || isNaN(point.x) || isNaN(point.y)) {
    if (import.meta.env.DEV) { console.warn('Invalid point in calculatePointBones:', point) };
    return binding;
  }
  
  // 验证骨骼数组
  if (!bones || bones.length === 0) {
    if (import.meta.env.DEV) { console.warn('No bones available for binding') };
    return binding;
  }
  
  // 计算点到每根骨骼的距离和权重
  const boneWeights: Array<{ boneIndex: number; weight: number; localCoords: { u: number; v: number } }> = [];

  bones.forEach((bone, boneIndex) => {
    // 验证骨骼
    if (!bone || typeof bone.length !== 'number' || isNaN(bone.length) || bone.length <= 0) {
      if (import.meta.env.DEV) { console.warn('Invalid bone in calculatePointBones:', bone) };
      return;
    }
    
    const { distance, localCoords } = pointToBoneDistance(point, bone);
    
    // 验证距离计算结果
    if (typeof distance !== 'number' || isNaN(distance) || distance < 0) {
      if (import.meta.env.DEV) { console.warn('Invalid distance calculated:', distance, 'for point:', point, 'bone:', bone) };
      return;
    }
    
    // 验证局部坐标
    if (!localCoords || typeof localCoords.u !== 'number' || typeof localCoords.v !== 'number' || 
        isNaN(localCoords.u) || isNaN(localCoords.v)) {
      if (import.meta.env.DEV) { console.warn('Invalid local coordinates:', localCoords, 'for point:', point, 'bone:', bone) };
      return;
    }
    
    // 影响半径 = clamp(骨长 × 2, 25, 60):
    // 下限 25 (笔画半宽) 保证细骨骼 (钩 20 单位) 也能覆盖轮廓;
    // 上限 60 (约 1.2× 字重) 防止长骨骼影响域过大, 压缩段权重泄漏到相邻段轮廓
    const threshold = Math.min(Math.max(bone.length * 2, 25), 60);
    
    if (distance <= threshold) {
      // 基于距离的权重计算
      const weight = 1.0 / (distance + 0.001); // 防止除零
      
      // 验证权重
      if (typeof weight !== 'number' || isNaN(weight) || weight < 0) {
        if (import.meta.env.DEV) { console.warn('Invalid weight calculated:', weight, 'for distance:', distance) };
        return;
      }
      
      // 添加衰减函数（在骨骼中部权重最大）
      const u = localCoords.u;
      const falloff = calculateFalloff(u);
      
      // 验证衰减值
      if (typeof falloff !== 'number' || isNaN(falloff) || falloff < 0) {
        if (import.meta.env.DEV) { console.warn('Invalid falloff calculated:', falloff, 'for u:', u) };
        return;
      }
      
      const finalWeight = weight * falloff;
      
      // 验证最终权重
      if (typeof finalWeight !== 'number' || isNaN(finalWeight) || finalWeight < 0) {
        if (import.meta.env.DEV) { console.warn('Invalid final weight:', finalWeight, 'weight:', weight, 'falloff:', falloff) };
        return;
      }
      
      boneWeights.push({
        boneIndex,
        weight: finalWeight,
        localCoords
      });
    } else {
    }
  });
  
  // 如果没有有效的骨骼权重，尝试更宽松的绑定策略
  if (boneWeights.length === 0) {
    if (import.meta.env.DEV) { console.warn(`No valid bone weights found for point ${pointIndex}, trying fallback strategy`) };
    
    // 找到最近的骨骼，即使超出阈值
    let minDistance = Infinity;
    let closestBoneIndex = -1;
    let closestLocalCoords = { u: 0, v: 0 };
    
    bones.forEach((bone, boneIndex) => {
      if (!bone || typeof bone.length !== 'number' || isNaN(bone.length) || bone.length <= 0) {
        return;
      }
      
      const { distance, localCoords } = pointToBoneDistance(point, bone);
      
      if (typeof distance === 'number' && !isNaN(distance) && distance >= 0 && 
          typeof localCoords.u === 'number' && !isNaN(localCoords.u) &&
          typeof localCoords.v === 'number' && !isNaN(localCoords.v)) {
        
        if (distance < minDistance) {
          minDistance = distance;
          closestBoneIndex = boneIndex;
          closestLocalCoords = localCoords;
        }
      }
    });
    
    if (closestBoneIndex >= 0) {
      // 使用简单的权重计算
      const weight = 1.0 / (minDistance + 0.001);
      const falloff = calculateFalloff(closestLocalCoords.u);
      const finalWeight = weight * falloff;
      
      boneWeights.push({
        boneIndex: closestBoneIndex,
        weight: finalWeight,
        localCoords: closestLocalCoords
      });
    }
  }
  
  // 如果仍然没有有效的骨骼权重，返回空绑定
  if (boneWeights.length === 0) {
    if (import.meta.env.DEV) { console.warn(`Still no valid bone weights found for point ${pointIndex} after fallback`) };
    return binding;
  }
  
  // 选择最近的2-4根骨骼
  boneWeights.sort((a, b) => a.weight - b.weight);
  const selectedBones = boneWeights.slice(-Math.min(4, boneWeights.length));
  
  // 归一化权重
  const totalWeight = selectedBones.reduce((sum, bone) => {
    if (typeof bone.weight !== 'number' || isNaN(bone.weight)) {
      if (import.meta.env.DEV) { console.warn('Invalid bone weight in normalization:', bone.weight) };
      return sum;
    }
    return sum + bone.weight;
  }, 0);
  
  // 验证总权重
  if (totalWeight <= 0 || isNaN(totalWeight)) {
    if (import.meta.env.DEV) { console.warn('Invalid total weight:', totalWeight, 'selectedBones:', selectedBones) };
    // 如果总权重无效，给每个骨骼分配相等的权重
    selectedBones.forEach(bone => {
      bone.weight = 1.0 / selectedBones.length;
    });
  } else {
    selectedBones.forEach(bone => {
      bone.weight /= totalWeight;
    });
  }
  
  binding.bones = selectedBones;
  return binding;
}

// 计算衰减函数 - 放宽条件
function calculateFalloff(u: number): number {
  // 验证输入
  if (typeof u !== 'number' || isNaN(u)) {
    if (import.meta.env.DEV) { console.warn('Invalid u value in calculateFalloff:', u) };
    return 0.5; // 返回中等衰减值而不是0
  }
  
  // 使用更宽松的衰减函数
  // 对于超出[0,1]范围的u值，使用线性衰减而不是直接返回0
  let normalizedU;
  if (u < 0) {
    normalizedU = 0;
  } else if (u > 1) {
    normalizedU = 1;
  } else {
    normalizedU = u;
  }
  
  // 使用更平滑的衰减函数，确保在边界处也有一定的权重
  const result = 1 - 2 * (normalizedU - 0.5) ** 2;
  
  // 验证结果
  if (typeof result !== 'number' || isNaN(result) || result < 0) {
    if (import.meta.env.DEV) { console.warn('Invalid falloff result:', result, 'for u:', u, 'normalizedU:', normalizedU) };
    return 0.5; // 返回中等衰减值
  }
  
  return result;
}

// 计算点到骨骼的距离和局部坐标
function pointToBoneDistance(point: { x: number; y: number }, bone: Bone) {
  const { x, y } = point;
  const { start, end, uAxis, vAxis } = bone;
  
  // 验证输入
  if (!start || !end || !uAxis || !vAxis) {
    if (import.meta.env.DEV) { console.warn('Invalid bone data in pointToBoneDistance:', bone) };
    return { distance: Infinity, localCoords: { u: 0, v: 0 } };
  }
  
  // 验证坐标
  if (isNaN(x) || isNaN(y) || isNaN(start.x) || isNaN(start.y) || 
      isNaN(end.x) || isNaN(end.y) || isNaN(uAxis.x) || isNaN(uAxis.y) || 
      isNaN(vAxis.x) || isNaN(vAxis.y)) {
    if (import.meta.env.DEV) { console.warn('NaN values in pointToBoneDistance:', { x, y, start, end, uAxis, vAxis }) };
    return { distance: Infinity, localCoords: { u: 0, v: 0 } };
  }
  
  // 计算点到骨骼起点的向量
  const toPoint = { x: x - start.x, y: y - start.y };
  
  // 计算在骨骼局部坐标系中的坐标
  const u = toPoint.x * uAxis.x + toPoint.y * uAxis.y;
  const v = toPoint.x * vAxis.x + toPoint.y * vAxis.y;
  
  // 验证计算结果
  if (isNaN(u) || isNaN(v)) {
    if (import.meta.env.DEV) { console.warn('NaN in local coordinates calculation:', { u, v, toPoint, uAxis, vAxis }) };
    return { distance: Infinity, localCoords: { u: 0, v: 0 } };
  }
  
  // 计算到骨骼的最短距离
  let distance: number;
  if (u < 0) {
    // 点在骨骼起点之前
    distance = Math.sqrt((x - start.x) ** 2 + (y - start.y) ** 2);
  } else if (u > bone.length) {
    // 点在骨骼终点之后
    distance = Math.sqrt((x - end.x) ** 2 + (y - end.y) ** 2);
  } else {
    // 点在骨骼投影范围内
    distance = Math.abs(v);
  }
  
  // 验证距离
  if (isNaN(distance) || distance < 0) {
    if (import.meta.env.DEV) { console.warn('Invalid distance calculated:', distance, 'for point:', point, 'bone:', bone) };
    return { distance: Infinity, localCoords: { u: 0, v: 0 } };
  }
  
  return {
    distance,
    localCoords: { u, v }
  };
}

// 工具函数
function normalize(vector: { x: number; y: number }): { x: number; y: number } {
  const length = Math.sqrt(vector.x ** 2 + vector.y ** 2);
  
  if (length === 0 || isNaN(length)) {
    if (import.meta.env.DEV) { console.warn('Cannot normalize zero or NaN vector:', vector) };
    return { x: 1, y: 0 }; // 返回默认方向
  }
  
  const result = { x: vector.x / length, y: vector.y / length };
  return result;
}

function createIdentityMatrix(): number[] {
  return [1, 0, 0, 1, 0, 0]; // 2x3变换矩阵
}

function calculateBoneMatrix(bone: Bone): number[] {
  const { start, end, uAxis, vAxis } = bone;
  
  // 计算骨骼的变换矩阵
  // 矩阵形式：[uAxis.x, vAxis.x, uAxis.y, vAxis.y, start.x, start.y]
  // 这是一个从骨骼局部坐标系到世界坐标系的变换矩阵
  return [uAxis.x, vAxis.x, uAxis.y, vAxis.y, start.x, start.y];
}

// 计算从原始骨骼到新骨骼的变换矩阵
function calculateBoneTransformationMatrix(originalBone: Bone, newBone: Bone): number[] {
  // 计算从原始骨骼局部坐标系到新骨骼局部坐标系的变换
  // 首先将点从原始骨骼局部坐标系变换到世界坐标系
  // 然后从世界坐标系变换到新骨骼局部坐标系
  
  const originalMatrix = originalBone.bindMatrix;
  const newMatrix = calculateBoneMatrix(newBone);
  const bindLength = typeof originalBone.bindLength === 'number'
    ? originalBone.bindLength
    : originalBone.length;
  const targetLength = typeof newBone.length === 'number'
    ? newBone.length
    : bindLength;
  let scale =
    bindLength && Math.abs(bindLength) > 0.001
      ? targetLength / bindLength
      : 1;
  // 钳制缩放: 段长被拖到接近 0 时骨骼完全塌缩, 采样点折叠成尖锐毛刺
  // (与 applyGlyphSkeletonTransformation 的 0.01~100 钳制保持一致)
  if (scale < 0.01) scale = 0.01
  if (scale > 100) scale = 100
  const scaleMatrix = [scale, 0, 0, 1, 0, 0];
  
  // 计算逆变换矩阵
  const invOriginalMatrix = invertMatrix(originalMatrix);
  
  // 组合变换：新矩阵（含尺度） * 逆原始矩阵
  const result = multiplyMatrices(
    multiplyMatrices(newMatrix, scaleMatrix),
    invOriginalMatrix
  );
  
  return result;
}

// 矩阵求逆
function invertMatrix(matrix: number[]): number[] {
  const [a, b, c, d, tx, ty] = matrix;
  
  const det = a * d - b * c;
  if (Math.abs(det) < 0.001) {
    if (import.meta.env.DEV) { console.warn('Matrix determinant too small for inversion:', det) };
    return [1, 0, 0, 1, 0, 0]; // 返回单位矩阵
  }
  
  const invDet = 1 / det;
  const invA = d * invDet;
  const invB = -b * invDet;
  const invC = -c * invDet;
  const invD = a * invDet;
  
  // 计算逆变换的平移部分
  const invTx = -(invA * tx + invB * ty);
  const invTy = -(invC * tx + invD * ty);
  
  return [invA, invB, invC, invD, invTx, invTy];
}

// 矩阵乘法
function multiplyMatrices(matrix1: number[], matrix2: number[]): number[] {
  const [a1, b1, c1, d1, tx1, ty1] = matrix1;
  const [a2, b2, c2, d2, tx2, ty2] = matrix2;
  
  return [
    a1 * a2 + b1 * c2,
    a1 * b2 + b1 * d2,
    c1 * a2 + d1 * c2,
    c1 * b2 + d1 * d2,
    a1 * tx2 + b1 * ty2 + tx1,
    c1 * tx2 + d1 * ty2 + ty1
  ];
}

// 阶段三：变形计算 - 根据骨架变化计算新的控制点位置
export function calculateTransformedPoints(
  glyph: CustomGlyph,
  newSkeleton: any,
  weightedOriginalPoints?: Array<{ x: number; y: number }>,
  customPointsBonesMap?: PointBinding[],
): Array<{ x: number; y: number }> {
  const bindData = (glyph as any)._glyph.skeleton?.skeletonBindData;

  if (!bindData) {
    if (import.meta.env.DEV) { console.warn('No bind data found') };
    return [];
  }

  const { bones, pointsBonesMap: _pointsBonesMap, originalPoints: _originalPoints } = bindData;
  let originalPoints = weightedOriginalPoints || _originalPoints
  const pointsBonesMap = customPointsBonesMap || _pointsBonesMap
  
  // 验证绑定数据
  if (!bones || !pointsBonesMap || !originalPoints) {
    if (import.meta.env.DEV) { console.warn('Invalid bind data:', bindData) };
    return [];
  }
  
  if (bones.length === 0) {
    if (import.meta.env.DEV) { console.warn('No bones found') };
    return originalPoints.map(p => ({ x: p.x, y: p.y })); // 返回原始点
  }
  
  // 更新骨骼的当前变换矩阵 (返回 true = 骨骼集已重建, 权重映射需重算)
  const rebound = updateBoneMatrices(bones, newSkeleton);
  if (rebound) {
    invalidatePointsBonesMap(bindData as any)
  }
  
  // 计算每个控制点的新位置
  const transformedPoints = pointsBonesMap.map((binding, index) => {
    if (!binding || !originalPoints[index]) {
      if (import.meta.env.DEV) { console.warn('Invalid binding or original point at index:', index) };
      return { x: 0, y: 0 };
    }
    
    const transformedPoint = calculatePointTransformation(binding, bones, originalPoints[index]);
    return transformedPoint;
  });
  
  return transformedPoints;
}

// 更新骨骼的变换矩阵
function updateBoneMatrices(bones: Bone[], newSkeleton: any): boolean {
  if (!newSkeleton) {
    if (import.meta.env.DEV) { console.warn('Invalid skeleton:', newSkeleton) };
    return false;
  }

  bones.forEach(bone => {
    if (typeof bone.bindLength !== 'number') {
      bone.bindLength = bone.length;
    }
  });

  const skeletonType = detectSkeletonType(newSkeleton);

  if (skeletonType === 'line') {
    // 直线骨架
    updateLinearBoneMatrices(bones, newSkeleton);
    return false
  } else if (skeletonType === 'curve') {
    // 曲线骨架
    updateCurveBoneMatrices(bones, newSkeleton);
    return false
  } else {
    // 复合笔画 - 调用对应的处理函数 (返回 true 表示骨骼集已重建, 需重算权重)
    return updateCompositeBoneMatrices(bones, newSkeleton, skeletonType);
  }
}

// 更新直线骨骼的变换矩阵
function updateLinearBoneMatrices(bones: Bone[], newSkeleton: any) {
  const start = newSkeleton.start;
  const end = newSkeleton.end;
  
  if (!start || !end) {
    if (import.meta.env.DEV) { console.warn('Invalid start or end point:', start, end) };
    return;
  }
  
  // 更新所有骨骼段
  const totalLength = Math.sqrt((end.x - start.x) ** 2 + (end.y - start.y) ** 2);
  const segments = bones.length;
  
  if (segments === 0) {
    if (import.meta.env.DEV) { console.warn('No bones to update in updateLinearBoneMatrices') };
    return;
  }
  
  for (let i = 0; i < segments; i++) {
    const originalBone = { ...bones[i] }; // 保存原始骨骼状态
    const bone = bones[i];
    
    const t1 = i / segments;
    const t2 = (i + 1) / segments;
    
    const p1 = {
      x: start.x + (end.x - start.x) * t1,
      y: start.y + (end.y - start.y) * t1
    };
    const p2 = {
      x: start.x + (end.x - start.x) * t2,
      y: start.y + (end.y - start.y) * t2
    };
    
    // 更新骨骼位置和方向
    bone.start = p1;
    bone.end = p2;
    bone.length = Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2);
    
    // 验证长度
    if (isNaN(bone.length) || bone.length < 0.001) {
      if (import.meta.env.DEV) { console.warn('Invalid bone length:', bone.length) };
      bone.length = 0.001; // 设置最小长度
    }
    
    bone.uAxis = normalize({ x: p2.x - p1.x, y: p2.y - p1.y });
    bone.vAxis = normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x });
    
    // 计算从原始骨骼到新骨骼的变换矩阵
    bone.currentMatrix = calculateBoneTransformationMatrix(originalBone, bone);
  }
}

// 更新曲线骨骼的变换矩阵
function updateCurveBoneMatrices(bones: Bone[], newSkeleton: any) {
  const start = newSkeleton.start;
  const bend = newSkeleton.bend;
  const end = newSkeleton.end;
  
  if (!start || !bend || !end) {
    if (import.meta.env.DEV) { console.warn('Invalid skeleton points:', start, bend, end) };
    return;
  }
  
  const segments = bones.length;
  
  if (segments === 0) {
    if (import.meta.env.DEV) { console.warn('No bones to update in updateCurveBoneMatrices') };
    return;
  }
  
  for (let i = 0; i < segments; i++) {
    const t1 = i / segments;
    const t2 = (i + 1) / segments;
    
    const p1 = quadraticBezierPoint(start, bend, end, t1);
    const p2 = quadraticBezierPoint(start, bend, end, t2);
    
    const originalBone = { ...bones[i] }; // 保存原始骨骼状态
    const bone = bones[i];
    
    // 更新骨骼位置和方向
    bone.start = p1;
    bone.end = p2;
    bone.length = Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2);
    
    // 验证长度
    if (isNaN(bone.length) || bone.length < 0.001) {
      if (import.meta.env.DEV) { console.warn('Invalid bone length:', bone.length) };
      bone.length = 0.001; // 设置最小长度
    }
    
    bone.uAxis = normalize({ x: p2.x - p1.x, y: p2.y - p1.y });
    bone.vAxis = normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x });
    
    // 计算从原始骨骼到新骨骼的变换矩阵
    bone.currentMatrix = calculateBoneTransformationMatrix(originalBone, bone);
  }
}

// 更新复合笔画骨骼的变换矩阵
function updateCompositeBoneMatrices(bones: Bone[], newSkeleton: any, skeletonType: SkeletonType): boolean {
  try {
    // 调用对应笔画的skeletonToBones函数获取新的骨骼结构
    const newBones = callStrokeSkeletonToBones(skeletonType, newSkeleton);

    if (newBones.length === 0) {
      if (import.meta.env.DEV) { console.warn(`No bones generated for skeleton type: ${skeletonType}`) };
      return false;
    }

    // 骨骼数量不匹配 (旧工程绑定数据 vs 新模板密度):
    // 旧数据按 5 根/段, 新模板 10 根/段 — 按索引映射会错位。
    // 以当前姿态重新建立绑定 (bind=current), 采样点不变, 权重惰性重算。
    // 首次拖拽前显示的就是原始轮廓, 因此重建瞬间无视觉跳变。
    if (newBones.length !== bones.length) {
      if (import.meta.env.DEV) {
        console.warn(`[SampledBind] Bone count mismatch: stored ${bones.length}, new ${newBones.length} — rebinding at current pose`)
      }
      bones.length = 0
      for (const nb of newBones) {
        const bindMatrix = calculateBoneMatrix(nb)
        bones.push({
          ...nb,
          bindLength: nb.length,
          bindMatrix,
          currentMatrix: [...bindMatrix],
        })
      }
      return true
    }
    
    // 更新每个骨骼
    for (let i = 0; i < bones.length && i < newBones.length; i++) {
      const originalBone = { ...bones[i] }; // 保存原始骨骼状态
      const newBone = newBones[i];
      const bone = bones[i];
      
      // 更新骨骼属性
      bone.start = newBone.start;
      bone.end = newBone.end;
      bone.length = newBone.length;
      bone.uAxis = newBone.uAxis;
      bone.vAxis = newBone.vAxis;
      bone.children = newBone.children;
      bone.parent = newBone.parent;
      
      // 验证长度
      if (isNaN(bone.length) || bone.length < 0.001) {
        if (import.meta.env.DEV) { console.warn('Invalid bone length:', bone.length) };
        bone.length = 0.001; // 设置最小长度
      }
      
      // 计算从原始骨骼到新骨骼的变换矩阵
      bone.currentMatrix = calculateBoneTransformationMatrix(originalBone, bone);
    }
    return false
  } catch (error) {
    if (import.meta.env.DEV) { console.warn(`Failed to update composite bone matrices for type ${skeletonType}:`, error) };
    // 回退到默认处理
    updateLinearBoneMatrices(bones, newSkeleton);
    return false
  }
}

// 创建默认骨骼
function createDefaultBone(id: string): Bone {
  return {
    id,
    start: { x: 0, y: 0 },
    end: { x: 1, y: 0 },
    length: 1,
    bindLength: 1,
    uAxis: { x: 1, y: 0 },
    vAxis: { x: 0, y: 1 },
    children: [],
    bindMatrix: createIdentityMatrix(),
    currentMatrix: createIdentityMatrix()
  };
}

// 计算单个控制点的变换
function calculatePointTransformation(binding: PointBinding, bones: Bone[], originalPoint: { x: number; y: number }): { x: number; y: number } {
  let newX = 0;
  let newY = 0;
  
  // 添加数据验证
  if (!originalPoint || typeof originalPoint.x !== 'number' || typeof originalPoint.y !== 'number') {
    if (import.meta.env.DEV) { console.warn('Invalid original point:', originalPoint) };
    return { x: 0, y: 0 };
  }
  
  if (!binding.bones || binding.bones.length === 0) {
    if (import.meta.env.DEV) { console.warn('No bones bound to point:', binding) };
    return originalPoint;
  }
  
  binding.bones.forEach(({ boneIndex, weight, localCoords }, boneBindingIndex) => {
    const bone = bones[boneIndex];
    if (!bone) {
      if (import.meta.env.DEV) { console.warn('Bone not found at index:', boneIndex) };
      return;
    }
    
    // 验证权重
    if (typeof weight !== 'number' || isNaN(weight) || weight < 0) {
      if (import.meta.env.DEV) { console.warn('Invalid weight:', weight) };
      return;
    }
    
    // 验证矩阵
    if (!bone.currentMatrix) {
      if (import.meta.env.DEV) { console.warn('Invalid bone currentMatrix:', bone) };
      return;
    }

    // 直接使用变换矩阵变换点
    const transformedPoint = transformPointToWorld(originalPoint, bone.currentMatrix);
    
    // 验证变换结果
    if (isNaN(transformedPoint.x) || isNaN(transformedPoint.y)) {
      if (import.meta.env.DEV) { console.warn('Invalid transformed point:', transformedPoint, 'for bone:', bone) };
      return;
    }
    
    // 加权累加
    const weightedX = weight * transformedPoint.x;
    const weightedY = weight * transformedPoint.y;
    newX += weightedX;
    newY += weightedY;
  });
  
  // 如果所有计算都失败，返回原始点
  if (isNaN(newX) || isNaN(newY)) {
    if (import.meta.env.DEV) { console.warn('Final transformation result is NaN, returning original point') };
    return originalPoint;
  }
  
  return { x: newX, y: newY };
}

// 点变换到局部坐标
function transformPointToLocal(point: { x: number; y: number }, matrix: number[]): { x: number; y: number } {
  if (!matrix || matrix.length !== 6) {
    if (import.meta.env.DEV) { console.warn('Invalid matrix:', matrix) };
    return point;
  }
  
  const [a, b, c, d, tx, ty] = matrix;
  
  // 验证矩阵元素
  if (isNaN(a) || isNaN(b) || isNaN(c) || isNaN(d) || isNaN(tx) || isNaN(ty)) {
    if (import.meta.env.DEV) { console.warn('Matrix contains NaN values:', matrix) };
    return point;
  }
  
  const det = a * d - b * c;
  
  if (Math.abs(det) < 0.001) {
    if (import.meta.env.DEV) { console.warn('Matrix determinant too small:', det) };
    return point;
  }
  
  const invDet = 1 / det;
  const invA = d * invDet;
  const invB = -b * invDet;
  const invC = -c * invDet;
  const invD = a * invDet;
  
  const x = point.x - tx;
  const y = point.y - ty;
  
  const result = {
    x: invA * x + invB * y,
    y: invC * x + invD * y
  };
  
  // 验证结果
  if (isNaN(result.x) || isNaN(result.y)) {
    if (import.meta.env.DEV) { console.warn('Transform result is NaN:', result, 'for point:', point, 'matrix:', matrix) };
    return point;
  }
  
  return result;
}

// 点变换到世界坐标
function transformPointToWorld(point: { x: number; y: number }, matrix: number[]): { x: number; y: number } {
  if (!matrix || matrix.length !== 6) {
    if (import.meta.env.DEV) { console.warn('Invalid matrix:', matrix) };
    return point;
  }
  
  const [a, b, c, d, tx, ty] = matrix;
  
  // 验证矩阵元素
  if (isNaN(a) || isNaN(b) || isNaN(c) || isNaN(d) || isNaN(tx) || isNaN(ty)) {
    if (import.meta.env.DEV) { console.warn('Matrix contains NaN values:', matrix) };
    return point;
  }
  
  const result = {
    x: a * point.x + b * point.y + tx,
    y: c * point.x + d * point.y + ty
  };
  
  // 验证结果
  if (isNaN(result.x) || isNaN(result.y)) {
    if (import.meta.env.DEV) { console.warn('Transform result is NaN:', result, 'for point:', point, 'matrix:', matrix) };
    return point;
  }
  
  return result;
}

/** 与 em 坐标量级匹配；避免「变换结果与当前值在浮点误差内相等」仍写回响应式数据，触发 deep watch → render 死循环 */
const SKELETON_TRANSFORM_EPS = 1e-4

function skeletonCoordChanged(a: number, b: number): boolean {
  return Math.abs(a - b) > SKELETON_TRANSFORM_EPS
}

// 应用变形到组件
/**
 * 对变换后的采样点做法向偏移(动态字重)。
 * weightD = (当前字重 - originWeight) / 2, 沿轮廓切线法向整体外扩/内缩。
 * 笔画骨架 LBS 回退路径与字形骨架路径共用。
 */
function applyWeightNormalOffset(
  bindData: SampledSkeletonBindData,
  outBuffer: Float64Array,
  weightD: number,
): void {
  if (weightD === 0) return
  const { componentSegmentMeta } = bindData
  let sampleIdx = 0
  for (const meta of componentSegmentMeta) {
    for (let seg = 0; seg < meta.samplesPerSegment.length; seg++) {
      const segCount = meta.samplesPerSegment[seg]
      // 对段内相邻采样点计算切线方向
      for (let s = 0; s < segCount; s++) {
        const idx = sampleIdx + s
        const nextIdx = s < segCount - 1 ? idx + 1 : idx // 最后一个点用前一个点的方向
        const prevIdx = s > 0 ? idx - 1 : idx

        const dx = outBuffer[nextIdx * 2] - outBuffer[prevIdx * 2]
        const dy = outBuffer[nextIdx * 2 + 1] - outBuffer[prevIdx * 2 + 1]
        const len = Math.sqrt(dx * dx + dy * dy) || 1
        const nx = -dy / len
        const ny = dx / len

        outBuffer[idx * 2] += nx * weightD
        outBuffer[idx * 2 + 1] += ny * weightD
      }
      sampleIdx += segCount
    }
  }
}

export function applySkeletonTransformation(glyph: CustomGlyph, newSkeleton: any) {
  const penComponents = glyph.components.filter(comp => comp.type === 'pen') as IGlyphComponent[];
  if (penComponents.length === 0) {
    if (import.meta.env.DEV) { console.warn('No pen components found in applySkeletonTransformation') };
    return;
  }

  const storedBindData = (glyph as any)._glyph?.skeleton?.skeletonBindData
  if (!storedBindData?._sampleBindData) {
    if (import.meta.env.DEV) {
      console.warn('[SampledBind] no _sampleBindData, skip transformation' +
        ' hasStoredBindData=' + !!storedBindData +
        ' hasSkeletonBindData=' + !!((glyph as any)._glyph?.skeleton?.skeletonBindData) +
        ' hasGlyphSkeletonBindData=' + !!((glyph as any)._glyph?.skeleton?.glyphSkeletonBindData))
    }
    return
  }

  const bindData: SampledSkeletonBindData = storedBindData._sampleBindData
  const { bones } = bindData

  // 获取变换缓冲区
  const outBuffer = getTransformBuffer(bindData)
  let weightD = 0
  const rawGlyph = (glyph as any)._glyph

  // 变形方式: 优先参数化轮廓细节迁移 (绑定数据携带 _outlineOffsetData 时),
  // 否则回退到 LBS。细节迁移通过骨架参考线+字重构建的带子重新放置采样点,
  // 带子在任意关节姿态下合法, 角部不会折叠交叉。
  const outlineOffsetData = (storedBindData as any)?._outlineOffsetData as
    | import('./skeletonFitting').OutlineOffsetBindData
    | undefined
  // 旧版本保存的条目 (dx/dy/bindNormalAngle) 迁移到局部坐标格式 (幂等),
  // 并为缺失 px/py 的条目从绑定时刻采样点补齐 (角部变形场平滑修复依赖)
  if (outlineOffsetData) {
    migrateOutlineOffsetBindData(outlineOffsetData, bindData.samplePoints)
  }
  const dragReflines = (glyph as any).getRefLines?.() ?? []
  const dragJoints = (glyph as any).getJoints?.() ?? []
  const dragWeight = (glyph as any).getParam?.('字重') || 50
  // 拖拽时沿用绑定时刻的弧线方向符号 (防止角部凸凹翻转时弧线翻面);
  // 凹角构造模式与绑定时刻一致: 旧工程数据无 cornerMode → 'round' (几何一致, 否则旧 u/v 错位断裂)
  const ribbon = outlineOffsetData
    ? buildRibbonOutline(dragReflines, dragJoints, dragWeight, outlineOffsetData.arcSigns, outlineOffsetData.cornerMode ?? 'round', outlineOffsetData.curveSamples ?? 48)
    : { segments: [] as any[], arcSigns: [], half: 0, curveSamples: 48 }
  if (outlineOffsetData && ribbon.segments.length > 0) {
    // 动态字重: 法向位移按带子半宽比例缩放。绑定带子半宽 = 绑定字重的一半;
    // 改字重后 v 若按绝对距离落点, 粗细不均处 (bend 等) 会字重偏大/偏小扭曲。
    const bindHalf = outlineOffsetData.bindHalf
    const weightRatio = bindHalf && bindHalf > 0
      ? Math.min(Math.max(dragWeight / (bindHalf * 2), 0.2), 5)
      : 1
    // 拖拽压缩比 (切向位移缩放): 用骨骼总长比。骨骼只随拖拽变化, 改字重时恒为 1 —
    // 带子段弦长比在改字重时会被凹角斜接截断扰动, 大 u 被缩放 → 轮廓卷曲。
    let uScale = 1
    {
      let bindTotal = 0
      for (const b of bones) {
        const bl = typeof b.bindLength === 'number' && b.bindLength > 0.001 ? b.bindLength : b.length
        bindTotal += Math.max(bl, 0.5)
      }
      const dragBones = reflinesToBones(
        (dragReflines || []).filter((r: any) => r.type !== 'ref'),
        dragJoints,
        DEFAULT_BONE_SEGMENTS,
      )
      let dragTotal = 0
      for (const b of dragBones) dragTotal += Math.max(b.length, 0.5)
      if (bindTotal > 0 && dragTotal > 0) {
        uScale = Math.min(Math.max(dragTotal / bindTotal, 0.2), 5)
      }
    }
    applyOutlineOffsetDeformation(outlineOffsetData, ribbon.segments, outBuffer, weightRatio, uScale, ribbon.half)
  } else {
    // 更新骨骼当前矩阵 (返回 true = 骨骼集已重建, 权重映射需重算)
    const rebound = updateBoneMatrices(bones, newSkeleton)
    if (rebound) {
      invalidatePointsBonesMap(bindData)
    }

    // 处理字重动态偏移
    const hasDynamicWeight = !!(rawGlyph?.skeleton?.dynamicWeight)
    let originWeight = 0
    if (hasDynamicWeight) {
      const weight = glyph.getParam('字重') as number
      originWeight = rawGlyph.skeleton.originWeight
      if (weight && weight !== originWeight) {
        weightD = (weight - originWeight) / 2
      }
    }

    // 变换：采样点 LBS 加权混合
    transformSamplesWithBones(bindData, outBuffer, (bd) => ensurePointsBonesMap(bd, calculatePointBones))
  }

  // 计算变换后的采样点与原始采样点的最大差异 (细节迁移恒等姿态精确还原, 无需独立基准)
  let maxDiff = 0
  for (let i = 0; i < Math.min(bindData.samplePoints.length / 2, outBuffer.length / 2); i++) {
    const dx = outBuffer[i * 2] - bindData.samplePoints[i * 2]
    const dy = outBuffer[i * 2 + 1] - bindData.samplePoints[i * 2 + 1]
    const d = Math.sqrt(dx * dx + dy * dy)
    if (d > maxDiff) maxDiff = d
  }

  // 骨架未移动（恒等变换）且无字重偏移时跳过拟合写回：
  // 拟合是有损的，即使采样点完全相同也会产生不同的控制点，
  // 导致重新绑定后轮廓被近似结果覆盖（笔画变扁塌缩）。
  if (weightD === 0 && maxDiff < 0.01) {
    if (import.meta.env.DEV) {
      console.log('[SampledBind] identity transform, skip fit writeback')
    }
    // 恒等变换不产生变形，立即释放刚构建的运行时缓存，避免内存滞留
    releaseStoredBindRuntimeData(storedBindData)
    return
  }

  // 应用字重偏移（对变换后的采样点进行法向偏移）
  applyWeightNormalOffset(bindData, outBuffer, weightD)

  // 位置平滑: 消除压缩段角部折叠 (预览折线与最终拟合共用同一结果, 松手无跳变)
  smoothSamplePositions(bindData, outBuffer)

  // 拟合采样点 → 贝塞尔曲线 → 写回组件 (拖拽预览模式下用折线, 松手后拟合)
  let anyChanged = false
  try {
    anyChanged = isSkeletonTransformPreview()
      ? applyPolylineSamplesToComponents(penComponents, outBuffer, bindData)
      : applyFittedSamplesToComponents(penComponents, outBuffer, bindData)
  } catch (err) {
    if (import.meta.env.DEV) {
      console.warn('[SampledBind] applyFittedSamplesToComponents threw:', err)
    }
  }
  if (!anyChanged) {
    return
  }

  // 对可变参数的关键帧图层也应用同一套骨架变形
  if (rawGlyph?.variables?.length && rawGlyph?.skeleton?.skeletonBindData) {
    const layers: Record<string, string[]> = rawGlyph.layers || {}

    if (!rawGlyph.skeleton.variableKeyframeBinds) {
      rawGlyph.skeleton.variableKeyframeBinds = {}
    }
    const vkb: Record<string, any> = rawGlyph.skeleton.variableKeyframeBinds

    const processedLayers = new Set<string>()

    for (const variable of rawGlyph.variables) {
      for (const kf of variable.keyframes) {
        if (!kf.layer || processedLayers.has(kf.layer)) continue
        processedLayers.add(kf.layer)

        const layerUUIDs = new Set(layers[kf.layer] || [])
        if (layerUUIDs.size === 0) continue

        // 从 bindData 切片获取该图层的分量
        const sliced = (() => {
          const ranges = bindData.componentSampleRanges.filter(r => layerUUIDs.has(r.componentUUID))
          if (ranges.length === 0) return null
          const minStart = Math.min(...ranges.map(r => r.start))
          const maxEnd = Math.max(...ranges.map(r => r.end))
          const count = maxEnd - minStart
          const pts: Array<{x:number;y:number}> = new Array(count)
          for (let i = 0; i < count; i++) {
            const bi = (minStart + i) * 2
            pts[i] = { x: outBuffer[bi], y: outBuffer[bi + 1] }
          }
          return pts
        })()

        if (!sliced) continue

        // 获取或初始化该关键帧的绑定数据
        let kfBind = vkb[kf.uuid]
        if (!kfBind?.originalPoints?.length) {
          const pts: Array<{ x: number; y: number }> = []
          for (const item of (rawGlyph.orderedList || [])) {
            if (item.type !== 'component' || !layerUUIDs.has(item.uuid)) continue
            const comp = rawGlyph.components?.find((c: any) => c.uuid === item.uuid)
            if (!comp || comp.type !== 'pen') continue
            const compPts = (comp.value as any)?.points
            if (compPts) for (const p of compPts) pts.push({ x: p.x, y: p.y })
          }
          if (pts.length === 0) continue
          kfBind = { originalPoints: pts }
          vkb[kf.uuid] = kfBind
        }

        // 存储 deformedPoints（从单次变换 buffer 切片，而非每层独立变换）
        const changedFromOrig = sliced.length === kfBind.originalPoints.length &&
          sliced.some((p: any, i: number) =>
            skeletonCoordChanged(p.x, kfBind.originalPoints[i].x) ||
            skeletonCoordChanged(p.y, kfBind.originalPoints[i].y),
          )
        const existing = kfBind.deformedPoints as Array<{x:number;y:number}> | undefined
        const diffFromExisting = !existing || existing.length !== sliced.length ||
          sliced.some((p: any, i: number) =>
            skeletonCoordChanged(p.x, existing[i].x) ||
            skeletonCoordChanged(p.y, existing[i].y),
          )
        if (changedFromOrig && diffFromExisting) {
          kfBind.deformedPoints = sliced
        }
      }
    }
  }
}

// ==================== glyphSkeleton：从参考字形辅助线生成骨骼并绑定 ====================

const DEFAULT_BONE_SEGMENTS = 5

/**
 * 将一根参考线按固定段数拆分为 Bone 数组
 * 每条 refline 都是直线，等分为 segments 段
 */
function refLineToBones(
  startCoord: { x: number; y: number },
  endCoord: { x: number; y: number },
  segments: number,
  idPrefix: string,
): Bone[] {
  const bones: Bone[] = []
  for (let i = 0; i < segments; i++) {
    const t1 = i / segments
    const t2 = (i + 1) / segments
    const p1 = {
      x: startCoord.x + (endCoord.x - startCoord.x) * t1,
      y: startCoord.y + (endCoord.y - startCoord.y) * t1,
    }
    const p2 = {
      x: startCoord.x + (endCoord.x - startCoord.x) * t2,
      y: startCoord.y + (endCoord.y - startCoord.y) * t2,
    }
    const length = Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2)
    const bone: Bone = {
      id: `${idPrefix}_${i}`,
      start: p1,
      end: p2,
      length,
      bindLength: length,
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix(),
    }
    if (i > 0) {
      bone.parent = `${idPrefix}_${i - 1}`
      bones[i - 1].children.push(bone.id)
    }
    bones.push(bone)
  }
  return bones
}

/**
 * 将所有参考线转换为扁平的 Bone 数组
 * 参考线通过 name 引用关节，需要从 joints 中解析坐标
 */
export function reflinesToBones(
  reflines: IRefLine[],
  joints: IJoint[],
  segmentsPerRefLine: number = DEFAULT_BONE_SEGMENTS,
): Bone[] {
  const allBones: Bone[] = []
  const jointsByName = new Map<string, IJoint>()
  for (const j of joints) {
    if (j.name) jointsByName.set(j.name, j)
  }

  for (let i = 0; i < reflines.length; i++) {
    const rl = reflines[i]
    const startJoint = jointsByName.get(rl.start)
    const endJoint = jointsByName.get(rl.end)
    if (!startJoint || !endJoint) continue

    const sx = typeof startJoint.x === 'function' ? startJoint.x() : startJoint.x
    const sy = typeof startJoint.y === 'function' ? startJoint.y() : startJoint.y
    const ex = typeof endJoint.x === 'function' ? endJoint.x() : endJoint.x
    const ey = typeof endJoint.y === 'function' ? endJoint.y() : endJoint.y

    const bones = refLineToBones(
      { x: Number(sx), y: Number(sy) },
      { x: Number(ex), y: Number(ey) },
      segmentsPerRefLine,
      `rl${i}`,
    )
    allBones.push(...bones)
  }
  return allBones
}

/**
 * 测量 glyphSkeleton 字形当前钢笔轮廓的实际笔画宽度(字重):
 * 从实例当前辅助线/关节生成骨骼, 沿骨骼法线求与轮廓交点加权平均。
 * 与笔画骨架路径的 measurePenComponentsWeight 同一套测量语义,
 * 供绑定时回写 originWeight 与字重参数, 实现默认字重自适配。
 */
export function measureGlyphSkeletonPenWeight(glyphInstance: CustomGlyph): number {
  const rawGlyph = glyphInstance._glyph as any
  const reflines = glyphInstance.getRefLines?.()
  const joints = glyphInstance.getJoints?.()
  if (!reflines?.length) return 0

  const segments = rawGlyph?.skeleton?.boneSegmentsPerRefLine || DEFAULT_BONE_SEGMENTS
  const bones = reflinesToBones(reflines, joints, segments)
  if (bones.length === 0) return 0

  const penComponents = (rawGlyph?.components || []).filter((c: any) => c.type === 'pen')
  if (penComponents.length === 0) return 0

  return measurePenComponentsWeight(penComponents as Array<{ value: unknown }>, bones)
}

/**
 * 字形骨架绑定：直接从实例的辅助线生成骨骼并绑定所有普通钢笔组件
 * 调用前须确保脚本已在实例上执行完毕（instance 中有 reflines 和 joints）
 * 返回 true 表示成功，false 表示失败
 */
export function glyphSkeletonBindFromRefGlyph(
  glyphInstance: CustomGlyph,
  _refData?: any,
  boneSegments: number = DEFAULT_BONE_SEGMENTS,
): boolean {
  const rawGlyph = glyphInstance._glyph

  // 1. 从实例获取脚本生成的辅助线和关节
  const reflines = glyphInstance.getRefLines()
  const joints = glyphInstance.getJoints()

  if (!reflines || reflines.length === 0) {
    if (import.meta.env.DEV) { console.warn('[glyphSkeleton] No reflines on instance') }
    return false
  }

  // 2. 拆分 reflines 为骨骼
  const bones = reflinesToBones(reflines, joints, boneSegments)
  if (bones.length === 0) {
    if (import.meta.env.DEV) { console.warn('[glyphSkeleton] Failed to create bones from reflines') }
    return false
  }

  // 设置骨骼的 bindMatrix（绑定姿态矩阵），后续变形用 currentMatrix * inv(bindMatrix) 计算增量
  bones.forEach((bone: Bone) => {
    if (typeof bone.bindLength !== 'number') {
      bone.bindLength = bone.length
    }
    bone.bindMatrix = calculateBoneMatrix(bone)
    bone.currentMatrix = [...bone.bindMatrix]
  })

  // 3. 采样所有钢笔组件的贝塞尔曲线 + 构建绑定数据
  const penComponents = rawGlyph.components?.filter((c: any) => c.type === 'pen') as IGlyphComponent[] || []
  if (penComponents.length === 0) {
    if (import.meta.env.DEV) { console.warn('[glyphSkeleton] No pen components in current glyph') }
    return false
  }

  // 烘焙钢笔组件变换进 points(渲染器语义), 归一化组件盒
  bakePenComponentTransformsIntoPoints(penComponents)

  const sampledBindData = buildSampledBindData(penComponents, bones, SAMPLE_TOTAL)

  if (sampledBindData.samplePoints.length === 0) {
    if (import.meta.env.DEV) { console.warn('[glyphSkeleton] No pen component points found for sampling') }
    return false
  }

  // 4. 计算骨骼绑定（惰性）
  const pointsBonesMap = ensurePointsBonesMap(sampledBindData, calculatePointBones)

  // 构建 originalPoints（对象数组，向后兼容）
  const originalPoints: Array<{ x: number; y: number }> = []
  for (let i = 0; i < sampledBindData.samplePoints.length / 2; i++) {
    originalPoints.push(getSamplePoint(sampledBindData.samplePoints, i))
  }

  // 5. 存储绑定数据到 skeleton.glyphSkeletonBindData
  if (!rawGlyph.skeleton) {
    rawGlyph.skeleton = {} as any
  }

  const skeleton = rawGlyph.skeleton as any
  skeleton.glyphSkeletonBindData = {
    bones,
    pointsBonesMap,
    originalPoints,
    componentPointRanges: sampledBindData.componentSampleRanges,
    _sampleBindData: sampledBindData,
  }
  skeleton.cachedRefLines = reflines

  // 6. 应用初始变形到钢笔组件
  applyGlyphSkeletonTransformation(glyphInstance)

  return true
}

/**
 * 应用 glyphSkeleton 变形到所有绑定的钢笔组件
 * 使用 glyphSkeletonBindData 中的原始点和当前骨骼计算新位置
 */
export function applyGlyphSkeletonTransformation(glyphInstance: CustomGlyph): void {
  const skeleton = (glyphInstance._glyph as any)?.skeleton
  if (!skeleton?.glyphSkeletonBindData) return

  const storedBindData = skeleton.glyphSkeletonBindData
  const bindData: SampledSkeletonBindData | undefined = storedBindData._sampleBindData
  if (!bindData) return

  const { bones } = bindData
  if (!bindData.samplePoints?.length || !bones?.length) return

  // 更新骨骼的 currentMatrix: newMatrix * scale * inv(bindMatrix)
  let anyBoneChanged = false
  bones.forEach((bone: Bone) => {
    const newMatrix = calculateBoneMatrix(bone)
    const bindLen = typeof bone.bindLength === 'number' && bone.bindLength > 0.001 ? bone.bindLength : bone.length
    const curLen = bone.length > 0.001 ? bone.length : bindLen
    const scale = curLen / bindLen
    if (scale < 0.01 || scale > 100) return
    const scaleMatrix = [scale, 0, 0, 1, 0, 0]
    const invBind = invertMatrix(bone.bindMatrix)
    bone.currentMatrix = multiplyMatrices(multiplyMatrices(newMatrix, scaleMatrix), invBind)
    if (!anyBoneChanged) {
      const [a, b, c, d, tx, ty] = bone.currentMatrix
      if (Math.abs(a - 1) > 0.001 || Math.abs(b) > 0.001 || Math.abs(c) > 0.001 ||
          Math.abs(d - 1) > 0.001 || Math.abs(tx) > 0.1 || Math.abs(ty) > 0.1) {
        anyBoneChanged = true
      }
    }
  })
  if (import.meta.env.DEV) {
    console.log('[SampledBind] applyGlyphSkeleton bonesCount=' + bones.length +
      ' anyBoneChanged=' + anyBoneChanged +
      ' firstMatrix=' + JSON.stringify(bones[0]?.currentMatrix?.slice(0, 4)))
  }

  // 变换采样点（使用 LBS 加权混合）
  const outBuffer = getTransformBuffer(bindData)
  transformSamplesWithBones(bindData, outBuffer, (bd) => ensurePointsBonesMap(bd, calculatePointBones))

  // 字重动态偏移 (与笔画骨架 LBS 回退路径一致): 勾选"动态调整字重"后,
  // 按 (当前字重 - originWeight) / 2 对变换后采样点做法向偏移。
  // 绑定时实测回写 originWeight, 默认态 weight == originWeight → 偏移为 0 (恒等)。
  let weightD = 0
  if (!!skeleton.dynamicWeight) {
    const weight = (glyphInstance as any).getParam?.('字重') as number | undefined
    const originWeight = skeleton.originWeight as number | undefined
    if (typeof weight === 'number' && weight > 0 && typeof originWeight === 'number' && weight !== originWeight) {
      weightD = (weight - originWeight) / 2
    }
  }
  applyWeightNormalOffset(bindData, outBuffer, weightD)

  // 恒等变换时跳过拟合写回（拟合有损，会覆盖当前轮廓）
  let maxDiff = 0
  for (let i = 0; i < Math.min(bindData.samplePoints.length / 2, outBuffer.length / 2); i++) {
    const dx = outBuffer[i * 2] - bindData.samplePoints[i * 2]
    const dy = outBuffer[i * 2 + 1] - bindData.samplePoints[i * 2 + 1]
    const d = Math.sqrt(dx * dx + dy * dy)
    if (d > maxDiff) maxDiff = d
  }
  if (weightD === 0 && maxDiff < 0.01) {
    // 恒等变换：释放刚构建的运行时缓存，避免内存滞留
    releaseStoredBindRuntimeData(storedBindData)
    return
  }

  // 位置平滑: 消除压缩段角部折叠 (预览折线与最终拟合共用同一结果, 松手无跳变)
  smoothSamplePositions(bindData, outBuffer)

  // 拟合采样点 → 贝塞尔曲线 → 写回各组件 (拖拽预览模式下用折线, 松手后拟合)
  const rawGlyph = glyphInstance._glyph
  const penComponents = rawGlyph.components?.filter((c: any) => c.type === 'pen') as IGlyphComponent[] || []
  try {
    if (isSkeletonTransformPreview()) {
      applyPolylineSamplesToComponents(penComponents, outBuffer, bindData)
    } else {
      applyFittedSamplesToComponents(penComponents, outBuffer, bindData)
    }
  } catch (err) {
    if (import.meta.env.DEV) {
      console.warn('[SampledBind] applyGlyphSkeleton: applyFittedSamplesToComponents threw:', err)
    }
  }
}

/**
 * 字形骨架重新绑定：从实例当前辅助线重新生成骨骼并刷新所有笔组件
 * 在拖拽骨架或修改参数后调用
 */
export function glyphSkeletonRebind(glyphInstance: CustomGlyph): void {
  const skeleton = (glyphInstance._glyph as any)?.skeleton
  if (!skeleton?.glyphSkeletonBindData) {
    if (import.meta.env.DEV) { console.warn('[SampledBind] glyphSkeletonRebind: no glyphSkeletonBindData') }
    return
  }

  const boneSegments = (skeleton as any).boneSegmentsPerRefLine || DEFAULT_BONE_SEGMENTS

  // 从实例获取当前辅助线
  const reflines = glyphInstance.getRefLines()
  const joints = glyphInstance.getJoints()

  if (!reflines || reflines.length === 0) {
    if (import.meta.env.DEV) { console.warn('[glyphSkeletonRebind] No reflines, skipping') }
    return
  }

  // 重新生成骨骼
  const newBones = reflinesToBones(reflines, joints, boneSegments)
  if (newBones.length === 0) return

  const bindData = skeleton.glyphSkeletonBindData
  const oldBones = bindData.bones

  if (import.meta.env.DEV) {
    console.log('[glyphSkeletonRebind] oldBones:', oldBones?.length, 'newBones:', newBones.length,
      'firstOldBindLen:', oldBones?.[0]?.bindLength, 'firstNewLen:', newBones?.[0]?.length)
  }

  // 将旧骨骼的 bindMatrix 复制到新骨骼（保持绑定姿态不变）
  for (let i = 0; i < newBones.length && i < oldBones.length; i++) {
    newBones[i].bindMatrix = [...oldBones[i].bindMatrix]
    newBones[i].bindLength = oldBones[i].bindLength
  }
  // 如果新骨骼比旧骨骼多，多余骨骼用 identity bindMatrix
  for (let i = oldBones.length; i < newBones.length; i++) {
    newBones[i].bindLength = newBones[i].length
    newBones[i].bindMatrix = calculateBoneMatrix(newBones[i])
  }

  bindData.bones = newBones

  // 注意：不重算 _pointsBonesMap，保持初始绑定时的骨骼-采样点对应关系
  // 重算会导致拖拽后采样点绑定到不同骨骼，产生不一致的变形
  const sampledData: SampledSkeletonBindData | undefined = bindData._sampleBindData
  if (sampledData) {
    sampledData.bones = newBones
  }

  skeleton.cachedRefLines = reflines

  // 应用变形
  applyGlyphSkeletonTransformation(glyphInstance)
}

export { glyphSkeletonBind };

// 使用示例和集成指南
/*
在模板脚本中使用骨架绑定功能的步骤：

1. 在模板脚本的开头导入绑定功能：
```javascript
// 在模板脚本中
const { glyphSkeletonBind, applySkeletonTransformation } = require('../features/glyphSkeletonBind');
```

2. 在updateGlyphByParams函数中，在创建组件之前进行绑定：
```javascript
const updateGlyphByParams = (params, global_params) => {
  // ... 现有的骨架创建代码 ...
  
  const skeleton = {
    start,
    end,
    // 或者对于撇捺：start, bend, end
  }
  
  // 创建组件
  const components = getComponents(skeleton, global_params)
  for (let i = 0; i < components.length; i++) {
    glyph.addComponent(components[i])
  }
  
  // 设置骨架获取函数
  glyph.getSkeleton = () => {
    return skeleton
  }
  
  // 设置组件获取函数
  glyph.getComponentsBySkeleton = (skeleton) => {
    return getComponents(skeleton, global_params)
  }
  
  // 执行骨架绑定
  glyphSkeletonBind(glyph)
}
```

3. 在拖拽事件处理函数中应用变形：
```javascript
glyph.onSkeletonDrag = (data) => {
  if (!glyph.tempData) return
  glyph.clear()
  
  const jointsMap = getJointsMap(data)
  const _params = computeParamsByJoints(jointsMap)
  
  // 创建新的骨架
  const newSkeleton = {
    start: jointsMap.start,
    end: jointsMap.end,
    // 或者对于撇捺：start, bend, end
  }
  
  // 应用骨架变形
  applySkeletonTransformation(glyph, newSkeleton)
  
  // 更新组件
  updateGlyphByParams(_params, global_params)
}
```

4. 对于手绘形状的绑定：
```javascript
// 假设用户已经绘制了一个Pen组件
const bindHandDrawnShape = (glyph) => {
  // 确保glyph有getSkeleton函数
  if (glyph.getSkeleton) {
    // 执行绑定
    const bindResult = glyphSkeletonBind(glyph)
    
    if (bindResult) {
      if (import.meta.env.DEV) { console.log('绑定成功，骨骼数量:', bindResult.bones.length) }
      if (import.meta.env.DEV) { console.log('控制点绑定数量:', bindResult.pointsBonesMap.length) }
    }
  }
}
```

注意事项：
1. 确保PenComponent的points数组不为空
2. 骨架的joints必须有正确的name属性（start, end, bend等）
3. 绑定数据会存储在glyph.skeletonBindData中
4. 变形计算使用线性混合蒙皮算法，适合字体变形场景
*/

export {
  pointToBoneDistance,
  calculatePointTransformation,
  transformPointToLocal,
  transformPointToWorld,
  updateBoneMatrices,
  updateLinearBoneMatrices,
  updateCurveBoneMatrices,
  updateCompositeBoneMatrices,
}