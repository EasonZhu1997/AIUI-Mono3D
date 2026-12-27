// Run from the source root with a trusted, isolated reference checkout:
// node tools/gym-present/demand.mjs STOCK_ROOT verify
// node tools/gym-present/demand.mjs STOCK_ROOT bench
// Both players receive the same public assets. Verify includes startup,
// full color and depth at each sample, and interrupted fades. Bench excludes
// startup, probes and comparisons. Its two memory surfaces both copy the
// full put payload. Only the synchronous adapter can elide the prior JS
// copy. Neither that memory write nor a timer pulse is a layer present.
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createGym} from '../../examples/characters/misa-gym/gym.js'
import {gymAssets} from '../../examples/characters/misa-gym/source.mjs'
import {SceneCamera} from '../../lib/camera.js'
import {Clock} from '../playback-fixtures.mjs'

export class Borrowed {
  constructor(data,width,height){Object.assign(this,{data,width,height})}
}
export const retained={exclusive:true,retained:true}
export const synchronous={...retained,synchronous:true,ImageData:Borrowed}

// Observe the two actual actor planes, including trial renders. This scope
// runs serially in the test process only, never during CPU measurements.
let owners
export async function inspectActors(run){
  const instantiate=WebAssembly.instantiate
  owners=new WeakMap()
  WebAssembly.instantiate=async(bytes,imports)=>{
    const result=await instantiate(bytes,imports),s=owners.get(bytes)
    if(!s)return result
    const w=result.instance.exports
    return {instance:{exports:{...w,render(...args){
      const offset=w.render(...args)
      s.rasters++
      s.memory=w.memory
      s.rgba=Buffer.from(w.memory.buffer,offset,s.screen.byteLength)
      s.depth=Buffer.from(w.memory.buffer,280000,s.screen.byteLength)
      return offset
    }}}}
  }
  try{return await run()}finally{WebAssembly.instantiate=instantiate;owners=null}
}

export function mount({meta,files},surface,extras={},factory=createGym){
  const host=new Clock(),camera=new SceneCamera({simulation:true,sensor:()=>null,clock:()=>host.now()})
  const s={host,camera,screen:Buffer.alloc(480*352*4*meta.scale**2),
    rasters:0,uploads:0,flushes:0,shared:0,copies:0,samples:[],errors:[]}
  const ctx=s.ctx={
    createImageData(width,height){
      const data=new Uint8ClampedArray(width*height*4)
      if(owners)data.set=function(pixels){
        s.copies+=pixels.byteLength
        Uint8ClampedArray.prototype.set.call(this,pixels)
      }
      return {data,width,height}
    },
    putImageData(image,x,y){
      if(owners){
        assert.deepEqual([image.width,image.height,x,y],[480*meta.scale,352*meta.scale,0,0])
        if(image instanceof Borrowed){
          assert.equal(image.data.buffer,s.rgba.buffer)
          assert.equal(image.data.byteOffset,s.rgba.byteOffset)
        }
      }
      if(image instanceof Borrowed)s.shared++
      s.screen.set(image.data)
      s.uploads++
    },
    flush(){s.beforeFlush?.();s.flushes++}
  }
  s.gym=factory(ctx,{meta,host,camera,surface,capacity:3,layer:{clip:'boxing',asset:'boxing'},
    read(id){
      if(!owners||!meta.cast.some(d=>d.id===id))return files[id]
      const bytes=Uint8Array.from(files[id])
      owners.set(bytes,s)
      return bytes
    },
    onView:owners?(v,f)=>s.samples.push([v.state,v.yaw,...v.matrix,f.clip.sport,f.clip.model,f.row,
      f.timeMs,f.phase,f.elapsedMs,f.serial,f.weight,f.from?.row,f.hz]):undefined,
    onError:(e,info)=>s.errors.push([e.message,info.phase,info.frame?.row,info.consecutive,info.fatal]),
    ...extras})
  return s
}

// Source time advances even when several view updates share a pose. The
// sweep crosses both screen edges, the far side of the room and orbit zero.
const tracks=['fixed','paused','micro','turn','switch']
function input(name,i){
  switch(name){
    case 'fixed':return ['tick']
    case 'paused':return i%2?['rotate',0]:['recenter']
    case 'micro':{
      const a=(i+1)*1e-6
      return ['simulate',[a/2,-a,a/3,1]]
    }
    case 'turn':{
      const a=(i%36-18)*Math.PI/36
      return i%3?['simulate',[.08*Math.sin(i),Math.sin(a),.03,Math.cos(a)]]:['rotate',i*13.375]
    }
    case 'switch':return ['select',[1,3,2,0][i%4],i%3]
  }
}
async function setup(s,name){
  const g=s.gym
  assert(await g.show())
  if(name==='micro'||name==='turn')g.view('simulate')
  if(name==='paused'||name==='switch')g.pause(true)
  if(name==='switch'){
    // Keep cold loading out of warm switch timings.
    for(let i=0;i<4;i++)await step(s,input(name,i))
  }
}
async function step({gym,host},[op,...args]){
  if(op==='tick')host.wake()
  else{
    if(!gym.status().paused)host.nowMs+=9
    const result=gym[op](...args)
    if(op==='select')assert(await result)
  }
}
function snapshot({gym,host,errors,samples}){
  const {state,hz,elapsedMs,runtimeMs,draws,skipped}=gym.stats()
  return {status:gym.status(),state,hz,elapsedMs,runtimeMs,draws,skipped,
    due:host.timer?.at,pulse:!!host.raf,errors,samples:samples.splice(0)}
}
function counts(s){
  const {submissions,unchanged}=s.gym.stats()
  assert.equal(submissions,s.uploads)
  assert.equal(submissions,s.flushes)
  assert.equal(s.copies,(submissions-s.shared)*s.screen.length)
  assert.equal(s.gym.report().playback.layer,null)
  return {rasters:s.rasters,submissions,unchanged,copyBytes:s.copies,putBytes:submissions*s.screen.length}
}

export async function replay(stock,assets,name,surface,n=42){
  const a=mount(assets,undefined,{},stock),b=mount(assets,surface)
  let frames=0
  function compare(){
    const expected=snapshot(a)
    assert.deepEqual(snapshot(b),expected)
    assert.deepEqual(expected.errors,[])
    // Each operation below can sample at most once. Include unchanged
    // samples, since comparing submissions alone would miss false skips.
    assert(expected.samples.length<=1)
    if(!expected.samples.length)return
    frames++
    assert(a.screen.equals(a.rgba)&&b.screen.equals(b.rgba),'upload '+frames)
    assert(a.screen.equals(b.screen),'color '+frames)
    assert(a.depth.equals(b.depth),'depth '+frames)
  }
  try{
    for(const s of [a,b])assert(await s.gym.show())
    compare()
    const commands=[]
    if(name==='micro'||name==='turn')commands.push(['view','simulate'])
    if(name==='paused'||name==='switch')commands.push(['pause',true])
    for(let i=0;i<n;i++)commands.push(input(name,i))
    if(name==='switch')commands.push(['pause',false],['select',1,2],['tick'],['tick'],['select',3,0],
      ['tick'],['tick'],['tick'],['tick'],['tick'],['pause',true],['seek',.1],['seek',.4])
    for(const action of commands){
      await step(a,action)
      await step(b,action)
      compare()
    }
    const before=counts(a),after=counts(b)
    assert.equal(before.submissions,after.submissions+after.unchanged)
    assert.equal(a.gym.report().playback.pose.count,b.gym.report().playback.pose.count)
    return {name,frames,errors:a.errors.length,before,after,keyWriteBytes:after.rasters*(336*4+12*8)}
  }finally{
    for(const s of [a,b]){
      await s.gym.dispose()
      assert(!s.host.timer&&!s.host.raf)
    }
  }
}

const cpu=process.threadCpuUsage??process.cpuUsage
const ms=usage=>(usage.user+usage.system)/1000
function median(values){
  const sorted=values.slice().sort((a,b)=>a-b),i=sorted.length>>1
  return (sorted[i]+sorted[sorted.length-1-i])/2
}
async function bench(stock,assets,name,surface){
  const actions=Array.from({length:108},(_,i)=>input(name,i))
  async function one(candidate){
    const s=mount(assets,candidate?surface:undefined,{},candidate?createGym:stock)
    try{
      await setup(s,name)
      const start=cpu()
      for(const command of actions)await step(s,command)
      const cost=ms(cpu(start))
      assert.deepEqual(s.errors,[])
      return cost
    }finally{await s.gym.dispose()}
  }
  await one(false)
  await one(true)
  const before=[],after=[]
  for(let i=0;i<8;i++){
    if(i%2)after.push(await one(true))
    before.push(await one(false))
    if(!(i%2))after.push(await one(true))
  }
  const delta=before.map((a,i)=>100*(after[i]/a-1))
  return {steps:actions.length,before,after,medianMs:[median(before),median(after)],
    pairedPct:median(delta),byOrderPct:[0,1].map(j=>median(delta.filter((_,i)=>i%2===j)))}
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const [root,mode]=process.argv.slice(2)
  if(!root||!['verify','bench'].includes(mode))throw Error('node tools/gym-present/demand.mjs STOCK_ROOT verify|bench')
  const {createGym:stock}=await import(pathToFileURL(resolve(root,'examples/characters/misa-gym/gym.js')))
  for(const scale of [1,2]){
    const assets=gymAssets(undefined,scale)
    for(const surface of [retained,synchronous])for(const name of tracks){
      const result=mode==='verify'?await inspectActors(()=>replay(stock,assets,name,surface,108)):
        await bench(stock,assets,name,surface)
      console.log(JSON.stringify({scale,name,mode,shared:!!surface.synchronous,
        cpu:process.threadCpuUsage?'thread':'process',...result}))
    }
  }
}
