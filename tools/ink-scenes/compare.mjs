// Differential checks against a trusted 6d69191 checkout, including
// complete intermediate surfaces. No camera or geometry quantization.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {transform} from '../../lib/matrix.js'
import {loadMono3D,workBytes} from '../../lib/mono3d.js'

const [path]=process.argv.slice(2)
if(!path)throw Error('node tools/ink-scenes/compare.mjs STOCK_SNAPSHOT')
const [old,next]=await Promise.all([pathToFileURL(resolve(path)+'/'),new URL('../../',import.meta.url)].map(async root=>{
  const kernel=readFileSync(new URL('assets/mono3d.wasm',root))
  const {makeCube}=await import(new URL('examples/cube.js',root))
  const {createOrbit}=await import(new URL('examples/orbit.js',root))
  return {kernel,sha:createHash('sha256').update(kernel).digest('hex'),makeCube,createOrbit}
}))
assert.equal(old.sha,'d6ab6add121d1cb64c7f7fb9ba6f68b0c990182c2d3bf224b53863935303fd17')
const pair=fn=>Promise.all([old,next].map(fn))
const counts={}
function match(k,a,b,i){
  if(!Buffer.from(a).equals(Buffer.from(b)))throw Error(k+' mismatch at frame '+i)
  counts[k]=(counts[k]??0)+1
}

let seed=437
const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)>>>8)/16777216
const scratch=65540
for(const scale of [1,2]){
  const [draw,drawNext]=await pair(v=>v.makeCube(v.kernel,scale))
  for(let i=0;i<420;i++){
    const t=i/40
    const matrix=transform(0,0,0,.27*Math.sin(t),.31*Math.cos(t),.05*Math.cos(t*2))
    const a=draw(t,matrix),b=drawNext(t,matrix)
    match('turn'+scale,a.buffer,b.buffer,i)
  }

  const renderers=await pair(v=>loadMono3D(v.kernel,
    new WebAssembly.Memory({initial:66,maximum:68}),scratch,scratch+workBytes(scale)))
  const matrix=transform(0,0,0),mesh={vertices:4096,indices:8192,count:48,length:48}
  const colors=[0,1,255,254.99998,24.8,-1,256,.99999994,30]
  for(let i=0;i<128;i++){
    const vertices=new Float32Array(mesh.count*4)
    mesh.solid=(i%5)*3
    for(let j=0;j<16;j++){
      const x=j<2?-240:random()*600-300,y=j<2?176:random()*420-210
      const n=j<2?32:random()*200,g=colors[(i+j)%colors.length]
      for(let k=0;k<3;k++){
        // Two coincident triangles at the clipped edge, partial rows,
        // varying depths, flat and interpolated tones, tiny and empty spans.
        const z=j<2?1:j===2&&i%2?-1:.1+random()*4
        const l=j>8?random()*255:g
        vertices.set([(x+(k===1?n:0))*z/256,(y-(k===2?n:0))*z/256,-z,l],(3*j+k)*4)
      }
    }
    const [first,last]=renderers.map(r=>{
      if(i%17===0)r.memory.grow(i===17?1:0)
      const buffer=r.memory.buffer
      new Uint8Array(buffer,scratch).fill(53+i)
      new Uint16Array(buffer,mesh.indices,mesh.length).set(Array.from({length:mesh.length},(_,k)=>k))
      r.begin(scale)
      for(let pass=0;pass<2;pass++){
        new Float32Array(buffer,mesh.vertices,vertices.length).set(vertices)
        r.draw(mesh,matrix,256)
      }
      if(scale===2)r.pixels.fill(37)
      return {lit:r.finish(),buffer}
    })
    assert.equal(first.lit,last.lit)
    match('mesh'+scale,first.buffer,last.buffer,i)
  }
}
const [orbit,replay]=await pair(v=>v.createOrbit(v.kernel))
for(const lean of [true,false])for(let i=0;i<300;i++){
  const t=i/30,yaw=.05*Math.sin(1.4*t)
  assert.equal(orbit.draw(t,lean,yaw),replay.draw(t,lean,yaw))
  match(lean?'lean':'detail',orbit.memory.buffer,replay.memory.buffer,i)
}
console.log(JSON.stringify({original:old.sha,next:next.sha,counts}))
