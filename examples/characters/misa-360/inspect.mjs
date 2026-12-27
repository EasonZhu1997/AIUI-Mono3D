import {readFileSync} from 'node:fs'
import {Misa360,motions360} from './misa.js'
import {groups,idx,vertices} from './model.mjs'
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'

// Closed solids may have material seams or rigid overlaps. Test positions, not split normals.
// Surface details (lettering and expressions) are deliberately not solids.
export function topology(){
  const relief=new Set(['smile','brow','eye','badge','goatee','nose'])
  const edges=new Map(),solids=new Set()
  const key=(g,k)=>g.bone+':'+g.name+':'+g.points[k].slice(0,3).join(',')
  for(const g of groups){
    const I=g.indices
    for(let k=0;k<I.length;k+=3){
      const [a,b,c]=I.slice(k,k+3).map(j=>g.points[j])
      const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2],u=c[0]-a[0],v=c[1]-a[1],w=c[2]-a[2]
      assert(Math.hypot(dy*w-dz*v,dz*u-dx*w,dx*v-dy*u)>1e-10,'Degenerate '+g.name)
      if(relief.has(g.name))continue
      solids.add(g.name)
      for(let q=0;q<3;q++){
        const A=key(g,I[k+q]),B=key(g,I[k+(q+1)%3])
        const pair=A<B?A+' '+B:B+' '+A
        const n=edges.get(pair)||[0,0];n[0]++;n[1]+=A<B?1:-1;edges.set(pair,n)
      }
    }
  }
  for(const [k,[n,sign]] of edges)assert(n===2&&sign===0,'Unpaired edge '+k)
  return {triangles:idx.length/3,vertices:vertices.length,joints:new Set(vertices.map(v=>v.bone)).size,
    solidParts:[...solids],edgePairs:edges.size}
}
const probes=[[18,2],[25,18],[9,16],[21,24],[18,9],[18,16],[9,8],[8,7],[16,15],[15,14],[21,20],[20,19],[24,23],[23,22]]
export function inspect(full=false,wasm=readFileSync(new URL('./misa360.wasm',import.meta.url))){
  const w=new WebAssembly.Instance(new WebAssembly.Module(wasm),{}).exports
  const W=480,H=352,actor=new Misa360(w,W,H)
  const angles=Array.from({length:8},(_,i)=>[45*i,0])
  angles.push([0,90],[0,-90],[30,35],[210,-35])
  if(full)angles.push([30,-35],[210,35],[120,-50],[300,50])
  const xy=new Float64Array(27*2)
  let frames=0,clipped=0,gaps=0,first=null
  for(const [h,v] of angles)for(let id=0;id<motions360.length;id++){
    for(let j=0;j<(id===7?300:150);j+=full?1:30){
      const pixels=actor.frame(id,j/60,h*Math.PI/180,v*Math.PI/180)
      const sample=new Float32Array(w.memory.buffer,4096,26*12)
      for(let q=0;q<26;q++){
        const scale=(H/2.55)*5.6/(5.6-sample[q*12+11])
        xy[2*q]=W*.5+sample[q*12+3]*scale
        xy[2*q+1]=H*.5-sample[q*12+7]*scale
      }
      const visible=(x,y)=>pixels[(y*W+x)*4+3]===255
      let cut=false
      for(let x=0;x<W&&!cut;x++)cut=visible(x,0)||visible(x,H-1)
      for(let y=0;y<H&&!cut;y++)cut=visible(0,y)||visible(W-1,y)
      if(cut){clipped++;first??={id,j,h,v,issue:'edge'}}
      for(const [a,b] of probes){
        const x=xy[a*2],y=xy[a*2+1],dx=xy[b*2]-x,dy=xy[b*2+1]-y
        const count=Math.max(1,Math.ceil(Math.hypot(dx,dy)))
        let missing=0
        for(let i=0;i<=count;i++){
          const X=Math.round(x+dx*i/count),Y=Math.round(y+dy*i/count)
          if(visible(X,Y)||visible(X+1,Y)||visible(X-1,Y)||visible(X,Y+1)||visible(X,Y-1))missing=0
          else if(++missing>=2){
            gaps++
            first??={id,j,h,v,issue:'gap',a,b,X,Y}
            break
          }
        }
      }
      frames++
    }
  }
  return {frames,views:angles.length,clips:motions360.length,clipped,gaps,first}
}
// Early Node 22 resolves the module URL but may keep a symlink in argv.
const entryURL=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(import.meta.main??(entryURL&&(entryURL===import.meta.url||import.meta.resolve(entryURL)===import.meta.url))){
  console.log(topology())
  const state=inspect(true)
  console.log(state)
  if(state.gaps||state.clipped)process.exitCode=1
}
