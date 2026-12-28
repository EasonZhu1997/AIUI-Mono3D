// An isolated reference snapshot and the candidate receive identical inputs.
// Report process/thread work separately from a second instrumented replay.
// A memory sink models one synchronous pixel transfer, never composition.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import {stageFixture} from './stage.mjs'
import {Clock} from '../playback-fixtures.mjs'
import {gymAssets} from '../../examples/characters/misa-gym/source.mjs'
import {samePose} from '../../lib/playback-metrics.js'
import {change,read} from './codec.mjs'

const [base,...extra]=process.argv.slice(2)
const control=extra.length===1&&extra[0]==='--control'
if(!base||(extra.length&&!control)||!global.gc)throw Error('node --expose-gc tools/ink-scenes/bench.mjs BASE_SNAPSHOT [--control]')
const wasm=control?readFileSync(resolve(base,'assets/mono3d.wasm')):read('assets/mono3d.wasm'),assets=gymAssets()
const kernel=createHash('sha256').update(wasm).digest('hex')
if(control)assert.equal(kernel,'d6ab6add121d1cb64c7f7fb9ba6f68b0c990182c2d3bf224b53863935303fd17')
const cpu=process.threadCpuUsage??process.cpuUsage
const time=()=>performance.now()
const median=values=>{const v=values.slice().sort((a,b)=>a-b);return (v[(v.length-1)>>1]+v[v.length>>1])/2}
const percentile=(values,p)=>values.slice().sort((a,b)=>a-b)[Math.ceil(values.length*p)-1]
const bytes=480*352*4
const flags={exclusive:true,retained:true}
async function version(root){
  const load=file=>import(new URL(file,root))
  if(!control)assert(readFileSync(new URL('assets/mono3d.wasm',root)).equals(wasm),'The stock cube kernel must match')
  const {createGym}=await load('examples/characters/misa-gym/gym.js')
  const {orbitTest}=await load('examples/replay.js')
  const {bundleModules}=await load('tools/bundle.mjs')
  const {cubeModules}=await load('examples/cube-lab/build.mjs')
  const src=bundleModules(cubeModules)
  // 6d69191 has no scale parameter. This is the one control change for
  // 1x, exactly equivalent to the starter modified for that diagnostic.
  const cube=scale=>Function('"use strict";\n'+(scale===1&&src.includes('makeCube(bytes,2)')?
    change(src,'makeCube(bytes,2)','makeCube(bytes,1)'):src)+'\nreturn openCube')()
  return {createGym,orbitTest,cube:[null,cube(1),cube(2)]}
}

const before=await version(pathToFileURL(resolve(base)+'/')),after=await version(new URL('../../',import.meta.url))
const samples=['rope-cold','rope','rope-27ms','rope-turn','boxing','cube1','cube2','recording-mesh','recording-lines']
const n=name=>name==='rope-cold'?44:name.startsWith('recording')?210:176
let destinations
function surface(probe){
  const pixels=new Uint8ClampedArray(bytes)
  const sink={pixels,puts:0,flushes:0,putBytes:0,strokes:0,
    createImageData(w,h){
      const data=new Uint8ClampedArray(w*h*4)
      destinations?.add(data.buffer)
      return {w,h,data}
    },
    putImageData({data},x,y){
      const start=probe&&time()
      pixels.set(data,1920*y+4*x)
      if(probe)probe.putMs+=time()-start
      sink.puts++
      sink.putBytes+=data.byteLength
    },
    flush(){
      const start=probe&&time()
      sink.flushes++
      if(probe)probe.flushStubMs+=time()-start
    },save(){},restore(){},clearRect(){pixels.fill(0)},
    beginPath(){},moveTo(){},lineTo(){},stroke(){sink.strokes++}}
  return sink
}

async function run(v,name,probe){
  const host=new Clock(),ctx=surface(probe),seen=probe?createHash('sha256'):null
  let p,step,pose,changes=0
  function observe(f,info){
    if(phase&&pose&&!samePose(pose,info.poseKey))changes++
    pose=info.poseKey
    if(phase)seen.update(JSON.stringify([f.row,f.elapsedMs,f.hz]))
  }
  let phase=false
  const onSubmit=probe?observe:undefined
  if(name.startsWith('cube')){
    const scale=Number(name.at(-1))
    p=await v.cube[scale](ctx,wasm,{host,scale,onSubmit,surface:flags})
    p.show()
    step=()=>host.wake()
  }else if(name.startsWith('recording')){
    const tick=await v.orbitTest(wasm,ctx,()=>host.now(),()=>{},true,flags)
    tick(0)
    const offset=name.endsWith('lines')?10000:0
    let i=0
    step=()=>tick(host.nowMs=offset+(++i)*1000/30)
  }else{
    const layer=name==='boxing'?{clip:'boxing',asset:'boxing'}:{clip:'rope',asset:'original'}
    p=v.createGym(ctx,{host,layer,meta:assets.meta,read:id=>assets.files[id],onSubmit,cycleBytes:16*1024*1024})
    assert(await p.show())
    step=name==='rope-turn'?()=>{
      host.nowMs+=1000/44
      p.rotate(24*host.nowMs/1000)
    }:name==='rope-27ms'?()=>host.wake(host.nowMs+27.2):()=>host.wake()
  }
  if(name!=='rope-cold')for(let i=0;i<60;i++)step()
  const count=n(name),durations=new Float64Array(count)
  const {putBytes,puts,flushes,strokes}=ctx
  global.gc()
  if(probe)for(const key of Object.keys(probe))probe[key]=0
  phase=true
  const start=cpu()
  for(let i=0;i<count;i++){
    const t=time()
    step()
    durations[i]=time()-t
    if(probe)seen.update(ctx.pixels)
  }
  const usage=cpu(start)
  const out={cpuMs:(usage.user+usage.system)/1000,p50Ms:median(durations),
    p95Ms:percentile(durations,.95),maxMs:Math.max(...durations),
    puts:ctx.puts-puts,flushes:ctx.flushes-flushes,bytes:ctx.putBytes-putBytes,strokes:ctx.strokes-strokes}
  if(probe){
    Object.assign(out,{work:probe,hash:seen.digest('hex'),cycle:p?.report?.().cycle,
      poseChanges:name==='boxing'||name.startsWith('rope')?changes:null})
    delete out.cpuMs;delete out.p50Ms;delete out.p95Ms;delete out.maxMs
  }
  assert.equal(out.flushes,count)
  if(p){assert.equal(p.stats().errors,0);await p.dispose()}
  return out
}

async function profile(v,name){
  const load=WebAssembly.instantiate
  const stats={beginMs:0,drawMs:0,finishMs:0,renderMs:0,copyMs:0,copyBytes:0,putMs:0,flushStubMs:0,renderCalls:0}
  destinations=new WeakSet()
  // Old examples wrap ImageData in a second Uint8Array. Match the native
  // destination buffer, never the type or a particular .set receiver.
  const undos=[Uint8Array.prototype,Uint8ClampedArray.prototype].map(proto=>{
    assert(!Object.hasOwn(proto,'set'))
    const original=proto.set
    proto.set=function(src,at){
      if(!destinations.has(this.buffer))return original.call(this,src,at)
      const start=time()
      original.call(this,src,at)
      stats.copyMs+=time()-start
      stats.copyBytes+=src.byteLength
    }
    return ()=>{delete proto.set}
  })
  WebAssembly.instantiate=async(...args)=>{
    const result=await load(...args),native=result.instance.exports,wrapped={...native}
    for(const key of ['begin','draw','finish','render'])if(native[key])wrapped[key]=(...a)=>{
      const start=time(),ret=native[key](...a)
      stats[key+'Ms']+=time()-start
      if(key==='render')stats.renderCalls++
      return ret
    }
    return {instance:{exports:wrapped}}
  }
  try{
    const replay=await run(v,name,stats)
    assert.equal(stats.copyBytes,replay.bytes)
    return replay
  }finally{
    WebAssembly.instantiate=load
    for(const restore of undos)restore()
    destinations=null
  }
}

const results={}
for(const name of samples){
  const a=await profile(before,name),b=await profile(after,name)
  for(const key of ['hash','puts','flushes','strokes','poseChanges'])assert.equal(b[key],a[key],name+' '+key)
  const pairs=[]
  for(let i=0;i<6;i++){
    const pair={}
    for(const key of i%2?['after','before']:['before','after'])
      pair[key]=await run(key==='after'?after:before,name)
    pairs.push(pair)
  }
  const summary=key=>Object.fromEntries(['cpuMs','p50Ms','p95Ms','maxMs'].map(metric=>
    [metric,median(pairs.map(p=>p[key][metric]))]))
  results[name]={count:n(name),before:summary('before'),after:summary('after'),
    pairedPercent:median(pairs.map(p=>100*(p.after.cpuMs/p.before.cpuMs-1))),profile:{before:a,after:b},pairs}
}
// Orthogonal controls on the same candidate. Batching is never made the
// default on the basis of draw counts alone. Compare 150 identical rows.
const stage=[]
for(const actors of [1,2])for(const scale of [1,2]){
  const {open,frame}=await stageFixture(actors,scale)
  const plain=open(),merged=open({batch:true}),pairs=[]
  function pass(group){
    global.gc()
    const before=group.stats().batch.draws,start=cpu()
    for(let i=0;i<150;i++)assert(group.draw(frame(i)))
    const usage=cpu(start),draws=group.stats().batch.draws-before
    return {cpuMs:(usage.user+usage.system)/1000,draws}
  }
  pass(plain);pass(merged)
  for(let i=0;i<6;i++){
    const pair={}
    for(const name of i%2?['batched','plain']:['plain','batched'])pair[name]=pass(name==='plain'?plain:merged)
    pairs.push(pair)
  }
  stage.push({actors,scale,count:150,plain:median(pairs.map(p=>p.plain.cpuMs)),
    batched:median(pairs.map(p=>p.batched.cpuMs)),
    pairedPercent:median(pairs.map(p=>100*(p.batched.cpuMs/p.plain.cpuMs-1))),pairs})
  plain.dispose();merged.dispose()
}
console.log(JSON.stringify({node:process.version,control,kernel,stageKernel:'candidate',cpu:process.threadCpuUsage?'thread':'process',stage,
  surface:'memory, no compositor',layerFps:null,deviceCpu:null,results},null,2))
