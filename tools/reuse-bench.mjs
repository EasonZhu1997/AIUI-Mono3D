// Same public R2 browser adapter, same virtual deadlines, fresh instance per
// pass. Timings use real process and monotonic clocks on this host only.
import assert from 'node:assert/strict'
import {createEyePlayback} from 'aiui-mono3d/misa-eye-v3/playback'
import {eyeLayout} from '../examples/characters/misa-360/direct.js'
import {Misa360} from '../examples/characters/misa-360/misa.js'
import {Clock,eyeKernel,plane} from './playback-fixtures.mjs'
import {report} from './bench-report.mjs'

const scenes=[
  {name:'two clips',ids:[0,1]},
  {name:'three clips',ids:[0,1,2]},
  {name:'different rows',ids:[0,1,0,2],offsets:[0,0,45,0]},
  {name:'preheat',ids:[0,1,0,2],offsets:[110,0,45,0]},
  {name:'orbit',ids:[0,1],turn:.4}
]
const reference=new Misa360(eyeKernel('misa-eye-v3'))
const depth=wasm=>Buffer.from(wasm.memory.buffer,eyeLayout.depth,480*352*4)
const median=values=>{
  if(!values.length)return null
  const a=values.slice().sort((a,b)=>a-b)
  return (a[(a.length-1)>>1]+a[a.length>>1])/2
}
const rounded=n=>n==null?null:+n.toFixed(2)
function pass({ids,offsets,turn=0},reuse,check){
  const host=new Clock(),kernel=eyeKernel(),ctx=plane(),samples=[],rows=[]
  const source=ids.map((id,i)=>({id,offsetMs:(offsets?.[i]??0)*1000/60,durationMs:400}))
  let peak=0,start
  const player=createEyePlayback(ctx,kernel,{host,hz:40,zoom:1.025,reuse,turn,
    onSubmit(f,{hit}){
      samples.push({hit,us:(performance.now()-start)*1000})
      peak=Math.max(peak,player.cacheBytes)
      rows.push(f.clip.id*150+f.row)
      if(!check)return
      const pixels=reference.frame(f.clip.id,f.row/60,f.yaw,f.pitch,f.zoom)
      assert(Buffer.from(ctx.bytes).equals(Buffer.from(pixels)))
      assert(depth(kernel).equals(depth(reference.wasm)))
    }})
  const cpu=process.cpuUsage()
  const first=start=performance.now()
  player.play(source)
  while(host.timer.at<9600){
    start=performance.now()
    host.wake()
  }
  const wallMs=performance.now()-first,{user,system}=process.cpuUsage(cpu)
  const stats=player.cacheStats
  assert.equal(player.stats().errors,0,player.stats().lastError?.stack)
  assert.equal(player.stats().submissions,rows.length)
  player.dispose()
  assert.equal(ctx.flushes,rows.length)
  assert(peak<=(reuse?16:32)*1024*1024)
  return {rows,samples,wallMs,cpuMs:(user+system)/1000,stats,peak}
}

function summary(runs){
  const times=runs.flatMap(r=>r.samples)
  const {samples,stats,peak}=runs[0]
  function cost(flag){
    const data=times.filter(x=>x.hit===flag).map(x=>x.us).sort((a,b)=>a-b)
    return [rounded(median(data)),rounded(data[Math.ceil(data.length*.95)-1])]
  }
  const queries=(stats?.hits??0)+(stats?.misses??0)
  // The fixed lists query from the first sample until the heuristic
  // declines. Exclude the cold first play and separate subsequent draws.
  const split=flag=>runs.flatMap(r=>r.samples.slice(1).filter((s,j)=>
    !s.hit&&((j+1<queries)===flag)).map(s=>s.us)).sort((a,b)=>a-b)
  function group(a){
    return {count:a.length,p50:rounded(median(a)),p95:rounded(a[Math.ceil(a.length*.95)-1])}
  }
  return {queries,queriedMissUs:group(split(true)),bypassUs:group(split(false)),
    hits:samples.filter(x=>x.hit).length,misses:samples.filter(x=>!x.hit).length,
    carried:stats?.carried??0,warmed:stats?.warmed??0,warmHits:stats?.warmHits??0,peakBytes:peak,
    hitUs:cost(true),missUs:cost(false),wallMs:rounded(median(runs.map(x=>x.wallMs))),
    cpuMs:rounded(median(runs.map(x=>x.cpuMs)))}
}
const json=process.argv.includes('--json'),results=[]
if(!json)console.log('Node',process.version,process.arch,'P50/P95 foreground microseconds, six pairs')
for(const scene of scenes){
  const control=pass(scene,false,true),candidate=pass(scene,true,true)
  assert.deepEqual(candidate.rows,control.rows)
  const off=[],on=[]
  for(let i=0;i<6;i++){
    for(const flag of [i%2===0,i%2!==0]){
      const result=pass(scene,flag,false)
      assert.deepEqual(result.rows,control.rows)
      const group=flag?on:off
      group.push(result)
    }
  }
  const deltas=on.map((r,i)=>100*(r.wallMs/off[i].wallMs-1))
  const row={scene:scene.name,verifiedFramesPerMode:control.rows.length,
    rgbaDiff:0,depthDiff:0,off:summary(off),on:summary(on),
    wallDeltaPercent:deltas.map(rounded),medianPercent:rounded(median(deltas))}
  if(json)results.push(row)
  else console.log(JSON.stringify(row))
}
if(json)console.log(JSON.stringify(report('eye-reuse',{pairs:6,results}),null,2))
