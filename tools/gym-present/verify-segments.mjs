// Optional build check. Uses only the existing local Live compiler and public Gym.
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync as read,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createClippedPacker,digest} from '../character.mjs'
import {loadCharacter} from '../../lib/character.js'
import {SceneCamera} from '../../lib/camera.js'
import {cameraMatrix} from '../../lib/orientation.js'
import {gymAssets} from '../../examples/characters/misa-gym/source.mjs'
import {gymProject} from '../../examples/characters/misa-gym/generate.mjs'
import {createGym} from '../../examples/characters/misa-gym/gym.js'
import {studioLines} from '../../examples/characters/misa-gym/studio.js'

const stock=gymAssets()
const pack=await createClippedPacker()
assert.throws(()=>gymAssets(undefined,2,pack),RangeError)
const dir=mkdtempSync(join(tmpdir(),'gym-segments-'))
let files,meta
try{
  const out=join(dir,'export')
  gymProject(out,'zh',undefined,pack)
  const ink=read(join(out,'pages/index/index.ink'),'utf8')
  meta=JSON.parse(ink.match(/^const catalog=(.*)$/m)[1])
  files=Object.fromEntries(Object.keys(meta.files).map(id=>[id,read(join(out,'assets',id+'.wasm'))]))
}finally{rmSync(dir,{recursive:true,force:true})}
assert.deepEqual(gymAssets().meta,stock.meta)
assert.deepEqual(meta.tracks,stock.meta.tracks)
for(const id of ['motion','taichi'])assert(files[id].equals(stock.files[id]))

const plane=480*352*4,room=studioLines()
const motion=new WebAssembly.Instance(new WebAssembly.Module(stock.files.motion)).exports.memory.buffer
const row=i=>new Float32Array(motion,i*1344,336)
const identity=[1,0,0,0,0,1,0,0,0,0,1,0]
const views=[[0,0,0,0],[0,.005,-.01,.001],[45,.12,0,0],[120,.04,-.11,0],[-32,-.07,.16,.03],
  [0,.05,.28,0],[0,0,.707,0],[180,0,0,0],[359.9999,-1e-7,1e-7,-1e-7],[0,0,0,.57]]
let checks=0
for(const [i,desc] of meta.cast.entries()){
  const {id}=desc,bytes=files[id],orig=stock.meta.cast[i]
  assert.equal(digest(bytes),meta.files[id].sha256)
  assert.equal(desc.meshSha256,orig.meshSha256)
  assert(!bytes.equals(stock.files[id]))
  // A valid module can itself be a nonzero-offset view.
  const wrapped=Buffer.concat([Buffer.of(0),bytes,Buffer.of(0)])
  const a=await loadCharacter(orig,stock.files[id])
  const b=await loadCharacter(desc,wrapped.subarray(1,-1))
  let guards=[]
  function check(pose,scene=room,matrix=identity,yaw=0,rope=-1){
    const args=[pose,{matrix,yaw},{scene,rope}]
    const x=a.frame(...args),y=b.frame(...args)
    assert.equal(y.buffer.byteLength,25*65536)
    assert.equal(y.byteOffset,960000)
    for(const g of guards)assert(g.every(x=>x===165),'write beyond frame plane')
    if(!guards.length)guards=[280000-16,280000+plane,960000-16,960000+plane]
      .map(offset=>new Uint8Array(y.buffer,offset,16).fill(165))
    for(const [offset,len] of [[5400,48],[6000,1344],[153600,desc.vertices*16],[269336,scene.byteLength],
                                [280000,plane],[960000,plane]])
      assert(Buffer.from(x.buffer,offset,len).equals(Buffer.from(y.buffer,offset,len)),id+' region '+offset)
    checks++
    return y
  }
  for(const [k,[angle,x,y,z]] of views.entries()){
    const q=[x,y,z,Math.sqrt(1-x*x-y*y-z*z)]
    check(row(222+k),room,cameraMatrix([0,0,0,1],q),angle,k*2*Math.PI/30)
    if(id==='boxing')check(row(k*7),room,cameraMatrix([0,0,0,1],q),angle)
  }
  if(id==='boxing'){
    assert.equal(desc.faces,1152)
    await assert.rejects(loadCharacter(desc,bytes.subarray(1)),/mismatch/)
    await assert.rejects(loadCharacter({...desc,scale:2},bytes),/ABI/)
    await assert.rejects(loadCharacter({...desc,meshBytes:desc.meshBytes+1},bytes),/table/)
    for(const args of [[],[row(0),{}],[row(0),{matrix:identity,yaw:0},{scene:new Float32Array(6)}],
                       [row(0),{matrix:identity,yaw:0},{scene:new Float32Array(381*7)}]])
      assert.throws(()=>b.frame(...args),RangeError)
    // Collapse the mesh to isolate line pixel coverage and first-wins ties.
    const blank=new Float32Array(336),scene=new Float32Array()
    assert(!check(blank,scene).some(Boolean))
    const point=(x,y,d=5.6)=>[(x-240)*d/638.4,1.06+(173-y)*d/638.4,5.6-d]
    function line(p,q,green=91,matrix=identity){
      return check(blank,new Float32Array([...p,...q,green]),matrix)
    }
    const mid=point(240,173)
    for(const d of [-1,.1499,.1501,4.0499,4.0501]){
      const p=point(205,92,d)
      assert.equal(line(p,mid).some(Boolean),d>.15)
      assert.equal(line(mid,p).some(Boolean),d>.15)
      assert.equal(line(p,point(255,191,d)).some(Boolean),d>=4.05)
    }
    assert(!line(mid,mid).some(Boolean))
    // The unsampled endpoint crosses both upper edges, but i=15 is in bounds.
    line(point(464,336),point(479.875,351.875))
    line(point(479.875,351.875),point(464,336))
    for(const x of [-4097,-1.5001,-1.5,-1.4999,-.5,.5,15,16,17,479.4999,479.5,479.5001,4097]){
      for(const p of [point(x,100.5),point(122.5,x)]){
        line(p,mid);line(mid,p)
      }
    }
    for(const scale of [1/4096,64,1e37]){
      const m=identity.slice()
      m[0]=m[5]=scale
      line([-1,0,0],[2,1,0],123,m)
    }
    const edge=point(-90,173),end=point(299,173)
    for(const [first,second] of [[133,97],[97,133]]){
      const pixels=check(blank,new Float32Array([...edge,...end,first,...edge,...end,second]))
      assert.equal(pixels[4*(173*480+25)+1],first)
    }
    const batch=new Float32Array(380*7)
    for(let k=0;k<380;k++)batch.set([...edge,...point(470,k),70+k%64],k*7)
    check(blank,batch)
  }
  a.dispose();b.dispose()
}
// Reach both sports and change outfits through the real application API.
async function play({files,meta}){
  const tasks=new Map(),frames=[],rows=[]
  let now=0,id=0,submits=0
  const host={now:()=>now,setTimeout(fn,ms){tasks.set(++id,{fn,at:now+ms});return id},
    clearTimeout:key=>tasks.delete(key)}
  function tick(){
    const [key,job]=[...tasks].sort((a,b)=>a[1].at-b[1].at)[0]
    tasks.delete(key);now=job.at;job.fn()
  }
  const ctx={createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
    putImageData:({data})=>frames.push(digest(data)),flush:()=>{submits++}}
  const camera=new SceneCamera({simulation:true,clock:()=>now,sensor:()=>assert.fail('unexpected sensor')})
  const g=createGym(ctx,{host,meta,camera,read:async key=>files[key],
    onSubmit:f=>rows.push([now,f.clip.sport,f.row,f.phase,!!f.from])})
  await g.select(1,2)
  assert(await g.show());tick()
  assert(await g.select(3,2))
  g.view('simulate')
  for(const [angle,x,y,z] of views.slice(0,6)){
    g.rotate(angle);g.simulate([x,y,z,Math.sqrt(1-x*x-y*y-z*z)]);tick()
  }
  g.pause(true);g.pause(false);tick()
  await g.pressure?.()
  assert(await g.select(3,0));tick()
  assert(await g.select(3,2));tick()
  assert(rows.some(r=>r[1]===3&&r[4]))
  await g.hide();await g.dispose()
  assert.equal(tasks.size,0);assert.equal(submits,rows.length);assert.equal(submits,frames.length)
  return {rows,frames}
}
const result=await play({files,meta})
assert.deepEqual(result,await play(stock))
console.log(checks,'full color/depth comparisons and',result.rows.length,'timed submissions passed')
