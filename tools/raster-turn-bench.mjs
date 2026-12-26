// node tools/raster-turn-bench.mjs <trusted baseline checkout> [even pairs]
// Synthetic deadlines drive original inputs, never a host-speed feedback loop.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {loadavg} from 'node:os'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {Misa360} from '../examples/characters/misa-360/misa.js'
import {color,depth,transferStage,turnInputs,view} from './raster-transfer-fixtures.mjs'

const [, ,base,n='12']=process.argv,pairs=Number(n)
if(!base||!Number.isSafeInteger(pairs)||pairs<2||pairs%2)throw Error('Expected a baseline and even pair count')
const roots=[pathToFileURL(resolve(base)+'/'),new URL('../',import.meta.url)]
const actors=await Promise.all(roots.map(async root=>
  (await import(new URL('examples/characters/misa-360/direct.js',root))).DirectMisa))
function kernel(name){
  const [a,b]=roots.map(root=>readFileSync(new URL('examples/characters/misa-eye-v3/'+name+'.wasm',root)))
  assert(a.equals(b))
  const module=new WebAssembly.Module(a)
  return ()=>new WebAssembly.Instance(module).exports
}
const r2=kernel('r2'),stock=kernel('misa-eye-v3'),reference=new Misa360(stock())
const scenes={fixed:turnInputs({turn:false,count:288}),turn:turnInputs(),zoom:turnInputs({zoom:1.025})}
const emit=o=>console.log(JSON.stringify(o))
const us=(u)=>u.user+u.system
const quantiles=times=>{
  const sorted=times.slice().sort((a,b)=>a-b)
  return [.5,.95].map(q=>sorted[Math.ceil(q*sorted.length)-1])
}
function pass(index,scene,check){
  const kernel=r2(),ctx=transferStage(check),{putImageData}=ctx
  const mask=new Uint32Array(kernel.memory.buffer,74000,4)
  const actor=new actors[index]({...kernel,present(...args){
    const before=performance.now()
    const ptr=kernel.present(...args)
    presentUs+=(performance.now()-before)*1000
    if(check){
      calls++
      if(ptr===74000)packBytes+=mask[2]*mask[3]*4
      else if(ptr===2540000)packBytes+=192*352*4
      else assert.equal(ptr,0)
    }
    return ptr
  }})
  actor.configure({turnStrips:index===1})
  ctx.putImageData=(image,x,y)=>{
    const before=performance.now()
    putImageData(image,x,y)
    putUs+=(performance.now()-before)*1000
  }
  const frames=scenes[scene],wall=[],cpu=[],rows=[]
  let hits=0,changes=0,prev=null,calls=0,packBytes=0,presentUs=0,putUs=0
  const time=performance.now(),start=process.threadCpuUsage()
  for(const args of frames){
    const t=performance.now(),c=process.threadCpuUsage()
    actor.paint(ctx,...args)
    ctx.flush()
    cpu.push(us(process.threadCpuUsage(c)))
    wall.push(Math.round((performance.now()-t)*1000))
    if(actor.recalled)hits++
    if(!check)continue
    const row=reference.sample(...args)
    const pose=Buffer.from(kernel.memory.buffer,kernel.pose(row),648)
    if(prev&&!pose.equals(prev))changes++
    prev=pose
    rows.push(row)
    const expected=view(reference.frame(...args))
    assert(view(ctx.pixels).equals(expected))
    // Existing fixed-view DirectMisa hits resubmit native color only.
    // Every moving-camera frame must produce both full planes.
    if(!actor.recalled){
      assert(color(kernel).equals(expected))
      assert(depth(kernel).equals(depth(reference.wasm)))
    }
  }
  const threadUs=us(process.threadCpuUsage(start)),elapsedUs=Math.round((performance.now()-time)*1000)
  assert.equal(ctx.traffic.flushes,frames.length)
  if(scene!=='fixed')assert.equal(hits,0)
  const stats=actor.stats()
  actor.dispose()
  const record={index,scene,frames:frames.length,hits}
  if(check)return {...record,rows,changes,calls,packBytes,...ctx.traffic,stats}
  return {...record,threadUs,elapsedUs,presentUs:Math.round(presentUs),putUs:Math.round(putUs),
    cpu:quantiles(cpu),wall:quantiles(wall)}
}
emit({node:process.version,arch:process.arch,pairs,load:loadavg(),sampleHz:48,sourceHz:60,degreesPerSecond:24})
for(const scene of Object.keys(scenes)){
  const a=pass(0,scene,true),b=pass(1,scene,true)
  assert.deepEqual(a.rows,b.rows)
  assert.equal(a.changes,b.changes)
  assert.equal(a.hits,b.hits)
  if(scene!=='fixed'){
    assert.equal(b.calls,b.frames)
    assert(b.packBytes+b.setBytes+b.fillBytes+b.putBytes+b.clearBytes<
      a.packBytes+a.setBytes+a.fillBytes+a.putBytes+a.clearBytes)
  }
  for(const {rows,...sample} of [a,b])emit({check:true,...sample})
}
for(let i=0;i<pairs;i++){
  const order=i%2?[1,0]:[0,1]
  const list=Object.keys(scenes)
  if(i%2)list.reverse()
  for(const scene of list)for(const j of order)emit({i,load:loadavg(),...pass(j,scene,false)})
}
