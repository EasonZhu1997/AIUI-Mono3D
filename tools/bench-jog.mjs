// CPU replay of the eye-v3 Jog draw path, not the timer, host or display.
// --jog uses the nominal 48 Hz schedule. --jog=trace.json accepts one
// ordered, anonymized array of [elapsedUs, pose (900..1049), yawE4] rows.
// A complete recorded page may instead supply [requestUs, enterUs,
// paintedUs, submitUs, elapsedUs, pose, yawE4, hit]. Select a half-open
// submission window with --jog-window=2602:2603 (milliseconds).
// Use the recorded row: rounding the clock to microseconds can cross a pose.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {eyeSlice} from './ink-scenes/sources.mjs'
import {hash} from './ink-scenes/codec.mjs'
import {DirectMisa} from '../examples/characters/misa-360/direct.js'
import {transferStage} from './raster-transfer-fixtures.mjs'

const angle=t=>90+24*Math.max(0,Math.min(30,t-42))
export function jogInputs(path){
  if(path===null)return Array.from({length:84*48},(_,i)=>{
    const t=i/48
    return [t*1e6,900+Math.floor(i*60/48)%150,angle(t)*Math.PI/180]
  })
  const input=JSON.parse(readFileSync(path,'utf8'))
  assert(Array.isArray(input)&&input.length>0&&input.length<=8192,'Expected one Jog trace')
  const recorded=input[0]?.length===8
  let previous=-1,submitted=-1
  return input.map(row=>{
    assert(Array.isArray(row)&&row.length===(recorded?8:3)&&row.every(Number.isSafeInteger),'Invalid Jog row')
    const [us,pose,yaw]=recorded?row.slice(4):row
    assert(us>previous&&us<84e6,'Invalid Jog clock')
    previous=us
    const phase=us*60/1e6+1e-6
    assert([-.00003001,.00003001].some(d=>900+Math.floor(Math.max(0,phase+d))%150===pose),'Jog pose drift')
    assert(Math.abs(yaw-angle(us/1e6)*1e4)<=1,'Jog yaw drift')
    const sample=[us,pose,yaw*Math.PI/1800000]
    if(recorded){
      const [request,enter,painted,submit,,,,hit]=row
      assert(request>=0&&request>=submitted&&enter>=request&&painted>=enter&&
        submit>=painted&&submit>submitted&&submit<84e6,'Invalid Jog submission clock')
      assert((submitted<0?request===0&&us===0:Math.abs(request-us-input[0][3])<=1)&&
        (hit===0||hit===1),'Expected a complete Jog page with its original playback clock')
      submitted=submit
      sample.push({request,enter,painted,submit,hit})
    }
    return sample
  })
}

// Use the submission clock only for selection. Always replay the preceding
// rows so that a window of warm cache hits cannot turn into cold misses.
export function jogWindow(input,range){
  if(range==null)return [0,input.length]
  assert(input[0][3]&&/^\d+:\d+$/.test(range),'Expected a recorded page and startMs:endMs')
  const [start,end]=range.split(':').map(Number)
  assert(start<end&&end<=84000,'Invalid Jog window')
  const index=ms=>{
    const i=input.findIndex(row=>row[3].submit>=ms*1000)
    return i<0?input.length:i
  }
  const first=index(start),stop=index(end)
  assert(first<stop,'Empty Jog window')
  return [first,stop]
}

// Use the actual DirectMisa cache and packed uploads. Only wrap this
// instance's Wasm call and simulated synchronous canvas, never the player.
export function jogRenderer(module){
  const wasm=new WebAssembly.Instance(module).exports
  const ctx=transferStage(false)
  let render,canvas
  const actor=new DirectMisa({...wasm,present(...args){
    const start=performance.now()
    const address=wasm.present(...args)
    render=performance.now()-start
    return address
  }})
  for(const name of ['clearRect','putImageData','flush']){
    const op=ctx[name]
    ctx[name]=(...args)=>{
      const start=performance.now()
      op(...args)
      canvas+=performance.now()-start
    }
  }
  function draw([us,row,yaw]){
    canvas=render=0
    const cpu=process.threadCpuUsage?.(),start=performance.now()
    const ok=actor.paint(ctx,6,(row-900)/60,yaw,0,.95)
    ctx.flush()
    const wall=performance.now()-start,used=cpu&&process.threadCpuUsage(cpu)
    assert(ok,'Jog draw failed')
    return {us,row,yaw,hit:actor.recalled,wall,render,canvas,thread:used?(used.user+used.system)/1000:null}
  }
  return {draw,wasm,ctx,dispose:()=>actor.dispose()}
}

export function jogStats(frames){
  const rows=[]
  for(const [stage,start,end] of [['side',0,42],['turn',42,72],['recovery',72,84]]){
    const part=frames.filter(f=>f.us>=start*1e6&&f.us<end*1e6)
    if(!part.length)continue
    const hits=part.filter(f=>f.hit).length
    for(const metric of ['wall','render','canvas','thread']){
      const values=part.map(f=>f[metric]).filter(Number.isFinite).sort((a,b)=>a-b)
      if(!values.length)continue
      const q=p=>Number(values[Math.ceil(values.length*p)-1].toFixed(6))
      rows.push({stage,metric,frames:values.length,hits,median_ms:q(.5),p95_ms:q(.95),p99_ms:q(.99),
        max_ms:q(1),over_33ms:values.filter(v=>v>1000/30).length,over_50ms:values.filter(v=>v>50).length})
    }
  }
  return rows
}

export function measureJog(path,range){
  const input=jogInputs(path)
  const [first,stop]=jogWindow(input,range)
  const {kernel}=eyeSlice('r2'),module=new WebAssembly.Module(kernel)
  // Warm code in an independent instance; do not prime the measured cache.
  const warm=jogRenderer(module)
  try{for(const row of input.slice(0,40))warm.draw(row)}
  finally{warm.dispose()}
  const run=jogRenderer(module)
  try{
    const frames=input.slice(0,stop).map(run.draw)
    assert.equal(run.ctx.traffic.flushes,stop)
    const recorded=!!input[0][3]
    if(recorded)for(const [i,f] of frames.entries())
      assert.equal(+f.hit,input[i][3].hit,'Jog cache history drift at row '+i)
    return {source:recorded?'recorded submission clock':path===null?'nominal 48 Hz':'supplied elapsedUs/pose/yawE4',
      ...(recorded&&{windowMs:range??'all',history:first,selected:stop-first}),sourceHz:60,zoom:.95,
      kernel:hash(kernel),inputs:hash(JSON.stringify(input)),warmup:Math.min(input.length,40),
      canvas:'synchronous memory copy',deviceCpu:null,layerFps:null,rows:jogStats(frames.slice(first))}
  }finally{run.dispose()}
}
