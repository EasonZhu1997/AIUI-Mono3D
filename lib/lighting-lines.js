// One butt-ended camera-facing ribbon in eye-space metres. The caller
// lends a disposable, 4-byte aligned region (it can be reused per segment).
// Both triangles go through the *same* raster/depth test as the scene.
export const segmentBytes=4*16+6*2
const eyeMatrix=[1,0,0,0, 0,1,0,0, 0,0,1,0]
const fp=Math.fround,near=fp(.14)
const float=x=>Number.isFinite(x)&&Number.isFinite(fp(x))

export function segmentEyePoint(point,m){
  if(point?.length!==3||!Array.from(point).every(float))throw RangeError('segment endpoint')
  const [x,y,z]=Array.from(point,fp)
  // Same f32 evaluation order as project() in moon/scene.mbt.
  function row(i){
    return fp(fp(fp(fp(m[i]*x)+fp(m[i+1]*y))+fp(m[i+2]*z))+m[i+3])
  }
  const p=[row(0),row(4),-row(8)]
  if(!p.every(float))throw RangeError('segment transform')
  return p
}

function clipNear(a,b){
  if(a[2]>=near)return a
  const t=(near-a[2])/(b[2]-a[2])
  return [fp(a[0]+t*(b[0]-a[0])),fp(a[1]+t*(b[1]-a[1])),near]
}

export function drawDepthSegment(renderer,{vertices,from,to,width,green=225},matrix,focal){
  const {scale}=renderer
  if(scale!==1&&scale!==2)throw Error('begin before drawDepthSegment')
  const buffer=renderer.storage(scale)
  if(!renderer.meshSpan(vertices,vertices+segmentBytes,4)||matrix?.length!==12||
     !Array.from(matrix).every(float)||!float(focal)||!(fp(focal)>0)||!float(focal*scale)||
     !float(width)||!(fp(width/2)>0)||!Number.isInteger(green)||green<0||green>255)
    throw RangeError('segment settings')
  const m=Array.from(matrix,fp)
  let a=segmentEyePoint(from,m),b=segmentEyePoint(to,m)
  if(a[2]<near&&b[2]<near)return false
  a=clipNear(a,b)
  b=clipNear(b,a)
  const dx=b[0]*a[2]-a[0]*b[2],dy=b[1]*a[2]-a[1]*b[2]
  const length=Math.hypot(dx,dy),r=width/2
  if(!length){ // End-on. Show the square end at the nearer point.
    const p=a[2]<=b[2]?a:b
    a=[p[0]-r,p[1],p[2]]
    b=[p[0]+r,p[1],p[2]]
  }
  const u=length?-dy/length*r:0,v=length?dx/length*r:r
  // The kernel clips to the viewport. Reject unsafe signed pixel bounds
  // before altering the borrowed region or calling i32.trunc_f32_s.
  for(const [x,y,d] of [a,b]){
    const size=fp(fp(focal*scale)*fp(1/d))
    if(!((Math.max(Math.abs(x),Math.abs(y))+r)*size<2**30)||
       !float(Math.abs(x)+Math.abs(u))||!float(Math.abs(y)+Math.abs(v)))
      throw RangeError('segment projection')
  }
  const indices=vertices+64
  new Float32Array(buffer,vertices,16).set([
    a[0]+u,a[1]+v,-a[2],green, a[0]-u,a[1]-v,-a[2],green,
    b[0]-u,b[1]-v,-b[2],green, b[0]+u,b[1]+v,-b[2],green])
  new Uint16Array(buffer,indices,6).set([0,1,2,0,2,3])
  renderer.draw({vertices,count:4,indices,length:6},eyeMatrix,focal)
  return true
}
