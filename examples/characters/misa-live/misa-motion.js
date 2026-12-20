import {product,transform} from '../../../lib/matrix.js'
const mul=product,T=transform
// The pivots are in Misa's neutral standing pose. No screen-space joints.
function around(x,y,z,rx,ry,rz){
 return mul(T(x,y,z,rx,ry,rz),T(-x,-y,-z))
}
// The warm-up mesh is in the neutral frame except the expressive face.
// Other clips use the full dynamic rig, with separate transforms per finger.
export const bindGroup=[0,0,2,3,3,3,3,3,3,9,10,10,10,10,10,10,16,17,17,19,25,25,22,25,25,25]
export function exercise(rest,out,index,t,view=null){
 const a=t*2*Math.PI/[3,6,3.6][index],s=Math.sin(a),c=Math.cos(a)
 const shoulder=index===0,twist=index===1,raise=index===2
 const up=raise?.5-.5*c:0
 const base=T(0,.095*up,.026*up)
 const turn=twist?.48*s:0
 const chest=mul(base,around(0,.865,0,.009*s+.026*up,turn,0))
 const neck=mul(chest,around(0,1.36,0,.017*c,-turn*.27,0))
 const assign=(ids,xf)=>{
  if(view){
   const group=bindGroup[ids[0]]
   if(group===25&&ids[0]!==25)return
   const x=mul(view,xf)
   out.set(x,group*12)
   if(group===0)out.set(mul(x,rest[2]),24)
   return
  }
  for(const k of ids){
   const r=mul(xf,rest[k])
   for(let q=0;q<12;q++)out[k*12+q]=r[q]
  }
 }
 assign([0,1,2],neck);assign([17,18],chest)
 assign([25],base)
 for(const sign of [-1,1]){
  const l=sign===1,j=l?16:9
  const swing=shoulder?-.25*s:raise?-.47+.14*up:-.37
  const sweep=shoulder?.115+.083*c:raise?.085:.17
  const arm=mul(chest,mul(T(0,shoulder?.043*(1-c):0,shoulder?.041*s:0),around(sign*.232,1.25,.01,swing,0,sweep*sign)))
  const fore=mul(arm,around(sign*.256,1,0,raise?-.96+.08*up:twist?-1.29:-.05,twist?-sign*.75:0,twist?-sign*.46:0))
  assign([j],arm);assign([j-1,j-2,j-3,j-4,j-5,j-6],fore)
  const foot=l?22:19
  assign([foot+2,foot+1],base)
  assign([foot],around(sign*.14,.026,.223,.4*up,0,0))
 }
 out[312]=.46+.28*Math.sin(t*1.67)
}
