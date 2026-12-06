// 骨架转骨骼函数集（叶子模块，专为打破循环依赖而拆分）
// 原定义在各楷书笔画文件（横/竖/撇…）中，而 glyphSkeletonBind 需要导入它们；
// 笔画文件经 skeletonTransformation 又依赖 glyphSkeletonBind，形成循环依赖：
//   strokeFnMap -> 笔画 -> skeletonTransformation -> glyphSkeletonBind -> 笔画
// 单包构建下模块求值顺序变化会触发 TDZ（Cannot access before initialization）。
// 这些函数只依赖 ./constants（叶子），搬移后循环即断。
import { minSegment, maxSegment } from "./constants"

// 辅助函数（与笔画文件中的局部实现一致）
const normalize = (vector: { x: number; y: number }) => {
  const length = Math.sqrt(vector.x ** 2 + vector.y ** 2)
  return length > 0 ? { x: vector.x / length, y: vector.y / length } : { x: 0, y: 0 }
}

const createIdentityMatrix = () => [1, 0, 0, 1, 0, 0]

const quadraticBezierPoint = (p0: any, p1: any, p2: any, t: number) => {
  const x = (1 - t) ** 2 * p0.x + 2 * (1 - t) * t * p1.x + t ** 2 * p2.x
  const y = (1 - t) ** 2 * p0.y + 2 * (1 - t) * t * p1.y + t ** 2 * p2.y
  return { x, y }
}

export const skeletonToBones_er_heng_zhe = (skeleton: any): any[] => {
  const bones: any[] = [];
  const { heng1_start, heng1_end, zhe1_start, zhe1_end, heng2_start, heng2_end, zhe2_start, zhe2_end } = skeleton;
  
  // 横1的部分 - 直线段
  const heng1Length = Math.sqrt((heng1_end.x - heng1_start.x) ** 2 + (heng1_end.y - heng1_start.y) ** 2);
  const heng1Segments = maxSegment;
  
  for (let i = 0; i < heng1Segments; i++) {
    const t1 = i / heng1Segments;
    const t2 = (i + 1) / heng1Segments;
    
    const p1 = {
      x: heng1_start.x + (heng1_end.x - heng1_start.x) * t1,
      y: heng1_start.y + (heng1_end.y - heng1_start.y) * t1
    };
    const p2 = {
      x: heng1_start.x + (heng1_end.x - heng1_start.x) * t2,
      y: heng1_start.y + (heng1_end.y - heng1_start.y) * t2
    };
    
    const bone: any = {
      id: `heng1_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i > 0) {
      bone.parent = `heng1_segment_${i - 1}`;
      bones[i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 折1的部分 - 直线段
  const zhe1Length = Math.sqrt((zhe1_end.x - zhe1_start.x) ** 2 + (zhe1_end.y - zhe1_start.y) ** 2);
  const zhe1Segments = maxSegment;
  
  for (let i = 0; i < zhe1Segments; i++) {
    const t1 = i / zhe1Segments;
    const t2 = (i + 1) / zhe1Segments;
    
    const p1 = {
      x: zhe1_start.x + (zhe1_end.x - zhe1_start.x) * t1,
      y: zhe1_start.y + (zhe1_end.y - zhe1_start.y) * t1
    };
    const p2 = {
      x: zhe1_start.x + (zhe1_end.x - zhe1_start.x) * t2,
      y: zhe1_start.y + (zhe1_end.y - zhe1_start.y) * t2
    };
    
    const bone: any = {
      id: `zhe1_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个折1段连接到最后一个横1段
      bone.parent = `heng1_segment_${heng1Segments - 1}`;
      bones[heng1Segments - 1].children.push(bone.id);
    } else {
      bone.parent = `zhe1_segment_${i - 1}`;
      bones[heng1Segments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 横2的部分 - 直线段
  const heng2Length = Math.sqrt((heng2_end.x - heng2_start.x) ** 2 + (heng2_end.y - heng2_start.y) ** 2);
  const heng2Segments = maxSegment;
  
  for (let i = 0; i < heng2Segments; i++) {
    const t1 = i / heng2Segments;
    const t2 = (i + 1) / heng2Segments;
    
    const p1 = {
      x: heng2_start.x + (heng2_end.x - heng2_start.x) * t1,
      y: heng2_start.y + (heng2_end.y - heng2_start.y) * t1
    };
    const p2 = {
      x: heng2_start.x + (heng2_end.x - heng2_start.x) * t2,
      y: heng2_start.y + (heng2_end.y - heng2_start.y) * t2
    };
    
    const bone: any = {
      id: `heng2_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个横2段连接到最后一个折1段
      bone.parent = `zhe1_segment_${zhe1Segments - 1}`;
      bones[heng1Segments + zhe1Segments - 1].children.push(bone.id);
    } else {
      bone.parent = `heng2_segment_${i - 1}`;
      bones[heng1Segments + zhe1Segments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 折2的部分 - 直线段
  const zhe2Length = Math.sqrt((zhe2_end.x - zhe2_start.x) ** 2 + (zhe2_end.y - zhe2_start.y) ** 2);
  const zhe2Segments = maxSegment;
  
  for (let i = 0; i < zhe2Segments; i++) {
    const t1 = i / zhe2Segments;
    const t2 = (i + 1) / zhe2Segments;
    
    const p1 = {
      x: zhe2_start.x + (zhe2_end.x - zhe2_start.x) * t1,
      y: zhe2_start.y + (zhe2_end.y - zhe2_start.y) * t1
    };
    const p2 = {
      x: zhe2_start.x + (zhe2_end.x - zhe2_start.x) * t2,
      y: zhe2_start.y + (zhe2_end.y - zhe2_start.y) * t2
    };
    
    const bone: any = {
      id: `zhe2_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个折2段连接到最后一个横2段
      bone.parent = `heng2_segment_${heng2Segments - 1}`;
      bones[heng1Segments + zhe1Segments + heng2Segments - 1].children.push(bone.id);
    } else {
      bone.parent = `zhe2_segment_${i - 1}`;
      bones[heng1Segments + zhe1Segments + heng2Segments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  return bones;
}

export const skeletonToBones_ping_na = (skeleton: any): any[] => {
  const bones: any[] = [];
  const { start, bend, end } = skeleton;
  
  // 贝塞尔曲线段
  const segments = maxSegment;
  for (let i = 0; i < segments; i++) {
    const t1 = i / segments;
    const t2 = (i + 1) / segments;
    
    const p1 = quadraticBezierPoint(start, bend, end, t1);
    const p2 = quadraticBezierPoint(start, bend, end, t2);
    
    const bone: any = {
      id: `segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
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
  
  return bones;
}

export const skeletonToBones_wan_gou = (skeleton: any): any[] => {
  const bones: any[] = [];
  const { wan_start, wan_bend, wan_end, gou_start, gou_end } = skeleton;
  
  // 弯的部分 - 贝塞尔曲线段
  const wanSegments = maxSegment;
  for (let i = 0; i < wanSegments; i++) {
    const t1 = i / wanSegments;
    const t2 = (i + 1) / wanSegments;
    
    const p1 = quadraticBezierPoint(wan_start, wan_bend, wan_end, t1);
    const p2 = quadraticBezierPoint(wan_start, wan_bend, wan_end, t2);
    
    const bone: any = {
      id: `wan_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i > 0) {
      bone.parent = `wan_segment_${i - 1}`;
      bones[i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 钩的部分 - 直线段
  const gouLength = Math.sqrt((gou_end.x - gou_start.x) ** 2 + (gou_end.y - gou_start.y) ** 2);
  const gouSegments = maxSegment;
  
  for (let i = 0; i < gouSegments; i++) {
    const t1 = i / gouSegments;
    const t2 = (i + 1) / gouSegments;
    
    const p1 = {
      x: gou_start.x + (gou_end.x - gou_start.x) * t1,
      y: gou_start.y + (gou_end.y - gou_start.y) * t1
    };
    const p2 = {
      x: gou_start.x + (gou_end.x - gou_start.x) * t2,
      y: gou_start.y + (gou_end.y - gou_start.y) * t2
    };
    
    const bone: any = {
      id: `gou_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个钩段连接到最后一个弯段
      bone.parent = `wan_segment_${wanSegments - 1}`;
      bones[wanSegments - 1].children.push(bone.id);
    } else {
      bone.parent = `gou_segment_${i - 1}`;
      bones[wanSegments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  return bones;
}

export const skeletonToBones_tiao = (skeleton: any): any[] => {
  const bones: any[] = [];
  const { start, bend, end } = skeleton;
  
  // 贝塞尔曲线段
  const segments = maxSegment;
  for (let i = 0; i < segments; i++) {
    const t1 = i / segments;
    const t2 = (i + 1) / segments;
    
    const p1 = quadraticBezierPoint(start, bend, end, t1);
    const p2 = quadraticBezierPoint(start, bend, end, t2);
    
    const bone: any = {
      id: `segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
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
  
  return bones;
}

export const skeletonToBones_tiao_na = (skeleton: any): any[] => {
  const bones: any[] = [];
  const { tiao_start, tiao_end, na_start, na_end, na_bend } = skeleton;
  
  // 挑的部分 - 直线段
  const tiaoLength = Math.sqrt((tiao_end.x - tiao_start.x) ** 2 + (tiao_end.y - tiao_start.y) ** 2);
  const tiaoSegments = maxSegment;
  
  for (let i = 0; i < tiaoSegments; i++) {
    const t1 = i / tiaoSegments;
    const t2 = (i + 1) / tiaoSegments;
    
    const p1 = {
      x: tiao_start.x + (tiao_end.x - tiao_start.x) * t1,
      y: tiao_start.y + (tiao_end.y - tiao_start.y) * t1
    };
    const p2 = {
      x: tiao_start.x + (tiao_end.x - tiao_start.x) * t2,
      y: tiao_start.y + (tiao_end.y - tiao_start.y) * t2
    };
    
    const bone: any = {
      id: `tiao_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i > 0) {
      bone.parent = `tiao_segment_${i - 1}`;
      bones[i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 捺的部分 - 贝塞尔曲线段
  const naSegments = maxSegment;
  for (let i = 0; i < naSegments; i++) {
    const t1 = i / naSegments;
    const t2 = (i + 1) / naSegments;
    
    const p1 = quadraticBezierPoint(na_start, na_bend, na_end, t1);
    const p2 = quadraticBezierPoint(na_start, na_bend, na_end, t2);
    
    const bone: any = {
      id: `na_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个捺段连接到最后一个挑段
      bone.parent = `tiao_segment_${tiaoSegments - 1}`;
      bones[tiaoSegments - 1].children.push(bone.id);
    } else {
      bone.parent = `na_segment_${i - 1}`;
      bones[tiaoSegments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  return bones;
}

export const skeletonToBones_na = (skeleton: any): any[] => {
  const bones: any[] = [];
  const { start, bend, end } = skeleton;
  
  // 贝塞尔曲线段
  const segments = maxSegment;
  for (let i = 0; i < segments; i++) {
    const t1 = i / segments;
    const t2 = (i + 1) / segments;
    
    const p1 = quadraticBezierPoint(start, bend, end, t1);
    const p2 = quadraticBezierPoint(start, bend, end, t2);
    
    const bone: any = {
      id: `segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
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
  
  return bones;
}

export const skeletonToBones_pie = (skeleton: any): any[] => {
  const bones: any[] = [];
  const { start, bend, end } = skeleton;
  
  // 贝塞尔曲线段
  const segments = maxSegment;
  for (let i = 0; i < segments; i++) {
    const t1 = i / segments;
    const t2 = (i + 1) / segments;
    
    const p1 = quadraticBezierPoint(start, bend, end, t1);
    const p2 = quadraticBezierPoint(start, bend, end, t2);
    
    const bone: any = {
      id: `segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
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
  
  return bones;
}

export const skeletonToBones_pie_tiao = (skeleton: any): any[] => {
  const bones: any[] = [];
  const { pie_start, pie_end, pie_bend, tiao_start, tiao_end, tiao_bend } = skeleton;
  
  // 撇的部分 - 贝塞尔曲线段
  const pieSegments = maxSegment;
  for (let i = 0; i < pieSegments; i++) {
    const t1 = i / pieSegments;
    const t2 = (i + 1) / pieSegments;
    
    const p1 = quadraticBezierPoint(pie_start, pie_bend, pie_end, t1);
    const p2 = quadraticBezierPoint(pie_start, pie_bend, pie_end, t2);
    
    const bone: any = {
      id: `pie_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i > 0) {
      bone.parent = `pie_segment_${i - 1}`;
      bones[i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 挑的部分 - 贝塞尔曲线段
  const tiaoSegments = maxSegment;
  for (let i = 0; i < tiaoSegments; i++) {
    const t1 = i / tiaoSegments;
    const t2 = (i + 1) / tiaoSegments;
    
    const p1 = quadraticBezierPoint(tiao_start, tiao_bend, tiao_end, t1);
    const p2 = quadraticBezierPoint(tiao_start, tiao_bend, tiao_end, t2);
    
    const bone: any = {
      id: `tiao_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个挑段连接到最后一个撇段
      bone.parent = `pie_segment_${pieSegments - 1}`;
      bones[pieSegments - 1].children.push(bone.id);
    } else {
      bone.parent = `tiao_segment_${i - 1}`;
      bones[pieSegments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  return bones;
}

export const skeletonToBones_pie_dian = (skeleton: any): any[] => {
  const bones: any[] = [];
  const { pie_start, pie_end, pie_bend, dian_start, dian_end, dian_bend } = skeleton;
  
  // 撇的部分 - 贝塞尔曲线段
  const pieSegments = maxSegment;
  for (let i = 0; i < pieSegments; i++) {
    const t1 = i / pieSegments;
    const t2 = (i + 1) / pieSegments;
    
    const p1 = quadraticBezierPoint(pie_start, pie_bend, pie_end, t1);
    const p2 = quadraticBezierPoint(pie_start, pie_bend, pie_end, t2);
    
    const bone: any = {
      id: `pie_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i > 0) {
      bone.parent = `pie_segment_${i - 1}`;
      bones[i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 点的部分 - 贝塞尔曲线段
  const dianSegments = maxSegment;
  for (let i = 0; i < dianSegments; i++) {
    const t1 = i / dianSegments;
    const t2 = (i + 1) / dianSegments;
    
    const p1 = quadraticBezierPoint(dian_start, dian_bend, dian_end, t1);
    const p2 = quadraticBezierPoint(dian_start, dian_bend, dian_end, t2);
    
    const bone: any = {
      id: `dian_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个点段连接到最后一个撇段
      bone.parent = `pie_segment_${pieSegments - 1}`;
      bones[pieSegments - 1].children.push(bone.id);
    } else {
      bone.parent = `dian_segment_${i - 1}`;
      bones[pieSegments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  return bones;
}

export const skeletonToBones_xie_gou = (skeleton: any): any[] => {
  const bones: any[] = [];
  const { xie_start, xie_end, xie_bend, gou_start, gou_end } = skeleton;
  
  // 斜的部分 - 贝塞尔曲线段
  const xieSegments = maxSegment;
  for (let i = 0; i < xieSegments; i++) {
    const t1 = i / xieSegments;
    const t2 = (i + 1) / xieSegments;
    
    const p1 = quadraticBezierPoint(xie_start, xie_bend, xie_end, t1);
    const p2 = quadraticBezierPoint(xie_start, xie_bend, xie_end, t2);
    
    const bone: any = {
      id: `xie_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i > 0) {
      bone.parent = `xie_segment_${i - 1}`;
      bones[i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 钩的部分 - 直线段
  const gouLength = Math.sqrt((gou_end.x - gou_start.x) ** 2 + (gou_end.y - gou_start.y) ** 2);
  const gouSegments = maxSegment;
  
  for (let i = 0; i < gouSegments; i++) {
    const t1 = i / gouSegments;
    const t2 = (i + 1) / gouSegments;
    
    const p1 = {
      x: gou_start.x + (gou_end.x - gou_start.x) * t1,
      y: gou_start.y + (gou_end.y - gou_start.y) * t1
    };
    const p2 = {
      x: gou_start.x + (gou_end.x - gou_start.x) * t2,
      y: gou_start.y + (gou_end.y - gou_start.y) * t2
    };
    
    const bone: any = {
      id: `gou_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个钩段连接到最后一个斜段
      bone.parent = `xie_segment_${xieSegments - 1}`;
      bones[xieSegments - 1].children.push(bone.id);
    } else {
      bone.parent = `gou_segment_${i - 1}`;
      bones[xieSegments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  return bones;
}

export const skeletonToBones_heng = (skeleton: any): any[] => {
  const bones: any[] = [];
  const { start, end } = skeleton;
  
  // 直线段
  const totalLength = Math.sqrt((end.x - start.x) ** 2 + (end.y - start.y) ** 2);
  const segments = maxSegment;
  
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
    
    const bone: any = {
      id: `segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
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
  
  return bones;
}

export const skeletonToBones_heng_wan_gou = (skeleton: any): any[] => {
  const bones: any[] = [];
  const { heng_start, heng_end, wan_start, wan_bend, wan_end, gou_start, gou_end } = skeleton;
  
  // 横的部分 - 直线段
  const hengLength = Math.sqrt((heng_end.x - heng_start.x) ** 2 + (heng_end.y - heng_start.y) ** 2);
  const hengSegments = maxSegment;
  
  for (let i = 0; i < hengSegments; i++) {
    const t1 = i / hengSegments;
    const t2 = (i + 1) / hengSegments;
    
    const p1 = {
      x: heng_start.x + (heng_end.x - heng_start.x) * t1,
      y: heng_start.y + (heng_end.y - heng_start.y) * t1
    };
    const p2 = {
      x: heng_start.x + (heng_end.x - heng_start.x) * t2,
      y: heng_start.y + (heng_end.y - heng_start.y) * t2
    };
    
    bones.push({
      id: `heng_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    });
  }
  
  // 弯的部分 - 贝塞尔曲线段
  const wanSegments = maxSegment;
  for (let i = 0; i < wanSegments; i++) {
    const t1 = i / wanSegments;
    const t2 = (i + 1) / wanSegments;
    
    const p1 = quadraticBezierPoint(wan_start, wan_bend, wan_end, t1);
    const p2 = quadraticBezierPoint(wan_start, wan_bend, wan_end, t2);
    
    const bone: any = {
      id: `wan_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    // 设置骨骼层级关系
    if (i === 0) {
      bone.parent = `heng_segment_${hengSegments - 1}`;
      bones[hengSegments - 1].children.push(bone.id);
    } else {
      bone.parent = `wan_segment_${i - 1}`;
      bones[hengSegments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 钩的部分 - 直线段
  const gouLength = Math.sqrt((gou_end.x - gou_start.x) ** 2 + (gou_end.y - gou_start.y) ** 2);
  const gouSegments = maxSegment;
  
  for (let i = 0; i < gouSegments; i++) {
    const t1 = i / gouSegments;
    const t2 = (i + 1) / gouSegments;
    
    const p1 = {
      x: gou_start.x + (gou_end.x - gou_start.x) * t1,
      y: gou_start.y + (gou_end.y - gou_start.y) * t1
    };
    const p2 = {
      x: gou_start.x + (gou_end.x - gou_start.x) * t2,
      y: gou_start.y + (gou_end.y - gou_start.y) * t2
    };
    
    const bone: any = {
      id: `gou_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    // 设置骨骼层级关系
    if (i === 0) {
      bone.parent = `wan_segment_${wanSegments - 1}`;
      bones[hengSegments + wanSegments - 1].children.push(bone.id);
    } else {
      bone.parent = `gou_segment_${i - 1}`;
      bones[hengSegments + wanSegments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  return bones;
}

export const skeletonToBones_heng_zhe = (skeleton: any): any[] => {
  const bones: any[] = [];
  const { heng_start, heng_end, zhe_start, zhe_end } = skeleton;
  
  // 横的部分 - 直线段
  const hengLength = Math.sqrt((heng_end.x - heng_start.x) ** 2 + (heng_end.y - heng_start.y) ** 2);
  const hengSegments = maxSegment;
  
  for (let i = 0; i < hengSegments; i++) {
    const t1 = i / hengSegments;
    const t2 = (i + 1) / hengSegments;
    
    const p1 = {
      x: heng_start.x + (heng_end.x - heng_start.x) * t1,
      y: heng_start.y + (heng_end.y - heng_start.y) * t1
    };
    const p2 = {
      x: heng_start.x + (heng_end.x - heng_start.x) * t2,
      y: heng_start.y + (heng_end.y - heng_start.y) * t2
    };
    
    const bone: any = {
      id: `heng_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i > 0) {
      bone.parent = `heng_segment_${i - 1}`;
      bones[i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 折的部分 - 直线段
  const zheLength = Math.sqrt((zhe_end.x - zhe_start.x) ** 2 + (zhe_end.y - zhe_start.y) ** 2);
  const zheSegments = maxSegment;
  
  for (let i = 0; i < zheSegments; i++) {
    const t1 = i / zheSegments;
    const t2 = (i + 1) / zheSegments;
    
    const p1 = {
      x: zhe_start.x + (zhe_end.x - zhe_start.x) * t1,
      y: zhe_start.y + (zhe_end.y - zhe_start.y) * t1
    };
    const p2 = {
      x: zhe_start.x + (zhe_end.x - zhe_start.x) * t2,
      y: zhe_start.y + (zhe_end.y - zhe_start.y) * t2
    };
    
    const bone: any = {
      id: `zhe_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个折段连接到最后一个横段
      bone.parent = `heng_segment_${hengSegments - 1}`;
      bones[hengSegments - 1].children.push(bone.id);
    } else {
      bone.parent = `zhe_segment_${i - 1}`;
      bones[hengSegments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  return bones;
}

export const skeletonToBones_heng_zhe2 = (skeleton: any): any[] => {
  const bones: any[] = [];
  const { heng_start, heng_end, zhe_start, zhe_end } = skeleton;
  
  // 横的部分 - 直线段
  const hengLength = Math.sqrt((heng_end.x - heng_start.x) ** 2 + (heng_end.y - heng_start.y) ** 2);
  const hengSegments = maxSegment;
  
  for (let i = 0; i < hengSegments; i++) {
    const t1 = i / hengSegments;
    const t2 = (i + 1) / hengSegments;
    
    const p1 = {
      x: heng_start.x + (heng_end.x - heng_start.x) * t1,
      y: heng_start.y + (heng_end.y - heng_start.y) * t1
    };
    const p2 = {
      x: heng_start.x + (heng_end.x - heng_start.x) * t2,
      y: heng_start.y + (heng_end.y - heng_start.y) * t2
    };
    
    const bone: any = {
      id: `heng_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i > 0) {
      bone.parent = `heng_segment_${i - 1}`;
      bones[i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 折的部分 - 直线段
  const zheLength = Math.sqrt((zhe_end.x - zhe_start.x) ** 2 + (zhe_end.y - zhe_start.y) ** 2);
  const zheSegments = maxSegment;
  
  for (let i = 0; i < zheSegments; i++) {
    const t1 = i / zheSegments;
    const t2 = (i + 1) / zheSegments;
    
    const p1 = {
      x: zhe_start.x + (zhe_end.x - zhe_start.x) * t1,
      y: zhe_start.y + (zhe_end.y - zhe_start.y) * t1
    };
    const p2 = {
      x: zhe_start.x + (zhe_end.x - zhe_start.x) * t2,
      y: zhe_start.y + (zhe_end.y - zhe_start.y) * t2
    };
    
    const bone: any = {
      id: `zhe_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个折段连接到最后一个横段
      bone.parent = `heng_segment_${hengSegments - 1}`;
      bones[hengSegments - 1].children.push(bone.id);
    } else {
      bone.parent = `zhe_segment_${i - 1}`;
      bones[hengSegments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  return bones;
}

export const skeletonToBones_heng_zhe_wan = (skeleton: any): any[] => {
  const bones: any[] = [];
  const { heng_start, heng_end, zhe_start, zhe_end, wan_start, wan_end } = skeleton;
  
  // 横的部分 - 直线段
  const hengLength = Math.sqrt((heng_end.x - heng_start.x) ** 2 + (heng_end.y - heng_start.y) ** 2);
  const hengSegments = maxSegment;
  
  for (let i = 0; i < hengSegments; i++) {
    const t1 = i / hengSegments;
    const t2 = (i + 1) / hengSegments;
    
    const p1 = {
      x: heng_start.x + (heng_end.x - heng_start.x) * t1,
      y: heng_start.y + (heng_end.y - heng_start.y) * t1
    };
    const p2 = {
      x: heng_start.x + (heng_end.x - heng_start.x) * t2,
      y: heng_start.y + (heng_end.y - heng_start.y) * t2
    };
    
    const bone: any = {
      id: `heng_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i > 0) {
      bone.parent = `heng_segment_${i - 1}`;
      bones[i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 折的部分 - 直线段
  const zheLength = Math.sqrt((zhe_end.x - zhe_start.x) ** 2 + (zhe_end.y - zhe_start.y) ** 2);
  const zheSegments = maxSegment;
  
  for (let i = 0; i < zheSegments; i++) {
    const t1 = i / zheSegments;
    const t2 = (i + 1) / zheSegments;
    
    const p1 = {
      x: zhe_start.x + (zhe_end.x - zhe_start.x) * t1,
      y: zhe_start.y + (zhe_end.y - zhe_start.y) * t1
    };
    const p2 = {
      x: zhe_start.x + (zhe_end.x - zhe_start.x) * t2,
      y: zhe_start.y + (zhe_end.y - zhe_start.y) * t2
    };
    
    const bone: any = {
      id: `zhe_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个折段连接到最后一个横段
      bone.parent = `heng_segment_${hengSegments - 1}`;
      bones[hengSegments - 1].children.push(bone.id);
    } else {
      bone.parent = `zhe_segment_${i - 1}`;
      bones[hengSegments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 弯的部分 - 直线段
  const wanLength = Math.sqrt((wan_end.x - wan_start.x) ** 2 + (wan_end.y - wan_start.y) ** 2);
  const wanSegments = maxSegment;
  
  for (let i = 0; i < wanSegments; i++) {
    const t1 = i / wanSegments;
    const t2 = (i + 1) / wanSegments;
    
    const p1 = {
      x: wan_start.x + (wan_end.x - wan_start.x) * t1,
      y: wan_start.y + (wan_end.y - wan_start.y) * t1
    };
    const p2 = {
      x: wan_start.x + (wan_end.x - wan_start.x) * t2,
      y: wan_start.y + (wan_end.y - wan_start.y) * t2
    };
    
    const bone: any = {
      id: `wan_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个弯段连接到最后一个折段
      bone.parent = `zhe_segment_${zheSegments - 1}`;
      bones[hengSegments + zheSegments - 1].children.push(bone.id);
    } else {
      bone.parent = `wan_segment_${i - 1}`;
      bones[hengSegments + zheSegments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  return bones;
}

export const skeletonToBones_heng_zhe_wan_gou = (skeleton: any): any[] => {
  const bones: any[] = [];
  const { heng_start, heng_end, zhe_start, zhe_bend, zhe_end, wan_start, wan_end, gou_start, gou_end } = skeleton;
  
  // 横的部分 - 直线段
  const hengLength = Math.sqrt((heng_end.x - heng_start.x) ** 2 + (heng_end.y - heng_start.y) ** 2);
  const hengSegments = maxSegment;
  
  for (let i = 0; i < hengSegments; i++) {
    const t1 = i / hengSegments;
    const t2 = (i + 1) / hengSegments;
    
    const p1 = {
      x: heng_start.x + (heng_end.x - heng_start.x) * t1,
      y: heng_start.y + (heng_end.y - heng_start.y) * t1
    };
    const p2 = {
      x: heng_start.x + (heng_end.x - heng_start.x) * t2,
      y: heng_start.y + (heng_end.y - heng_start.y) * t2
    };
    
    const bone: any = {
      id: `heng_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i > 0) {
      bone.parent = `heng_segment_${i - 1}`;
      bones[i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
      // 折的部分 - 贝塞尔曲线段
    const zheSegments = maxSegment;
  for (let i = 0; i < zheSegments; i++) {
    const t1 = i / zheSegments;
    const t2 = (i + 1) / zheSegments;
    
    const p1 = quadraticBezierPoint(zhe_start, zhe_bend, zhe_end, t1);
    const p2 = quadraticBezierPoint(zhe_start, zhe_bend, zhe_end, t2);
    
    const bone: any = {
      id: `zhe_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    // 连接到横的最后一个骨骼
    if (i === 0) {
      bone.parent = `heng_segment_${hengSegments - 1}`;
      bones[hengSegments - 1].children.push(bone.id);
    } else {
      bone.parent = `zhe_segment_${i - 1}`;
      bones[bones.length - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 弯的部分 - 直线段
  const wanLength = Math.sqrt((wan_end.x - wan_start.x) ** 2 + (wan_end.y - wan_start.y) ** 2);
  const wanSegments = maxSegment;
  
  for (let i = 0; i < wanSegments; i++) {
    const t1 = i / wanSegments;
    const t2 = (i + 1) / wanSegments;
    
    const p1 = {
      x: wan_start.x + (wan_end.x - wan_start.x) * t1,
      y: wan_start.y + (wan_end.y - wan_start.y) * t1
    };
    const p2 = {
      x: wan_start.x + (wan_end.x - wan_start.x) * t2,
      y: wan_start.y + (wan_end.y - wan_start.y) * t2
    };
    
    const bone: any = {
      id: `wan_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    // 连接到折的最后一个骨骼
    if (i === 0) {
      bone.parent = `zhe_segment_${zheSegments - 1}`;
      bones[bones.length - 1].children.push(bone.id);
    } else {
      bone.parent = `wan_segment_${i - 1}`;
      bones[bones.length - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 钩的部分 - 直线段
  const gouLength = Math.sqrt((gou_end.x - gou_start.x) ** 2 + (gou_end.y - gou_start.y) ** 2);
  const gouSegments = maxSegment;
  
  for (let i = 0; i < gouSegments; i++) {
    const t1 = i / gouSegments;
    const t2 = (i + 1) / gouSegments;
    
    const p1 = {
      x: gou_start.x + (gou_end.x - gou_start.x) * t1,
      y: gou_start.y + (gou_end.y - gou_start.y) * t1
    };
    const p2 = {
      x: gou_start.x + (gou_end.x - gou_start.x) * t2,
      y: gou_start.y + (gou_end.y - gou_start.y) * t2
    };
    
    const bone: any = {
      id: `gou_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    // 连接到弯的最后一个骨骼
    if (i === 0) {
      bone.parent = `wan_segment_${wanSegments - 1}`;
      bones[bones.length - 1].children.push(bone.id);
    } else {
      bone.parent = `gou_segment_${i - 1}`;
      bones[bones.length - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  return bones;
}

export const skeletonToBones_heng_zhe_zhe_wan_gou = (skeleton: any): any[] => {
  const bones: any[] = [];
  const { heng_start, heng_end, zhe1_start, zhe1_end, zhe2_start, zhe2_end, wan_start, wan_end, gou_start, gou_end } = skeleton;
  
  // 横的部分 - 直线段
  const hengLength = Math.sqrt((heng_end.x - heng_start.x) ** 2 + (heng_end.y - heng_start.y) ** 2);
  const hengSegments = maxSegment;
  
  for (let i = 0; i < hengSegments; i++) {
    const t1 = i / hengSegments;
    const t2 = (i + 1) / hengSegments;
    
    const p1 = {
      x: heng_start.x + (heng_end.x - heng_start.x) * t1,
      y: heng_start.y + (heng_end.y - heng_start.y) * t1
    };
    const p2 = {
      x: heng_start.x + (heng_end.x - heng_start.x) * t2,
      y: heng_start.y + (heng_end.y - heng_start.y) * t2
    };
    
    const bone: any = {
      id: `heng_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i > 0) {
      bone.parent = `heng_segment_${i - 1}`;
      bones[i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }

  // 折1的部分 - 直线段
  const zhe1Length = Math.sqrt((zhe1_end.x - zhe1_start.x) ** 2 + (zhe1_end.y - zhe1_start.y) ** 2);
  const zhe1Segments = maxSegment;
  
  for (let i = 0; i < zhe1Segments; i++) {
    const t1 = i / zhe1Segments;
    const t2 = (i + 1) / zhe1Segments;
    
    const p1 = {
      x: zhe1_start.x + (zhe1_end.x - zhe1_start.x) * t1,
      y: zhe1_start.y + (zhe1_end.y - zhe1_start.y) * t1
    };
    const p2 = {
      x: zhe1_start.x + (zhe1_end.x - zhe1_start.x) * t2,
      y: zhe1_start.y + (zhe1_end.y - zhe1_start.y) * t2
    };
    
    const bone: any = {
      id: `zhe1_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个折1段连接到最后一个横段
      bone.parent = `heng_segment_${hengSegments - 1}`;
      bones[hengSegments - 1].children.push(bone.id);
    } else {
      bone.parent = `zhe1_segment_${i - 1}`;
      bones[hengSegments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 折2的部分 - 直线段
  const zhe2Length = Math.sqrt((zhe2_end.x - zhe2_start.x) ** 2 + (zhe2_end.y - zhe2_start.y) ** 2);
  const zhe2Segments = maxSegment;
  
  for (let i = 0; i < zhe2Segments; i++) {
    const t1 = i / zhe2Segments;
    const t2 = (i + 1) / zhe2Segments;
    
    const p1 = {
      x: zhe2_start.x + (zhe2_end.x - zhe2_start.x) * t1,
      y: zhe2_start.y + (zhe2_end.y - zhe2_start.y) * t1
    };
    const p2 = {
      x: zhe2_start.x + (zhe2_end.x - zhe2_start.x) * t2,
      y: zhe2_start.y + (zhe2_end.y - zhe2_start.y) * t2
    };
    
    const bone: any = {
      id: `zhe2_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个折2段连接到最后一个折1段
      bone.parent = `zhe1_segment_${zhe1Segments - 1}`;
      bones[hengSegments + zhe1Segments - 1].children.push(bone.id);
    } else {
      bone.parent = `zhe2_segment_${i - 1}`;
      bones[hengSegments + zhe1Segments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 弯的部分 - 直线段
  const wanLength = Math.sqrt((wan_end.x - wan_start.x) ** 2 + (wan_end.y - wan_start.y) ** 2);
  const wanSegments = maxSegment;
  
  for (let i = 0; i < wanSegments; i++) {
    const t1 = i / wanSegments;
    const t2 = (i + 1) / wanSegments;
    
    const p1 = {
      x: wan_start.x + (wan_end.x - wan_start.x) * t1,
      y: wan_start.y + (wan_end.y - wan_start.y) * t1
    };
    const p2 = {
      x: wan_start.x + (wan_end.x - wan_start.x) * t2,
      y: wan_start.y + (wan_end.y - wan_start.y) * t2
    };
    
    const bone: any = {
      id: `wan_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个弯段连接到最后一个折2段
      bone.parent = `zhe2_segment_${zhe2Segments - 1}`;
      bones[hengSegments + zhe1Segments + zhe2Segments - 1].children.push(bone.id);
    } else {
      bone.parent = `wan_segment_${i - 1}`;
      bones[hengSegments + zhe1Segments + zhe2Segments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 钩的部分 - 直线段
  const gouLength = Math.sqrt((gou_end.x - gou_start.x) ** 2 + (gou_end.y - gou_start.y) ** 2);
  const gouSegments = minSegment//maxSegment;
  
  for (let i = 0; i < gouSegments; i++) {
    const t1 = i / gouSegments;
    const t2 = (i + 1) / gouSegments;
    
    const p1 = {
      x: gou_start.x + (gou_end.x - gou_start.x) * t1,
      y: gou_start.y + (gou_end.y - gou_start.y) * t1
    };
    const p2 = {
      x: gou_start.x + (gou_end.x - gou_start.x) * t2,
      y: gou_start.y + (gou_end.y - gou_start.y) * t2
    };
    
    const bone: any = {
      id: `gou_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个钩段连接到最后一个弯段
      bone.parent = `wan_segment_${wanSegments - 1}`;
      bones[hengSegments + zhe1Segments + zhe2Segments + wanSegments - 1].children.push(bone.id);
    } else {
      bone.parent = `gou_segment_${i - 1}`;
      bones[hengSegments + zhe1Segments + zhe2Segments + wanSegments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  return bones;
}

export const skeletonToBones_heng_zhe_zhe_pie = (skeleton: any): any[] => {
  const bones: any[] = [];
  const { heng_start, heng_end, zhe1_start, zhe1_end, zhe2_start, zhe2_end, pie_start, pie_bend, pie_end } = skeleton;
  
  // 横的部分 - 直线段
  const hengLength = Math.sqrt((heng_end.x - heng_start.x) ** 2 + (heng_end.y - heng_start.y) ** 2);
  const hengSegments = maxSegment;
  
  for (let i = 0; i < hengSegments; i++) {
    const t1 = i / hengSegments;
    const t2 = (i + 1) / hengSegments;
    
    const p1 = {
      x: heng_start.x + (heng_end.x - heng_start.x) * t1,
      y: heng_start.y + (heng_end.y - heng_start.y) * t1
    };
    const p2 = {
      x: heng_start.x + (heng_end.x - heng_start.x) * t2,
      y: heng_start.y + (heng_end.y - heng_start.y) * t2
    };
    
    const bone: any = {
      id: `heng_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i > 0) {
      bone.parent = `heng_segment_${i - 1}`;
      bones[i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 折1的部分 - 直线段
  const zhe1Length = Math.sqrt((zhe1_end.x - zhe1_start.x) ** 2 + (zhe1_end.y - zhe1_start.y) ** 2);
  const zhe1Segments = maxSegment;
  
  for (let i = 0; i < zhe1Segments; i++) {
    const t1 = i / zhe1Segments;
    const t2 = (i + 1) / zhe1Segments;
    
    const p1 = {
      x: zhe1_start.x + (zhe1_end.x - zhe1_start.x) * t1,
      y: zhe1_start.y + (zhe1_end.y - zhe1_start.y) * t1
    };
    const p2 = {
      x: zhe1_start.x + (zhe1_end.x - zhe1_start.x) * t2,
      y: zhe1_start.y + (zhe1_end.y - zhe1_start.y) * t2
    };
    
    const bone: any = {
      id: `zhe1_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个折1段连接到最后一个横段
      bone.parent = `heng_segment_${hengSegments - 1}`;
      bones[hengSegments - 1].children.push(bone.id);
    } else {
      bone.parent = `zhe1_segment_${i - 1}`;
      bones[hengSegments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 折2的部分 - 直线段
  const zhe2Length = Math.sqrt((zhe2_end.x - zhe2_start.x) ** 2 + (zhe2_end.y - zhe2_start.y) ** 2);
  const zhe2Segments = maxSegment;
  
  for (let i = 0; i < zhe2Segments; i++) {
    const t1 = i / zhe2Segments;
    const t2 = (i + 1) / zhe2Segments;
    
    const p1 = {
      x: zhe2_start.x + (zhe2_end.x - zhe2_start.x) * t1,
      y: zhe2_start.y + (zhe2_end.y - zhe2_start.y) * t1
    };
    const p2 = {
      x: zhe2_start.x + (zhe2_end.x - zhe2_start.x) * t2,
      y: zhe2_start.y + (zhe2_end.y - zhe2_start.y) * t2
    };
    
    const bone: any = {
      id: `zhe2_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个折2段连接到最后一个折1段
      bone.parent = `zhe1_segment_${zhe1Segments - 1}`;
      bones[hengSegments + zhe1Segments - 1].children.push(bone.id);
    } else {
      bone.parent = `zhe2_segment_${i - 1}`;
      bones[hengSegments + zhe1Segments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 撇的部分 - 分为两段：pie_start到pie_bend，pie_bend到pie_end
  const pie1Length = Math.sqrt((pie_bend.x - pie_start.x) ** 2 + (pie_bend.y - pie_start.y) ** 2);
  const pie1Segments = maxSegment;
  
  for (let i = 0; i < pie1Segments; i++) {
    const t1 = i / pie1Segments;
    const t2 = (i + 1) / pie1Segments;
    
    const p1 = {
      x: pie_start.x + (pie_bend.x - pie_start.x) * t1,
      y: pie_start.y + (pie_bend.y - pie_start.y) * t1
    };
    const p2 = {
      x: pie_start.x + (pie_bend.x - pie_start.x) * t2,
      y: pie_start.y + (pie_bend.y - pie_start.y) * t2
    };
    
    const bone: any = {
      id: `pie1_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个撇段连接到最后一个折2段
      bone.parent = `zhe2_segment_${zhe2Segments - 1}`;
      bones[hengSegments + zhe1Segments + zhe2Segments - 1].children.push(bone.id);
    } else {
      bone.parent = `pie1_segment_${i - 1}`;
      bones[hengSegments + zhe1Segments + zhe2Segments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 撇的第二段：pie_bend到pie_end
  const pie2Length = Math.sqrt((pie_end.x - pie_bend.x) ** 2 + (pie_end.y - pie_bend.y) ** 2);
  const pie2Segments = maxSegment;
  
  for (let i = 0; i < pie2Segments; i++) {
    const t1 = i / pie2Segments;
    const t2 = (i + 1) / pie2Segments;
    
    const p1 = {
      x: pie_bend.x + (pie_end.x - pie_bend.x) * t1,
      y: pie_bend.y + (pie_end.y - pie_bend.y) * t1
    };
    const p2 = {
      x: pie_bend.x + (pie_end.x - pie_bend.x) * t2,
      y: pie_bend.y + (pie_end.y - pie_bend.y) * t2
    };
    
    const bone: any = {
      id: `pie2_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个撇2段连接到最后一个撇1段
      bone.parent = `pie1_segment_${pie1Segments - 1}`;
      bones[hengSegments + zhe1Segments + zhe2Segments + pie1Segments - 1].children.push(bone.id);
    } else {
      bone.parent = `pie2_segment_${i - 1}`;
      bones[hengSegments + zhe1Segments + zhe2Segments + pie1Segments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  return bones;
}

export const skeletonToBones_heng_zhe_tiao = (skeleton: any): any[] => {
  const bones: any[] = [];
  const { heng_start, heng_end, zhe_start, zhe_end, tiao_start, tiao_end } = skeleton;
  
  // 横的部分 - 直线段
  const hengLength = Math.sqrt((heng_end.x - heng_start.x) ** 2 + (heng_end.y - heng_start.y) ** 2);
  const hengSegments = maxSegment;
  
  for (let i = 0; i < hengSegments; i++) {
    const t1 = i / hengSegments;
    const t2 = (i + 1) / hengSegments;
    
    const p1 = {
      x: heng_start.x + (heng_end.x - heng_start.x) * t1,
      y: heng_start.y + (heng_end.y - heng_start.y) * t1
    };
    const p2 = {
      x: heng_start.x + (heng_end.x - heng_start.x) * t2,
      y: heng_start.y + (heng_end.y - heng_start.y) * t2
    };
    
    const bone: any = {
      id: `heng_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i > 0) {
      bone.parent = `heng_segment_${i - 1}`;
      bones[i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 折的部分 - 直线段
  const zheLength = Math.sqrt((zhe_end.x - zhe_start.x) ** 2 + (zhe_end.y - zhe_start.y) ** 2);
  const zheSegments = maxSegment;
  
  for (let i = 0; i < zheSegments; i++) {
    const t1 = i / zheSegments;
    const t2 = (i + 1) / zheSegments;
    
    const p1 = {
      x: zhe_start.x + (zhe_end.x - zhe_start.x) * t1,
      y: zhe_start.y + (zhe_end.y - zhe_start.y) * t1
    };
    const p2 = {
      x: zhe_start.x + (zhe_end.x - zhe_start.x) * t2,
      y: zhe_start.y + (zhe_end.y - zhe_start.y) * t2
    };
    
    const bone: any = {
      id: `zhe_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个折段连接到最后一个横段
      bone.parent = `heng_segment_${hengSegments - 1}`;
      bones[hengSegments - 1].children.push(bone.id);
    } else {
      bone.parent = `zhe_segment_${i - 1}`;
      bones[hengSegments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 挑的部分 - 直线段
  const tiaoLength = Math.sqrt((tiao_end.x - tiao_start.x) ** 2 + (tiao_end.y - tiao_start.y) ** 2);
  const tiaoSegments = maxSegment;
  
  for (let i = 0; i < tiaoSegments; i++) {
    const t1 = i / tiaoSegments;
    const t2 = (i + 1) / tiaoSegments;
    
    const p1 = {
      x: tiao_start.x + (tiao_end.x - tiao_start.x) * t1,
      y: tiao_start.y + (tiao_end.y - tiao_start.y) * t1
    };
    const p2 = {
      x: tiao_start.x + (tiao_end.x - tiao_start.x) * t2,
      y: tiao_start.y + (tiao_end.y - tiao_start.y) * t2
    };
    
    const bone: any = {
      id: `tiao_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个挑段连接到最后一个折段
      bone.parent = `zhe_segment_${zheSegments - 1}`;
      bones[hengSegments + zheSegments - 1].children.push(bone.id);
    } else {
      bone.parent = `tiao_segment_${i - 1}`;
      bones[hengSegments + zheSegments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  return bones;
}

export const skeletonToBones_heng_zhe_gou = (skeleton: any): any[] => {
  const bones: any[] = [];
  const { heng_start, heng_end, zhe_start, zhe_end, gou_start, gou_end } = skeleton;
  
  // 横的部分 - 直线段
  const hengLength = Math.sqrt((heng_end.x - heng_start.x) ** 2 + (heng_end.y - heng_start.y) ** 2);
  const hengSegments = maxSegment;
  
  for (let i = 0; i < hengSegments; i++) {
    const t1 = i / hengSegments;
    const t2 = (i + 1) / hengSegments;
    
    const p1 = {
      x: heng_start.x + (heng_end.x - heng_start.x) * t1,
      y: heng_start.y + (heng_end.y - heng_start.y) * t1
    };
    const p2 = {
      x: heng_start.x + (heng_end.x - heng_start.x) * t2,
      y: heng_start.y + (heng_end.y - heng_start.y) * t2
    };
    
    const bone: any = {
      id: `heng_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i > 0) {
      bone.parent = `heng_segment_${i - 1}`;
      bones[i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 折的部分 - 直线段
  const zheLength = Math.sqrt((zhe_end.x - zhe_start.x) ** 2 + (zhe_end.y - zhe_start.y) ** 2);
  const zheSegments = maxSegment;
  
  for (let i = 0; i < zheSegments; i++) {
    const t1 = i / zheSegments;
    const t2 = (i + 1) / zheSegments;
    
    const p1 = {
      x: zhe_start.x + (zhe_end.x - zhe_start.x) * t1,
      y: zhe_start.y + (zhe_end.y - zhe_start.y) * t1
    };
    const p2 = {
      x: zhe_start.x + (zhe_end.x - zhe_start.x) * t2,
      y: zhe_start.y + (zhe_end.y - zhe_start.y) * t2
    };
    
    const bone: any = {
      id: `zhe_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个折段连接到最后一个横段
      bone.parent = `heng_segment_${hengSegments - 1}`;
      bones[hengSegments - 1].children.push(bone.id);
    } else {
      bone.parent = `zhe_segment_${i - 1}`;
      bones[hengSegments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 钩的部分 - 直线段
  const gouLength = Math.sqrt((gou_end.x - gou_start.x) ** 2 + (gou_end.y - gou_start.y) ** 2);
  const gouSegments = maxSegment;
  
  for (let i = 0; i < gouSegments; i++) {
    const t1 = i / gouSegments;
    const t2 = (i + 1) / gouSegments;
    
    const p1 = {
      x: gou_start.x + (gou_end.x - gou_start.x) * t1,
      y: gou_start.y + (gou_end.y - gou_start.y) * t1
    };
    const p2 = {
      x: gou_start.x + (gou_end.x - gou_start.x) * t2,
      y: gou_start.y + (gou_end.y - gou_start.y) * t2
    };
    
    const bone: any = {
      id: `gou_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个钩段连接到最后一个折段
      bone.parent = `zhe_segment_${zheSegments - 1}`;
      bones[hengSegments + zheSegments - 1].children.push(bone.id);
    } else {
      bone.parent = `gou_segment_${i - 1}`;
      bones[hengSegments + zheSegments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  return bones;
}

export const skeletonToBones_heng_pie = (skeleton: any): any[] => {
  const bones: any[] = [];
  const { heng_start, heng_end, pie_start, pie_end, pie_bend } = skeleton;
  
  // 横的部分 - 直线段
  const hengLength = Math.sqrt((heng_end.x - heng_start.x) ** 2 + (heng_end.y - heng_start.y) ** 2);
  const hengSegments = maxSegment;
  
  for (let i = 0; i < hengSegments; i++) {
    const t1 = i / hengSegments;
    const t2 = (i + 1) / hengSegments;
    
    const p1 = {
      x: heng_start.x + (heng_end.x - heng_start.x) * t1,
      y: heng_start.y + (heng_end.y - heng_start.y) * t1
    };
    const p2 = {
      x: heng_start.x + (heng_end.x - heng_start.x) * t2,
      y: heng_start.y + (heng_end.y - heng_start.y) * t2
    };
    
    const bone: any = {
      id: `heng_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i > 0) {
      bone.parent = `heng_segment_${i - 1}`;
      bones[i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 撇的部分 - 贝塞尔曲线段
  const pieSegments = maxSegment;
  for (let i = 0; i < pieSegments; i++) {
    const t1 = i / pieSegments;
    const t2 = (i + 1) / pieSegments;
    
    const p1 = quadraticBezierPoint(pie_start, pie_bend, pie_end, t1);
    const p2 = quadraticBezierPoint(pie_start, pie_bend, pie_end, t2);
    
    const bone: any = {
      id: `pie_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个撇段连接到最后一个横段
      bone.parent = `heng_segment_${hengSegments - 1}`;
      bones[hengSegments - 1].children.push(bone.id);
    } else {
      bone.parent = `pie_segment_${i - 1}`;
      bones[hengSegments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  return bones;
}

export const skeletonToBones_heng_pie_wan_gou = (skeleton: any): any[] => {
  const bones: any[] = [];
  const { heng_start, heng_end, pie_start, pie_end, pie_bend, wangou_start, wangou_end, wangou_bend } = skeleton;
  
  // 横的部分 - 直线段
  const hengLength = Math.sqrt((heng_end.x - heng_start.x) ** 2 + (heng_end.y - heng_start.y) ** 2);
  const hengSegments = maxSegment;
  
  for (let i = 0; i < hengSegments; i++) {
    const t1 = i / hengSegments;
    const t2 = (i + 1) / hengSegments;
    
    const p1 = {
      x: heng_start.x + (heng_end.x - heng_start.x) * t1,
      y: heng_start.y + (heng_end.y - heng_start.y) * t1
    };
    const p2 = {
      x: heng_start.x + (heng_end.x - heng_start.x) * t2,
      y: heng_start.y + (heng_end.y - heng_start.y) * t2
    };
    
    const bone: any = {
      id: `heng_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i > 0) {
      bone.parent = `heng_segment_${i - 1}`;
      bones[i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 撇的部分 - 贝塞尔曲线段
  const pieSegments = maxSegment;
  for (let i = 0; i < pieSegments; i++) {
    const t1 = i / pieSegments;
    const t2 = (i + 1) / pieSegments;
    
    const p1 = {
      x: pie_start.x + (pie_end.x - pie_start.x) * t1,
      y: pie_start.y + (pie_end.y - pie_start.y) * t1
    };
    const p2 = {
      x: pie_start.x + (pie_end.x - pie_start.x) * t2,
      y: pie_start.y + (pie_end.y - pie_start.y) * t2
    };
    
    const bone: any = {
      id: `pie_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个撇段连接到最后一个横段
      bone.parent = `heng_segment_${hengSegments - 1}`;
      bones[hengSegments - 1].children.push(bone.id);
    } else {
      bone.parent = `pie_segment_${i - 1}`;
      bones[hengSegments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 弯钩的部分 - 贝塞尔曲线段
  const wangouSegments = maxSegment;
  for (let i = 0; i < wangouSegments; i++) {
    const t1 = i / wangouSegments;
    const t2 = (i + 1) / wangouSegments;
    
    const p1 = quadraticBezierPoint(wangou_start, wangou_bend, wangou_end, t1);
    const p2 = quadraticBezierPoint(wangou_start, wangou_bend, wangou_end, t2);
    
    const bone: any = {
      id: `wangou_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个弯钩段连接到最后一个撇段
      bone.parent = `pie_segment_${pieSegments - 1}`;
      bones[hengSegments + pieSegments - 1].children.push(bone.id);
    } else {
      bone.parent = `wangou_segment_${i - 1}`;
      bones[hengSegments + pieSegments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 钩的部分 - 贝塞尔曲线段
  const gouLength = Math.sqrt((wangou_end.x - wangou_start.x) ** 2 + (wangou_end.y - wangou_start.y) ** 2);
  const gouSegments = maxSegment;
  for (let i = 0; i < gouSegments; i++) {
    const t1 = i / gouSegments;
    const t2 = (i + 1) / gouSegments;
    
    const p1 = quadraticBezierPoint(wangou_start, wangou_bend, wangou_end, t1);
    const p2 = quadraticBezierPoint(wangou_start, wangou_bend, wangou_end, t2);
    
    const bone: any = {
      id: `gou_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个钩段连接到最后一个弯钩段
      bone.parent = `wangou_segment_${wangouSegments - 1}`;
      bones[hengSegments + pieSegments + wangouSegments - 1].children.push(bone.id);
    } else {
      bone.parent = `gou_segment_${i - 1}`;
      bones[hengSegments + pieSegments + wangouSegments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  return bones;
}

export const skeletonToBones_heng_gou = (skeleton: any): any[] => {
  const bones: any[] = [];
  const { heng_start, heng_end, gou_start, gou_end } = skeleton;
  
  // 横的部分 - 直线段
  const hengLength = Math.sqrt((heng_end.x - heng_start.x) ** 2 + (heng_end.y - heng_start.y) ** 2);
  const hengSegments = maxSegment;
  
  for (let i = 0; i < hengSegments; i++) {
    const t1 = i / hengSegments;
    const t2 = (i + 1) / hengSegments;
    
    const p1 = {
      x: heng_start.x + (heng_end.x - heng_start.x) * t1,
      y: heng_start.y + (heng_end.y - heng_start.y) * t1
    };
    const p2 = {
      x: heng_start.x + (heng_end.x - heng_start.x) * t2,
      y: heng_start.y + (heng_end.y - heng_start.y) * t2
    };
    
    bones.push({
      id: `heng_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    });
  }
  
  // 钩的部分 - 直线段
  const gouLength = Math.sqrt((gou_end.x - gou_start.x) ** 2 + (gou_end.y - gou_start.y) ** 2);
  const gouSegments = maxSegment;
  
  for (let i = 0; i < gouSegments; i++) {
    const t1 = i / gouSegments;
    const t2 = (i + 1) / gouSegments;
    
    const p1 = {
      x: gou_start.x + (gou_end.x - gou_start.x) * t1,
      y: gou_start.y + (gou_end.y - gou_start.y) * t1
    };
    const p2 = {
      x: gou_start.x + (gou_end.x - gou_start.x) * t2,
      y: gou_start.y + (gou_end.y - gou_start.y) * t2
    };
    
    const bone: any = {
      id: `gou_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    // 设置骨骼层级关系
    if (i === 0) {
      bone.parent = `heng_segment_${hengSegments - 1}`;
      bones[hengSegments - 1].children.push(bone.id);
    } else {
      bone.parent = `gou_segment_${i - 1}`;
      bones[hengSegments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  return bones;
}

export const skeletonToBones_dian = (skeleton: any): any[] => {
  const bones: any[] = [];
  const { start, bend, end } = skeleton;
  
  // 贝塞尔曲线段
  const segments = maxSegment;
  for (let i = 0; i < segments; i++) {
    const t1 = i / segments;
    const t2 = (i + 1) / segments;
    
    const p1 = quadraticBezierPoint(start, bend, end, t1);
    const p2 = quadraticBezierPoint(start, bend, end, t2);
    
    const bone: any = {
      id: `segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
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
  
  return bones;
}

export const skeletonToBones_shu = (skeleton: any): any[] => {
  const bones: any[] = [];
  const { start, end } = skeleton;
  
  // 直线段
  const totalLength = Math.sqrt((end.x - start.x) ** 2 + (end.y - start.y) ** 2);
  const segments = maxSegment;
  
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
    
    const bone: any = {
      id: `segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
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
  
  return bones;
}

export const skeletonToBones_shu_wan = (skeleton: any): any[] => {
  const bones: any[] = [];
  const { shu_start, shu_end, wan_start, wan_end } = skeleton;
  
  // 竖的部分 - 直线段
  const shuLength = Math.sqrt((shu_end.x - shu_start.x) ** 2 + (shu_end.y - shu_start.y) ** 2);
  const shuSegments = maxSegment;
  
  for (let i = 0; i < shuSegments; i++) {
    const t1 = i / shuSegments;
    const t2 = (i + 1) / shuSegments;
    
    const p1 = {
      x: shu_start.x + (shu_end.x - shu_start.x) * t1,
      y: shu_start.y + (shu_end.y - shu_start.y) * t1
    };
    const p2 = {
      x: shu_start.x + (shu_end.x - shu_start.x) * t2,
      y: shu_start.y + (shu_end.y - shu_start.y) * t2
    };
    
    const bone: any = {
      id: `shu_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i > 0) {
      bone.parent = `shu_segment_${i - 1}`;
      bones[i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 弯的部分 - 直线段
  const wanLength = Math.sqrt((wan_end.x - wan_start.x) ** 2 + (wan_end.y - wan_start.y) ** 2);
  const wanSegments = maxSegment;
  
  for (let i = 0; i < wanSegments; i++) {
    const t1 = i / wanSegments;
    const t2 = (i + 1) / wanSegments;
    
    const p1 = {
      x: wan_start.x + (wan_end.x - wan_start.x) * t1,
      y: wan_start.y + (wan_end.y - wan_start.y) * t1
    };
    const p2 = {
      x: wan_start.x + (wan_end.x - wan_start.x) * t2,
      y: wan_start.y + (wan_end.y - wan_start.y) * t2
    };
    
    const bone: any = {
      id: `wan_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个弯段连接到最后一个竖段
      bone.parent = `shu_segment_${shuSegments - 1}`;
      bones[shuSegments - 1].children.push(bone.id);
    } else {
      bone.parent = `wan_segment_${i - 1}`;
      bones[shuSegments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  return bones;
}

export const skeletonToBones_shu_wan_gou = (skeleton: any): any[] => {
  const bones: any[] = [];
  const { shu_start, shu_end, wan_start, wan_end, gou_start, gou_end } = skeleton;
  
  // 竖的部分 - 直线段
  const shuLength = Math.sqrt((shu_end.x - shu_start.x) ** 2 + (shu_end.y - shu_start.y) ** 2);
  const shuSegments = maxSegment;
  
  for (let i = 0; i < shuSegments; i++) {
    const t1 = i / shuSegments;
    const t2 = (i + 1) / shuSegments;
    
    const p1 = {
      x: shu_start.x + (shu_end.x - shu_start.x) * t1,
      y: shu_start.y + (shu_end.y - shu_start.y) * t1
    };
    const p2 = {
      x: shu_start.x + (shu_end.x - shu_start.x) * t2,
      y: shu_start.y + (shu_end.y - shu_start.y) * t2
    };
    
    const bone: any = {
      id: `shu_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i > 0) {
      bone.parent = `shu_segment_${i - 1}`;
      bones[i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 弯的部分 - 直线段
  const wanLength = Math.sqrt((wan_end.x - wan_start.x) ** 2 + (wan_end.y - wan_start.y) ** 2);
  const wanSegments = maxSegment;
  
  for (let i = 0; i < wanSegments; i++) {
    const t1 = i / wanSegments;
    const t2 = (i + 1) / wanSegments;
    
    const p1 = {
      x: wan_start.x + (wan_end.x - wan_start.x) * t1,
      y: wan_start.y + (wan_end.y - wan_start.y) * t1
    };
    const p2 = {
      x: wan_start.x + (wan_end.x - wan_start.x) * t2,
      y: wan_start.y + (wan_end.y - wan_start.y) * t2
    };
    
    const bone: any = {
      id: `wan_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个弯段连接到最后一个竖段
      bone.parent = `shu_segment_${shuSegments - 1}`;
      bones[shuSegments - 1].children.push(bone.id);
    } else {
      bone.parent = `wan_segment_${i - 1}`;
      bones[shuSegments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 钩的部分 - 直线段
  const gouLength = Math.sqrt((gou_end.x - gou_start.x) ** 2 + (gou_end.y - gou_start.y) ** 2);
  const gouSegments = maxSegment;
  
  for (let i = 0; i < gouSegments; i++) {
    const t1 = i / gouSegments;
    const t2 = (i + 1) / gouSegments;
    
    const p1 = {
      x: gou_start.x + (gou_end.x - gou_start.x) * t1,
      y: gou_start.y + (gou_end.y - gou_start.y) * t1
    };
    const p2 = {
      x: gou_start.x + (gou_end.x - gou_start.x) * t2,
      y: gou_start.y + (gou_end.y - gou_start.y) * t2
    };
    
    const bone: any = {
      id: `gou_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个钩段连接到最后一个弯段
      bone.parent = `wan_segment_${wanSegments - 1}`;
      bones[shuSegments + wanSegments - 1].children.push(bone.id);
    } else {
      bone.parent = `gou_segment_${i - 1}`;
      bones[shuSegments + wanSegments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  return bones;
}

export const skeletonToBones_shu_zhe = (skeleton: any): any[] => {
  const bones: any[] = [];
  const { shu_start, shu_end, zhe_start, zhe_end } = skeleton;
  
  // 竖的部分 - 直线段
  const shuLength = Math.sqrt((shu_end.x - shu_start.x) ** 2 + (shu_end.y - shu_start.y) ** 2);
  const shuSegments = maxSegment;
  
  for (let i = 0; i < shuSegments; i++) {
    const t1 = i / shuSegments;
    const t2 = (i + 1) / shuSegments;
    
    const p1 = {
      x: shu_start.x + (shu_end.x - shu_start.x) * t1,
      y: shu_start.y + (shu_end.y - shu_start.y) * t1
    };
    const p2 = {
      x: shu_start.x + (shu_end.x - shu_start.x) * t2,
      y: shu_start.y + (shu_end.y - shu_start.y) * t2
    };
    
    const bone: any = {
      id: `shu_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i > 0) {
      bone.parent = `shu_segment_${i - 1}`;
      bones[i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 折的部分 - 直线段
  const zheLength = Math.sqrt((zhe_end.x - zhe_start.x) ** 2 + (zhe_end.y - zhe_start.y) ** 2);
  const zheSegments = maxSegment;
  
  for (let i = 0; i < zheSegments; i++) {
    const t1 = i / zheSegments;
    const t2 = (i + 1) / zheSegments;
    
    const p1 = {
      x: zhe_start.x + (zhe_end.x - zhe_start.x) * t1,
      y: zhe_start.y + (zhe_end.y - zhe_start.y) * t1
    };
    const p2 = {
      x: zhe_start.x + (zhe_end.x - zhe_start.x) * t2,
      y: zhe_start.y + (zhe_end.y - zhe_start.y) * t2
    };
    
    const bone: any = {
      id: `zhe_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个折段连接到最后一个竖段
      bone.parent = `shu_segment_${shuSegments - 1}`;
      bones[shuSegments - 1].children.push(bone.id);
    } else {
      bone.parent = `zhe_segment_${i - 1}`;
      bones[shuSegments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  return bones;
}

export const skeletonToBones_shu_zhe_zhe_gou = (skeleton: any): any[] => {
  const bones: any[] = [];
  const { shu_start, shu_end, zhe1_start, zhe1_end, zhe2_start, zhe2_end, gou_start, gou_end } = skeleton;
  
  // 竖的部分 - 直线段
  const shuLength = Math.sqrt((shu_end.x - shu_start.x) ** 2 + (shu_end.y - shu_start.y) ** 2);
  const shuSegments = maxSegment;
  
  for (let i = 0; i < shuSegments; i++) {
    const t1 = i / shuSegments;
    const t2 = (i + 1) / shuSegments;
    
    const p1 = {
      x: shu_start.x + (shu_end.x - shu_start.x) * t1,
      y: shu_start.y + (shu_end.y - shu_start.y) * t1
    };
    const p2 = {
      x: shu_start.x + (shu_end.x - shu_start.x) * t2,
      y: shu_start.y + (shu_end.y - shu_start.y) * t2
    };
    
    const bone: any = {
      id: `shu_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i > 0) {
      bone.parent = `shu_segment_${i - 1}`;
      bones[i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 折1的部分 - 直线段
  const zhe1Length = Math.sqrt((zhe1_end.x - zhe1_start.x) ** 2 + (zhe1_end.y - zhe1_start.y) ** 2);
  const zhe1Segments = maxSegment;
  
  for (let i = 0; i < zhe1Segments; i++) {
    const t1 = i / zhe1Segments;
    const t2 = (i + 1) / zhe1Segments;
    
    const p1 = {
      x: zhe1_start.x + (zhe1_end.x - zhe1_start.x) * t1,
      y: zhe1_start.y + (zhe1_end.y - zhe1_start.y) * t1
    };
    const p2 = {
      x: zhe1_start.x + (zhe1_end.x - zhe1_start.x) * t2,
      y: zhe1_start.y + (zhe1_end.y - zhe1_start.y) * t2
    };
    
    const bone: any = {
      id: `zhe1_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个折1段连接到最后一个竖段
      bone.parent = `shu_segment_${shuSegments - 1}`;
      bones[shuSegments - 1].children.push(bone.id);
    } else {
      bone.parent = `zhe1_segment_${i - 1}`;
      bones[shuSegments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 折2的部分 - 直线段
  const zhe2Length = Math.sqrt((zhe2_end.x - zhe2_start.x) ** 2 + (zhe2_end.y - zhe2_start.y) ** 2);
  const zhe2Segments = maxSegment;
  
  for (let i = 0; i < zhe2Segments; i++) {
    const t1 = i / zhe2Segments;
    const t2 = (i + 1) / zhe2Segments;
    
    const p1 = {
      x: zhe2_start.x + (zhe2_end.x - zhe2_start.x) * t1,
      y: zhe2_start.y + (zhe2_end.y - zhe2_start.y) * t1
    };
    const p2 = {
      x: zhe2_start.x + (zhe2_end.x - zhe2_start.x) * t2,
      y: zhe2_start.y + (zhe2_end.y - zhe2_start.y) * t2
    };
    
    const bone: any = {
      id: `zhe2_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个折2段连接到最后一个折1段
      bone.parent = `zhe1_segment_${zhe1Segments - 1}`;
      bones[shuSegments + zhe1Segments - 1].children.push(bone.id);
    } else {
      bone.parent = `zhe2_segment_${i - 1}`;
      bones[shuSegments + zhe1Segments + i - 1].children.push(bone.id);
    }

    bones.push(bone);
  }
  
  // 钩的部分 - 直线段
  const gouLength = Math.sqrt((gou_end.x - gou_start.x) ** 2 + (gou_end.y - gou_start.y) ** 2);
  const gouSegments = maxSegment;
  
  for (let i = 0; i < gouSegments; i++) {
    const t1 = i / gouSegments;
    const t2 = (i + 1) / gouSegments;
    
    const p1 = {
      x: gou_start.x + (gou_end.x - gou_start.x) * t1,
      y: gou_start.y + (gou_end.y - gou_start.y) * t1
    };
    const p2 = {
      x: gou_start.x + (gou_end.x - gou_start.x) * t2,
      y: gou_start.y + (gou_end.y - gou_start.y) * t2
    };
    
    const bone: any = {
      id: `gou_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个钩段连接到最后一个折2段
      bone.parent = `zhe2_segment_${zhe2Segments - 1}`;
      bones[shuSegments + zhe1Segments + zhe2Segments - 1].children.push(bone.id);
    } else {
      bone.parent = `gou_segment_${i - 1}`;
      bones[shuSegments + zhe1Segments + zhe2Segments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  return bones;
}

export const skeletonToBones_shu_tiao = (skeleton: any): any[] => {
  const bones: any[] = [];
  const { shu_start, shu_end, tiao_start, tiao_end } = skeleton;
  
  // 竖的部分 - 直线段
  const shuLength = Math.sqrt((shu_end.x - shu_start.x) ** 2 + (shu_end.y - shu_start.y) ** 2);
  const shuSegments = maxSegment;
  
  for (let i = 0; i < shuSegments; i++) {
    const t1 = i / shuSegments;
    const t2 = (i + 1) / shuSegments;
    
    const p1 = {
      x: shu_start.x + (shu_end.x - shu_start.x) * t1,
      y: shu_start.y + (shu_end.y - shu_start.y) * t1
    };
    const p2 = {
      x: shu_start.x + (shu_end.x - shu_start.x) * t2,
      y: shu_start.y + (shu_end.y - shu_start.y) * t2
    };
    
    const bone: any = {
      id: `shu_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i > 0) {
      bone.parent = `shu_segment_${i - 1}`;
      bones[i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 挑的部分 - 直线段
  const tiaoLength = Math.sqrt((tiao_end.x - tiao_start.x) ** 2 + (tiao_end.y - tiao_start.y) ** 2);
  const tiaoSegments = maxSegment;
  
  for (let i = 0; i < tiaoSegments; i++) {
    const t1 = i / tiaoSegments;
    const t2 = (i + 1) / tiaoSegments;
    
    const p1 = {
      x: tiao_start.x + (tiao_end.x - tiao_start.x) * t1,
      y: tiao_start.y + (tiao_end.y - tiao_start.y) * t1
    };
    const p2 = {
      x: tiao_start.x + (tiao_end.x - tiao_start.x) * t2,
      y: tiao_start.y + (tiao_end.y - tiao_start.y) * t2
    };
    
    const bone: any = {
      id: `tiao_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个挑段连接到最后一个竖段
      bone.parent = `shu_segment_${shuSegments - 1}`;
      bones[shuSegments - 1].children.push(bone.id);
    } else {
      bone.parent = `tiao_segment_${i - 1}`;
      bones[shuSegments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  return bones;
}

export const skeletonToBones_shu_pie = (skeleton: any): any[] => {
  const bones: any[] = [];
  const { shu_start, shu_end, pie_start, pie_bend, pie_end } = skeleton;
  
  // 竖的部分 - 直线段
  const shuLength = Math.sqrt((shu_end.x - shu_start.x) ** 2 + (shu_end.y - shu_start.y) ** 2);
  const shuSegments = maxSegment;
  
  for (let i = 0; i < shuSegments; i++) {
    const t1 = i / shuSegments;
    const t2 = (i + 1) / shuSegments;
    
    const p1 = {
      x: shu_start.x + (shu_end.x - shu_start.x) * t1,
      y: shu_start.y + (shu_end.y - shu_start.y) * t1
    };
    const p2 = {
      x: shu_start.x + (shu_end.x - shu_start.x) * t2,
      y: shu_start.y + (shu_end.y - shu_start.y) * t2
    };
    
    bones.push({
      id: `shu_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    });
  }
  
  // 撇的部分 - 贝塞尔曲线段
  const pieSegments = maxSegment;
  for (let i = 0; i < pieSegments; i++) {
    const t1 = i / pieSegments;
    const t2 = (i + 1) / pieSegments;
    
    const p1 = quadraticBezierPoint(pie_start, pie_bend, pie_end, t1);
    const p2 = quadraticBezierPoint(pie_start, pie_bend, pie_end, t2);
    
    const bone: any = {
      id: `pie_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    // 设置骨骼层级关系
    if (i === 0) {
      bone.parent = `shu_segment_${shuSegments - 1}`;
      bones[shuSegments - 1].children.push(bone.id);
    } else {
      bone.parent = `pie_segment_${i - 1}`;
      bones[shuSegments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  return bones;
}

export const skeletonToBones_shu_gou = (skeleton: any): any[] => {
  const bones: any[] = [];
  const { shu_start, shu_end, gou_start, gou_end } = skeleton;
  
  // 竖的部分 - 直线段
  const shuLength = Math.sqrt((shu_end.x - shu_start.x) ** 2 + (shu_end.y - shu_start.y) ** 2);
  const shuSegments = maxSegment;
  
  for (let i = 0; i < shuSegments; i++) {
    const t1 = i / shuSegments;
    const t2 = (i + 1) / shuSegments;
    
    const p1 = {
      x: shu_start.x + (shu_end.x - shu_start.x) * t1,
      y: shu_start.y + (shu_end.y - shu_start.y) * t1
    };
    const p2 = {
      x: shu_start.x + (shu_end.x - shu_start.x) * t2,
      y: shu_start.y + (shu_end.y - shu_start.y) * t2
    };
    
    const bone: any = {
      id: `shu_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i > 0) {
      bone.parent = `shu_segment_${i - 1}`;
      bones[i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  // 钩的部分 - 直线段
  const gouLength = Math.sqrt((gou_end.x - gou_start.x) ** 2 + (gou_end.y - gou_start.y) ** 2);
  const gouSegments = maxSegment;
  
  for (let i = 0; i < gouSegments; i++) {
    const t1 = i / gouSegments;
    const t2 = (i + 1) / gouSegments;
    
    const p1 = {
      x: gou_start.x + (gou_end.x - gou_start.x) * t1,
      y: gou_start.y + (gou_end.y - gou_start.y) * t1
    };
    const p2 = {
      x: gou_start.x + (gou_end.x - gou_start.x) * t2,
      y: gou_start.y + (gou_end.y - gou_start.y) * t2
    };
    
    const bone: any = {
      id: `gou_segment_${i}`,
      start: p1,
      end: p2,
      length: Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2),
      uAxis: normalize({ x: p2.x - p1.x, y: p2.y - p1.y }),
      vAxis: normalize({ x: -(p2.y - p1.y), y: p2.x - p1.x }),
      children: [],
      bindMatrix: createIdentityMatrix(),
      currentMatrix: createIdentityMatrix()
    };
    
    if (i === 0) {
      // 第一个钩段连接到最后一个竖段
      bone.parent = `shu_segment_${shuSegments - 1}`;
      bones[shuSegments - 1].children.push(bone.id);
    } else {
      bone.parent = `gou_segment_${i - 1}`;
      bones[shuSegments + i - 1].children.push(bone.id);
    }
    
    bones.push(bone);
  }
  
  return bones;
}
