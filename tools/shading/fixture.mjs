import {readFileSync} from 'node:fs'
import {loadMono3D,workBytes} from '../../lib/mono3d.js'
import {transform} from '../../lib/matrix.js'

export const kernel=readFileSync(new URL('../../assets/mono3d.wasm',import.meta.url))
export const identity=transform()

export function fixture(){
  const memory=new WebAssembly.Memory({initial:70,maximum:71}),scratch=65536
  return loadMono3D(kernel,memory,scratch,scratch+workBytes(2))
}

// A fronto-parallel rectangle, specified at output pixel boundaries.
export function rect(r,x,y,w,h,d,g){
  const mesh={vertices:4096,count:4,indices:8192,length:6}
  const point=(x,y)=>[(x-240)*d/256,(176-y)*d/256,-d,g]
  const v=new Float32Array(r.memory.buffer,mesh.vertices,16)
  v.set([...point(x,y),...point(x+w,y),...point(x+w,y+h),...point(x,y+h)])
  new Uint16Array(r.memory.buffer,mesh.indices,6).set([0,1,2,0,2,3])
  r.draw(mesh,identity,256)
}

export function samples(r,scale=r.scale){
  const n=480*352*scale*scale,b=r.memory.buffer
  const green=scale===2?new Uint8Array(b,r.scratch+n*4,n):new Uint8Array(n)
  if(scale===1)for(let i=0;i<n;i++)green[i]=r.pixels[i*4+1]
  return {depth:new Float32Array(b,r.scratch,n),green}
}
