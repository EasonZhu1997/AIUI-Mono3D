// Offline world-space two-bone IK. Compact indices follow misa-360/glb.mjs.
// Carry the hand's children rigidly with the forearm, including both thumbs.
import {misaSlots} from '../../lib/character.js'
import {product,transform} from '../../lib/matrix.js'
import {blendRigidPose} from '../../lib/rigid-blend.js'
import {markClip} from './markers.js'

const chains={
  'arm.R':[9,8,7,3,4,5,6,17], 'arm.L':[16,15,14,10,11,12,13,26],
  'leg.R':[21,20,19], 'leg.L':[24,23,22]
}
const sub=(u,v)=>u.map((x,i)=>x-v[i])
const add=(u,v,k=1)=>u.map((x,i)=>x+k*v[i])
const dot=(u,v)=>u[0]*v[0]+u[1]*v[1]+u[2]*v[2]
const cross=([a,b,c],[x,y,z])=>[b*z-c*y,c*x-a*z,a*y-b*x]
const length=u=>Math.hypot(...u)
function unit(v){
  const n=length(v)
  if(n>1e-7)return v.map(x=>x/n)
}
function perpendicular(axis,...hints){
  for(const v of hints){
    if(!v)continue
    const side=unit(add(v,axis,-dot(axis,v)))
    if(side)return side
  }
  return unit(cross(axis,Math.abs(axis[0])<.8?[1,0,0]:[0,1,0]))
}

// Shortest swing preserves the source twist. At an exact reversal use the
// hinge normal as the half-turn axis instead of normalizing a zero vector.
function swing(from,to,normal){
  const a=unit(from),b=unit(to),crossed=cross(a,b)
  const c=Math.max(-1,Math.min(1,dot(a,b))),s=length(crossed),k=1-c
  const [x,y,z]=unit(crossed)??perpendicular(a,normal)
  return [c+x*x*k,x*y*k-z*s,x*z*k+y*s,0,
          y*x*k+z*s,c+y*y*k,y*z*k-x*s,0,
          z*x*k-y*s,z*y*k+x*s,c+z*z*k,0]
}

function solve(pose,{chain,target,pole,weight=1},previous){
  if(typeof chain!=='string'||!Object.hasOwn(chains,chain)||!Number.isFinite(weight)||weight<0||weight>1)
    throw RangeError('Invalid chain or weight')
  if(weight===0)return
  for(const v of pole===undefined?[target]:[target,pole])
    if(v?.length!==3||!Array.from(v).every(x=>Number.isFinite(x)&&Number.isFinite(Math.fround(x))))
      throw RangeError('Invalid target or pole')
  const joints=chains[chain].map(i=>misaSlots[i]*12)
  const [a,b,c]=joints.slice(0,3).map(i=>[pose[i+3],pose[i+7],pose[i+11]])
  const upper=sub(b,a),lower=sub(c,b),u=length(upper),v=length(lower)
  if(!unit(upper)||!unit(lower))throw RangeError('Zero-length bone')
  const delta=sub(add(c,sub(target,c),weight),a)
  const axis=unit(delta)??unit(sub(c,a))??perpendicular(unit(upper))
  const d=Math.min(u+v,Math.max(Math.abs(u-v),length(delta)))
  const along=d===0?0:Math.max(-u,Math.min(u,(d*d+(u-v)*(u+v))/(2*d)))
  const height=Math.sqrt(Math.max(0,(u-along)*(u+along)))
  // A pole crossing the reach axis changes the sign of its projection.
  // Follow the continuous side of the plane through the singularity.
  const hint=pole?sub(add(b,sub(pole,b),weight),a):upper
  let bend=perpendicular(axis,hint,previous,upper)
  if(previous&&dot(bend,previous)<0)bend=bend.map(x=>-x)
  const elbow=add(add(a,axis,along),bend,height),end=add(a,axis,d)
  const normal=cross(bend,axis)
  const first=swing(upper,sub(elbow,a),normal),second=swing(lower,sub(end,elbow),normal)
  for(const [j,i] of joints.entries()){
    const m=pose.subarray(i,i+12)
    blendRigidPose(m,m,.5) // validate the source basis, excluding unbound slots
    const pivot=j?b:a,dest=j?elbow:a
    for(let k=0;k<3;k++)m[3+4*k]-=pivot[k]
    const moved=product(j?second:first,m)
    for(let k=0;k<3;k++)moved[3+4*k]+=dest[k]
    m.set(moved)
  }
  return bend
}

function worldPose(raw){
  if(![324,336].includes(raw?.length)||!Array.from(raw).every(Number.isFinite))
    throw RangeError('Invalid source pose')
  if(raw.length===336)return Float64Array.from(raw)
  const pose=new Float64Array(336)
  pose.set(transform(),17*12)
  for(const [j,slot] of misaSlots.entries())pose.set(raw.slice(j*12,j*12+12),slot*12)
  return pose
}

// Shape accepted directly by tools/character.mjs packMotions. No solver,
// target, extra slot or callback is needed when reading the packed asset.
export function bakeMotion({id,count,fps,poseKey,constraints=()=>[],events}){
  const markers=markClip({count,fps},events)
  if(typeof id!=='string'||!id.trim()||typeof poseKey!=='function'||typeof constraints!=='function')
    throw TypeError('Invalid motion')
  const bytes=Buffer.alloc(count*1344)
  let previous=new Map()
  for(let row=0;row<count;row++){
    const ms=row*1000/fps,pose=worldPose(poseKey(row,ms))
    const next=new Map()
    for(const rule of constraints(row,ms)){
      if(next.has(rule.chain))throw RangeError('Duplicate chain')
      next.set(rule.chain,solve(pose,rule,previous.get(rule.chain)))
    }
    previous=next
    for(let i=0;i<336;i++){
      if(!Number.isFinite(Math.fround(pose[i])))throw RangeError('Pose exceeds float32')
      bytes.writeFloatLE(pose[i],row*1344+i*4)
    }
  }
  return {id,fps,bytes,markers}
}
