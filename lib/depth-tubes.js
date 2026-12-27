// One capsule per segment, with a dodecagonal section and 30° cap steps.
// Intersecting caps close bends without sorting the path or adding seams
// between separately projected center lines. Width is in eye-space metres.
import {segmentEyePoint} from './lighting-lines.js'

const tubeIdentity=[1,0,0,0, 0,1,0,0, 0,0,1,0]
const tubeNear=Math.fround(.14)
const tubeSides=12,verticesPerTube=6*tubeSides+2
const unitTube=[],tubeFaces=[]
function tubeRing(i,j){return 1+i*tubeSides+j%tubeSides}
unitTube.push([0,0,-1,0])
for(let i=0;i<6;i++){
  const angle=(i<3?i-2:i-3)*Math.PI/6
  for(let j=0;j<tubeSides;j++){
    const t=j*Math.PI/6
    unitTube.push([Math.cos(angle)*Math.cos(t),Math.cos(angle)*Math.sin(t),Math.sin(angle),i<3?0:1])
    const a=tubeRing(i,j),b=tubeRing(i,j+1)
    if(!i)tubeFaces.push(0,b,a)
    if(i===5)tubeFaces.push(a,b,verticesPerTube-1)
    else tubeFaces.push(a,b,b+tubeSides,a,b+tubeSides,a+tubeSides)
  }
}
unitTube.push([0,0,1,1])
// At most two new vertices and two triangles per input triangle after
// clipping against the near plane. Reuse this arena for every segment.
const tubeCapacity=verticesPerTube+2*tubeFaces.length/3
export const tubeBytes=16*tubeCapacity+4*tubeFaces.length

function tubeMatrix(matrix){
  if(matrix?.length!==12||!Array.from(matrix).every(x=>Number.isFinite(x)&&Number.isFinite(Math.fround(x))))
    throw RangeError('tube matrix')
  return Array.from(matrix,Math.fround)
}
function tubePoint(p,m){
  const a=segmentEyePoint(p,m)
  a[2]=-a[2]
  return a
}
function checkTube(width,green,focal){
  if(!Number.isFinite(width)||!(Math.fround(width/2)>0)||!Number.isFinite(Math.fround(width))||
     !Number.isInteger(green)||green<0||green>255||!Number.isFinite(focal)||
     !(Math.fround(focal)>0)||!Number.isFinite(Math.fround(focal)))
    throw RangeError('tube settings')
}

// Queue the original world path in camera space, never its average depth.
// Each path publishes only after validation. No Canvas calls, begin/finish
// or hidden render pass. Resubmit the path for a different camera or pose.
export function createDepthTubes(pass,capacity,lens,vertices){
  if(!Number.isSafeInteger(capacity)||capacity<1||!Number.isSafeInteger(vertices)||vertices<0||vertices%4)
    throw RangeError('tube workspace')
  checkTube(1,1,lens)
  const commands=new Float32Array(capacity*8)
  let count=0
  function path(points,matrix,width,green=225,closed=false){
    const n=points?.length
    if(!Number.isSafeInteger(n)||n<6||n%3)throw RangeError('tube path')
    if(count+n/3-1+(closed?1:0)>capacity)throw RangeError('tube capacity')
    checkTube(width,green,lens)
    const m=tubeMatrix(matrix)
    const point=i=>tubePoint([points[i],points[i+1],points[i+2]],m)
    let a=point(0),next=count
    for(let i=3;i<n+(closed?3:0);i+=3){
      const b=point(i%n),at=next++*8
      commands.set(a,at)
      commands.set(b,at+3)
      commands[at+6]=width
      commands[at+7]=green
      a=b
    }
    count=next
  }
  function draw(){
    for(let i=0;i<count;i++){
      const at=i*8
      pass.tube({vertices,from:commands.subarray(at,at+3),to:commands.subarray(at+3,at+6),
        width:commands[at+6],green:commands[at+7]},tubeIdentity,lens)
    }
    return count
  }
  return {begin(){count=0},path,draw,bytes:commands.byteLength}
}

export function drawDepthTube(renderer,{vertices,from,to,width,green=225},matrix,focal){
  const {scale}=renderer
  if(scale!==1&&scale!==2)throw Error('begin before drawDepthTube')
  const buffer=renderer.storage(scale)
  if(!renderer.meshSpan(vertices,vertices+tubeBytes,4))throw RangeError('tube storage')
  checkTube(width,green,focal)
  const m=tubeMatrix(matrix),a=tubePoint(from,m),b=tubePoint(to,m)
  const r=Math.fround(width)/2
  if(Math.min(a[2],b[2])-r>-tubeNear)return false
  const distance=Math.max(tubeNear,-Math.max(a[2],b[2])-r)
  const bound=Math.max(...a.map(Math.abs),...b.map(Math.abs))+r
  if(!Number.isFinite(Math.fround(focal*scale))||!Number.isFinite(Math.fround(bound))||
     !((Math.max(Math.abs(a[0]),Math.abs(a[1]),Math.abs(b[0]),Math.abs(b[1]))+r)*focal*scale/distance<2**30))
    throw RangeError('tube projection')

  // Orthonormal frame perpendicular to the segment. A zero length link
  // reduces to the two hemispheres of a single ball.
  let x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2]
  const span=Math.hypot(x,y,z)
  if(span){x/=span;y/=span;z/=span}
  else z=1
  const d=Math.hypot(x,y),u=d?-y/d:1,v=d?x/d:0
  const verts=new Float32Array(buffer,vertices,tubeCapacity*4)
  const indices=vertices+verts.byteLength,faces=new Uint16Array(buffer,indices,tubeFaces.length*2)
  let clipped=false,count=0,length=0
  for(const [p,q,t,end] of unitTube){
    const k=4*count++,o=end?b:a
    verts[k]=o[0]+r*(p*u-q*z*v+t*x)
    verts[k+1]=o[1]+r*(p*v+q*z*u+t*y)
    verts[k+2]=o[2]+r*(q*d+t*z)
    verts[k+3]=green
    if(verts[k+2]>-tubeNear)clipped=true
  }

  if(!clipped){
    faces.set(tubeFaces)
    length=tubeFaces.length
  }else{
    // Stock draw drops a triangle if *any* vertex is too close. Clip
    // crossing triangles first. Always interpolate outside -> inside so
    // both triangles sharing an edge get the very same float values.
    function cut(outside,inside){
      const i=outside*4,j=inside*4,k=count*4
      const t=(-tubeNear-verts[i+2])/(verts[j+2]-verts[i+2])
      verts[k]=verts[i]+t*(verts[j]-verts[i])
      verts[k+1]=verts[i+1]+t*(verts[j+1]-verts[i+1])
      verts[k+2]=-tubeNear
      verts[k+3]=green
      return count++
    }
    const poly=[]
    for(let i=0;i<tubeFaces.length;i+=3){
      poly.length=0
      let prev=tubeFaces[i+2],before=verts[4*prev+2]<=-tubeNear
      for(let j=0;j<3;j++){
        const next=tubeFaces[i+j],inside=verts[4*next+2]<=-tubeNear
        if(inside!==before)poly.push(inside?cut(prev,next):cut(next,prev))
        if(inside)poly.push(next)
        prev=next;before=inside
      }
      for(let j=2;j<poly.length;j++){
        faces[length++]=poly[0]
        faces[length++]=poly[j-1]
        faces[length++]=poly[j]
      }
    }
  }
  if(!length)return false
  renderer.draw({vertices,count,indices,length},tubeIdentity,focal)
  return true
}
