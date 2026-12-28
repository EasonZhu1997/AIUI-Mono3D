// Three trusted local snapshots. Use --verify to compare every submitted
// image, pose, timestamp, depth and intensity without contaminating CPU runs.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {parseArgs} from 'node:util'
import {gymAssets} from '../../examples/characters/misa-gym/source.mjs'
import {workBytes,pixelBytes} from '../../lib/mono3d.js'
import {Clock} from '../playback-fixtures.mjs'

const {positionals,values:{verify,stages,uncached,rounds:arg}}=parseArgs({
  allowPositionals:true,options:{verify:{type:'boolean'},stages:{type:'boolean'},uncached:{type:'boolean'},rounds:{type:'string',default:'12'}}})
const original=positionals.shift(),prior=uncached?null:positionals.shift(),only=positionals
const rounds=Number(arg)
if(verify&&stages||!original||(!uncached&&!prior)||!global.gc||!process.threadCpuUsage||![6,12].includes(rounds))
  throw Error('node --expose-gc tools/ink-scenes/triad.mjs [--verify|--stages] [--rounds 6|12] STOCK (FIRST|--uncached) [workload ...]')
const asset=gymAssets(),layer={clip:'rope',asset:'original'},surface={exclusive:true,retained:true}
const sha=data=>createHash('sha256').update(data).digest('hex')
const paths=['rope','rope-late','turn','switch','pressure','cube1','cube2','mesh','lines']
if(uncached)paths.splice(5)
const targets=only.length?only:paths
assert(targets.every(k=>paths.includes(k)))
const names=['stock','first','second']
const now=()=>performance.now()
const ms=before=>(before.user+before.system)/1000
const median=xs=>{const a=xs.toSorted((a,b)=>a-b);return (a[(a.length-1)>>1]+a[a.length>>1])/2}
const p95=a=>a.toSorted((a,b)=>a-b)[Math.ceil(a.length*.95)-1]
const versions={}
for(const [i,path] of [original,prior,null].entries()){
  const root=path?pathToFileURL(resolve(path)+'/'):new URL('../../',import.meta.url)
  const load=file=>import(new URL(file,root))
  const kernel=readFileSync(new URL('assets/mono3d.wasm',root))
  if(path)assert.equal(sha(kernel),'d6ab6add121d1cb64c7f7fb9ba6f68b0c990182c2d3bf224b53863935303fd17')
  const {createGym}=await load('examples/characters/misa-gym/gym.js')
  const {orbitTest}=await load('examples/replay.js')
  const {cubeModules}=await load('examples/cube-lab/build.mjs')
  const {bundleModules}=await load('tools/bundle.mjs')
  const raw=bundleModules(cubeModules)
  // The 1x control on stock has exactly one literal changed.
  const fn=s=>Function('"use strict";\n'+s+'\nreturn openCube')()
  if(!i)assert.equal(raw.split('makeCube(bytes,2)').length,2)
  versions[names[i]]={kernel,createGym,orbitTest,cube2:fn(raw),
    cube1:fn(i?raw:raw.replace('makeCube(bytes,2)','makeCube(bytes,1)'))}
}

function sink(trace){
  const pixels=new Uint8ClampedArray(pixelBytes)
  const op=(...args)=>trace?.hash.update(JSON.stringify(args))
  const ctx={pixels,puts:0,bytes:0,flushes:0,strokes:0,
    createImageData(w,h){return {w,h,data:new Uint8ClampedArray(w*h*4)}},
    putImageData({data},x,y){
      assert.equal(x,0)
      pixels.set(data,1920*y)
      ctx.bytes+=data.byteLength
      ctx.puts++
    },
    flush(){
      ctx.flushes++
      if(!trace)return
      trace.hash.update(pixels)
      const {memory,work,actor}=trace
      if(actor){
        for(const [p,n] of [[6000,1344],[280000,pixelBytes],[960000,pixelBytes]])
          trace.hash.update(new Uint8Array(actor.buffer,p,n))
      }else if(!trace.lines){
        trace.hash.update(new Uint8Array(memory.buffer,trace.mesh?131072:65536,work))
      }
    },
    save(){},restore(){},clearRect(){pixels.fill(0)},
    beginPath(){if(trace)op('begin')},moveTo(x,y){if(trace)op('moveTo',x,y)},
    lineTo(x,y){if(trace)op('lineTo',x,y)},stroke(){
      if(trace)op('stroke',ctx.lineWidth,ctx.strokeStyle)
      ctx.strokes++
    }}
  return ctx
}

function observe(key){
  const load=WebAssembly.instantiate,phase={}
  const data={phase,hash:createHash('sha256'),mesh:key==='mesh',lines:key==='lines',
    work:key==='cube2'?workBytes(2):pixelBytes,restore(){WebAssembly.instantiate=load}}
  WebAssembly.instantiate=async(...args)=>{
    const lib=await load(...args),w=lib.instance.exports,wrap={...w}
    if(args[1]?.env?.memory)data.memory=args[1].env.memory
    for(const k of ['begin','draw','finish','render'])if(w[k])wrap[k]=(...a)=>{
      const cpu=stages?process.threadCpuUsage():null
      const start=now(),out=w[k](...a),elapsed=now()-start
      const used=cpu?ms(process.threadCpuUsage(cpu)):0
      const metric=phase[k]??={ms:0,threadMs:0,count:0}
      metric.ms+=elapsed
      metric.threadMs+=used
      metric.count++
      if(k==='render')data.actor=w.memory
      return out
    }
    return {instance:{exports:wrap}}
  }
  return data
}

async function run(version,key,trace,meter=trace){
  const v=versions[version],ctx=sink(trace),host=new Clock()
  const submit=trace?(frame,info)=>{
    trace.hash.update(JSON.stringify([frame.row,frame.elapsedMs,frame.hz,frame.phase,info.at]))
    const k=info.poseKey
    if(ArrayBuffer.isView(k))trace.hash.update(k)
  }:undefined
  let p,tick,offset=0
  const watch=key==='rope'||key==='rope-late'
  const recording=key==='mesh'||key==='lines'
  const total=watch?352:recording?210:176
  const warm=watch||key==='switch'?0:60
  if(key.startsWith('cube')){
    p=await v[key](ctx,v.kernel,{host,onSubmit:submit,scale:Number(key.at(-1)),surface})
    p.show()
    tick=()=>host.wake()
  }else if(recording){
    const step=await v.orbitTest(v.kernel,ctx,()=>host.now(),()=>{},true,surface)
    step(0)
    const origin=key==='mesh'?0:10000
    tick=()=>step(host.nowMs=origin+(++offset)*1000/30)
  }else{
    p=v.createGym(ctx,{host,meta:asset.meta,read:id=>asset.files[id],layer,
      cycleBytes:uncached&&version==='first'?0:16*1024*1024,onSubmit:submit})
    if(uncached&&version!=='stock')assert.equal(!!p.report().cycle,version==='second')
    assert(await p.show())
    if(key==='turn')tick=()=>{host.nowMs+=1000/44;p.rotate(24*host.nowMs/1000)}
    else if(key==='rope-late')tick=()=>host.wake(host.nowMs+27.2)
    else tick=()=>host.wake()
  }
  try{
    for(let i=0;i<warm;i++)tick()
    if(meter)for(const m of Object.values(meter.phase)){m.ms=0;m.threadMs=0;m.count=0}
    const {puts,flushes,bytes,strokes}=ctx
    const rows=[],costs=new Float64Array(total)
    let hits=0
    global.gc()
    for(let i=0;i<total;i++){
      const proc=process.cpuUsage(),thread=process.threadCpuUsage(),start=now()
      if(key==='switch'&&i&&i%22===0)assert(await p.select((i/22)%2===1?1:3))
      if(key==='pressure'&&i===1)await p.pressure()
      tick()
      costs[i]=now()-start
      rows.push([ms(process.threadCpuUsage(thread)),ms(process.cpuUsage(proc))])
      if(trace&&watch&&[21,43,65,87,131,235,351].includes(i)){
        const c=p.report().cycle
        if(c)hits=c.hits
        ;(trace.points??=[]).push({end:i+1,hits,renders:trace.phase.render.count,
          peak:c?.peak??0,scanner:c?.scanner??null,hash:trace.hash.copy().digest('hex')})
      }
    }
    if(p)assert.equal(p.stats().errors,0)
    const points=watch?{first22:[0,22],next22:[22,44],cold44:[0,44],cycle3:[44,66],
      cycle4:[66,88],cycle56:[88,132],hot:[60,236],tail:[236,352],all:[0,total]}:{all:[0,total]}
    const windows={}
    for(const [label,[a,b]] of Object.entries(points)){
      const times=costs.subarray(a,b),sum=k=>rows.slice(a,b).reduce((n,r)=>n+r[k],0)
      const used=rows.slice(a,b).map(r=>r[0])
      windows[label]={frames:b-a,thread:sum(0),process:sum(1),p95:p95(times),max:Math.max(...times),
        threadP95:p95(used),threadMax:Math.max(...used)}
    }
    const work={puts:ctx.puts-puts,flushes:ctx.flushes-flushes,bytes:ctx.bytes-bytes,strokes:ctx.strokes-strokes}
    if(key!=='switch')assert.equal(work.flushes,total)
    if(trace)return {...work,hash:trace.hash.digest('hex'),phase:trace.phase,points:trace.points,cycle:p?.report?.().cycle}
    if(meter)for(const [name,stage] of Object.entries(meter.phase)){
      windows.all[name]=stage.ms
      windows.all[name+'Thread']=stage.threadMs
    }
    return windows
  }finally{await p?.dispose()}
}

const results={}
for(const key of targets){
  if(verify){
    const checks={}
    for(const v of names){
      const trace=observe(key)
      try{checks[v]=await run(v,key,trace)}finally{trace.restore()}
      for(const field of ['hash','puts','flushes','strokes'])assert.equal(checks[v][field],checks.stock[field],key+' '+v+' '+field)
    }
    results[key]=checks
    continue
  }
  const pairs=[]
  const order=[[0,1,2],[2,1,0],[1,2,0],[0,2,1],[2,0,1],[1,0,2]]
  for(let i=0;i<rounds;i++){
    const group={}
    for(const j of order[i%6]){
      const meter=stages?observe(key):null
      try{group[names[j]]=await run(names[j],key,null,meter)}finally{meter?.restore()}
    }
    pairs.push(group)
  }
  const summary={}
  for(const label of Object.keys(pairs[0].stock)){
    const a={}
    for(const v of names)a[v]=Object.fromEntries(Object.keys(pairs[0][v][label]).map(metric=>
      [metric,median(pairs.map(group=>group[v][label][metric]))]))
    for(const v of ['stock','first']){
      const change=pairs.map(g=>100*(g.second[label].thread/g[v][label].thread-1))
      a['vs'+v]={percent:median(change),wins:change.filter(x=>x<0).length}
    }
    summary[label]=a
  }
  results[key]={summary,pairs}
}
console.log(JSON.stringify({node:process.version,rounds:verify?null:rounds,first:uncached?'second with cycleBytes=0':'prior',
  unit:'ms',stages:!!stages,layerFps:null,deviceCpu:null,kernels:Object.fromEntries(names.map(n=>[n,sha(versions[n].kernel)])),results},null,2))
