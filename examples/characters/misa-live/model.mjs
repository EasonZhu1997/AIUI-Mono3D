import fs from 'node:fs'
import {MeshoptSimplifier as opt} from 'meshoptimizer'
import {exercise,bindGroup} from './misa-motion.js'
await opt.ready
const packed=fs.readFileSync('../misa-4062/poses.bin')
const vf=new Float32Array(packed.buffer,packed.byteOffset,3551*7)
const fx=new Uint16Array(packed.buffer,packed.byteOffset+3551*28,4062*3)
const vectors=Array.from({length:3551},(_,i)=>({p:[...vf.slice(i*7,i*7+3)],n:[...vf.slice(i*7+3,i*7+6)],bone:packed.readUInt16LE(i*28+24),tone:packed.readUInt16LE(i*28+26)}))
const keys=3551*28+4062*6
function sample(id){
 return Array.from({length:26},(_,i)=>Array.from({length:12},(_,k)=>packed.readInt16LE(keys+id*628+i*24+2*k)/(k%4===3?10000:30000)))
}
const rest=sample(0)
const all=[]
for(let act=0;act<3;act++)for(let t=0;t<6;t+=.05){
 const m=new Float32Array(313);exercise(rest,m,act,t)
 all.push(rest.map((_,i)=>m.subarray(12*i,12*i+12)))
}
const warm=all.length
for(let i=750;i<1050;i++)all.push(sample(i))
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
const sub=(a,b)=>a.map((q,i)=>q-b[i])
const eyes=rest.map((_,id)=>all.map((pose,j)=>{
 const a=pose[id],dx=-a[3],dy=(j<warm?1.15:1.33)-a[7],dz=(j<warm?5.3:4.67)-a[11]
 return [0,1,2].map(i=>dx*a[i]+dy*a[i+4]+dz*a[i+8])
}))
const groups=new Map()
for(let i=0;i<fx.length;i+=3){
 const a=vectors[fx[i]],k=a.bone
 if(!groups.has(k))groups.set(k,[])
 groups.get(k).push(fx[i],fx[i+1],fx[i+2])
}
// Benchmark variants share the original 26-joint animation stream.
// Only the warm-up variants can fuse joints and add the support rail.
export const poses=packed.subarray(keys+750*628,keys+1050*628)
export function model({simplify=true,warmup=true}={}){
 const points=Float32Array.from(vectors.flatMap(v=>v.p))
 const attr=Float32Array.from(vectors.flatMap(v=>[...v.n,v.tone/100]))
 const verts=[],indices=[],map=new Map()
 const add=i=>{
  if(!map.has(i)){map.set(i,verts.length);verts.push(vectors[i])}
  return map.get(i)
 }
 for(const [id,idx] of groups){
  let ix=Uint32Array.from(idx)
  if(simplify){
   const weld=new Map()
   ix=ix.map(i=>{
    const v=vectors[i],key=v.p.map(q=>Math.round(q*10000)).join(',')+'~'+v.tone
    if(!weld.has(key))weld.set(key,i)
    return weld.get(key)
   })
   const hand=(id>=3&&id<=7)||(id>=10&&id<=14)
   const part=id<=2 ? .56 : id===18 ? .49 : hand ? .47 : .31
   const target=Math.max(3,Math.floor(ix.length/3*part)*3)
   ;[ix]=opt.simplifyWithAttributes(ix,points,3,attr,4,[.025,.025,.025,.22],null,target,.17,['Sparse','Prune'])
  }
  for(let k=0;k<ix.length;k+=3){
   const a=vectors[ix[k]],b=vectors[ix[k+1]],c=vectors[ix[k+2]]
   const n=cross(sub(b.p,a.p),sub(c.p,a.p))
   if(simplify&&id>2&&!eyes[id].some(eye=>dot(sub(eye,a.p),n)>-Math.hypot(...n)*.13))continue
   indices.push(add(ix[k]),add(ix[k+1]),add(ix[k+2]))
  }
 }
 if(warmup){
  for(let i=0;i<verts.length;i++){
   const v=verts[i],a=rest[v.bone]
   if(v.bone===2)continue
   const xf=(p,w)=>[0,4,8].map(k=>a[k]*p[0]+a[k+1]*p[1]+a[k+2]*p[2]+w*a[k+3])
   verts[i]={...v,bone:bindGroup[v.bone],p:xf(v.p,1),n:xf(v.n,0)}
  }
  function cylinder(start,end,r,horizontal){
   const k=verts.length
   for(const p of [start,end])for(let i=0;i<8;i++){
     const a=i*Math.PI/4
     const n=horizontal?[0,Math.cos(a),Math.sin(a)]:[Math.sin(a),0,Math.cos(a)]
     verts.push({p:p.map((q,d)=>q+n[d]*r),n,bone:26,tone:horizontal?116:87})
   }
   for(let i=0;i<8;i++){
     const a=k+i,b=k+(i+1)%8
     indices.push(a,b,a+8,b,b+8,a+8)
   }
  }
  cylinder([-.5,.995,.397],[.5,.995,.397],.026,true)
  for(const x of [-.455,.455])cylinder([x,0,.397],[x,.99,.397],.018,false)
 }
 const n=verts.length,m=indices.length/3
 const zeroAt=(16+n*28+m*6+3)&~3
 const buffer=Buffer.alloc(zeroAt+26*48)
 buffer.writeUInt32LE(n);buffer.writeUInt32LE(m,4)
 buffer.writeUInt32LE(16+n*28,8);buffer.writeUInt32LE(zeroAt,12)
 verts.forEach(({p,n,bone,tone},i)=>{
  const j=16+i*28
  ;[...p,...n].forEach((q,k)=>buffer.writeFloatLE(q,j+4*k))
  buffer.writeUInt16LE(bone,j+24);buffer.writeUInt16LE(tone,j+26)
 })
 indices.forEach((q,i)=>buffer.writeUInt16LE(q,16+n*28+2*i))
 rest.flat().forEach((q,i)=>buffer.writeFloatLE(q,zeroAt+4*i))
 return buffer
}
