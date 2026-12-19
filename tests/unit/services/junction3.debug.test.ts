import { describe, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { PenComponent } from '@/core/script/PenComponent'
import { unionOp } from '@/core/script/FPUtils/PenComponentOps'

function runPart(scriptPath: string, params: Record<string, number>) {
  const src = readFileSync(scriptPath, 'utf8')
  let captured: any = null
  const glyph: any = { getParam: (n:string)=>params[n], addComponent: (c:any)=>{ captured = c } }
  new Function('glyph','constants','FP', src + '\n')(glyph, {}, { PenComponent })
  return captured as PenComponent
}
function offsetPen(pen: PenComponent, ox: number, oy: number) {
  const p = new PenComponent(); p.setData(pen.getData())
  for (const pt of p.points) { pt.x += ox; pt.y += oy }
  p.isClosed = true
  return p
}
const lerp=(a:any,b:any,t:number)=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t})
const sub=(a:any,b:any)=>({x:a.x-b.x,y:a.y-b.y})
const norm=(v:any)=>{const l=Math.hypot(v.x,v.y)||1;return{x:v.x/l,y:v.y/l}}
function sampleToPolyline(points:any[]){const out:any[]=[];for(let i=0;i+3<points.length;i+=3){const p0=points[i],p1=points[i+1],p2=points[i+2],p3=points[i+3];for(let j=0;j<=4;j++){const t=j/4;const a=lerp(p0,p1,t),bb=lerp(p1,p2,t),cc=lerp(p2,p3,t);const ab=lerp(a,bb,t),bc=lerp(bb,cc,t);out.push(lerp(ab,bc,t))}}return out}

describe('junction3', () => {
  it('三部件并集拐角角度', () => {
    const circle = runPart('public/templates/parts/圆形部件.js', { '半径':100,'起点位置':109,'终点位置':331,'凹曲度':-0.38,'弧曲度':0 })
    const body = runPart('public/templates/parts/横运笔部件.js', { '水平延伸':400,'竖直延伸':0,'上凹曲度':-0.28,'上弧曲度':-0.31,'下凹曲度':-0.26,'下弧曲度':0,'平缓过渡':0.24,'字重':100 })
    const end = runPart('public/templates/parts/收笔方形部件.js', { '边长':92,'上倾斜度':-16,'下倾斜度':9,'上角X位移':42,'上角Y位移':0,'下角X位移':0,'下角Y位移':0,'上-弯曲度':-0.28,'右-弯曲度':0.22,'下-弯曲度':-0.25 })
    const c = offsetPen(circle, -186, -32)
    const b = offsetPen(body, 0, 0)
    const e = offsetPen(end, 190, 0)
    let m:any = unionOp(c, b)
    m = unionOp(m, e)
    const pts = sampleToPolyline(m.points)
    const first=pts[0],last=pts[pts.length-1]
    if (Math.hypot(first.x-last.x,first.y-last.y)<1e-6) pts.pop()
    console.log('并集顶点数:', pts.length)
    // 收笔方形在 x≈644-736，找 x>600 的拐角
    for (let i=0;i<pts.length;i++){
      const prev=pts[(i-1+pts.length)%pts.length],cur=pts[i],next=pts[(i+1)%pts.length]
      const din=norm(sub(prev,cur)),dout=norm(sub(next,cur))
      const cosA=din.x*dout.x+din.y*dout.y
      const turn=Math.acos(Math.max(-1,Math.min(1,-cosA)))*180/Math.PI
      if (cur.x>600 && turn>3) console.log(`  拐角@(${cur.x.toFixed(0)},${cur.y.toFixed(0)}) 转角=${turn.toFixed(1)}°`)
    }
    // 也打印 x 500-700 的 90 度附近拐角（body 右端）
    for (let i=0;i<pts.length;i++){
      const prev=pts[(i-1+pts.length)%pts.length],cur=pts[i],next=pts[(i+1)%pts.length]
      const din=norm(sub(prev,cur)),dout=norm(sub(next,cur))
      const cosA=din.x*dout.x+din.y*dout.y
      const turn=Math.acos(Math.max(-1,Math.min(1,-cosA)))*180/Math.PI
      if (cur.x>500 && cur.x<760 && turn>8) console.log(`  [>8°]@(${cur.x.toFixed(0)},${cur.y.toFixed(0)}) 转角=${turn.toFixed(1)}°`)
    }
  })
})
