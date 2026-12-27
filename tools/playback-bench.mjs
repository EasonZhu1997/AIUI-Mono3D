// node tools/playback-bench.mjs <new directory> [local pulse trace JSON]
// Never writes to the source tree. A trace supplies wake timestamps only.
import assert from 'node:assert/strict'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {report} from './bench-report.mjs'
import {createHash} from 'node:crypto'
import {DirectMisa} from '../examples/characters/misa-360/direct.js'
import {Misa360} from '../examples/characters/misa-360/misa.js'
import {createEyePlayback} from '../examples/characters/misa-eye-v3/playback.js'
import {PlaybackMetrics,samePose} from '../lib/playback-metrics.js'
import {Clock,eyeKernel,plane} from './playback-fixtures.mjs'

const [directory,path,...extra]=process.argv.slice(2)
if(!directory||extra.length)throw Error('Expected a new output directory and optionally a local trace')
mkdirSync(directory)
const save=(name,value)=>writeFileSync(join(directory,name+'.json'),JSON.stringify(value,null,2)+'\n',{flag:'wx'})
const hash=data=>createHash('sha256').update(data).digest('hex')
const alternating=[{id:0,yaw:0,durationMs:6000},{id:6,yaw:Math.PI/2,durationMs:6000}]
const scenes=[
  {name:'switch',source:alternating,span:32000,zoom:1.025,turn:0},
  {name:'turn',source:6,span:6000,zoom:1.025,turn:Math.PI*24/180},
  {name:'original',source:0,span:6000,zoom:.95,turn:Math.PI*24/180}
]
const summary=report('eye-playback',{
  hz:44,width:480,height:352,sourceHz:60,deviceCPU:null,layer:null,
  fixed:{},pairs:{},wall:{},kernels:{}})
for(const name of ['misa-eye-v3','r2','b'])
  summary.kernels[name]=hash(readFileSync(new URL('../examples/characters/misa-eye-v3/'+name+'.wasm',import.meta.url)))
if(path){
  const raw=readFileSync(path)
  const pulses=JSON.parse(raw).filter(e=>[1,2,3].includes(e[1])).map(e=>e[0]/100).filter(t=>t>0&&t<32000)
  assert(pulses.length&&pulses.every((t,i)=>Number.isFinite(t)&&(!i||t>pulses[i-1])))
  scenes.push({...scenes[0],name:'pulseOnly',pulses})
  summary.trace={sha256:hash(raw),pulses:pulses.length}
}

const view=x=>Buffer.from(x.buffer,x.byteOffset,x.byteLength)
const stock=new Misa360(eyeKernel('misa-eye-v3'))
const orders=[
  ['direct','r2','b'],['b','r2','direct'],['r2','b','direct'],
  ['direct','b','r2'],['b','direct','r2'],['r2','direct','b']
]

// Validation and raw traces are outside timed runs. The independent control
// is the full stock frame. DirectMisa gets the same rows and exact angles
// as the scheduled paths for a renderer-only cost floor.
function run(scene,mode,{reference,verify=false}={}){
  const {span,source,zoom,turn,pulses}=scene
  const screen=plane(),host=new Clock(),metrics=new PlaybackMetrics(),frames=[]
  const wasm=eyeKernel(mode==='b'?'b':'r2')
  let peak=0,previous
  function record(frame,{at,hit,poseKey}){
    const {clip,row,yaw}=frame
    const part=Array.isArray(source)?source[Math.floor(at/6000)%2]:{id:source}
    const expectedYaw=part.yaw??at*turn/1000
    assert.equal(clip.id,part.id)
    assert.equal(yaw,expectedYaw)
    const args=[clip.id,(Array.isArray(source)?at%6000:at)/1000,expectedYaw,0,zoom]
    assert.equal(clip.id*150+row,stock.sample(...args))
    assert(view(screen.bytes).equals(view(stock.frame(...args))),scene.name+' at '+at)
    const different=previous!=null&&!samePose(previous,poseKey)
    frames.push({at,id:clip.id,row,yaw,zoom,hit,different})
    previous=poseKey
    peak=Math.max(peak,player.cacheBytes)
    assert(peak<=32*1024*1024)
    if(turn)assert(!hit)
  }
  const player=mode==='direct'?new DirectMisa(wasm):createEyePlayback(screen,wasm,{
    host,metrics,zoom,turn,hz:44,onSubmit:verify?record:null})
  const start=performance.now(),cpu=process.cpuUsage()
  if(mode==='direct'){
    for(const f of reference){
      player.paint(screen,f.id,f.row/60,f.yaw,0,f.zoom)
      screen.flush()
    }
  }else{
    player.play(source)
    if(pulses){
      // Drop every timer and let only the recorded pulse train drive
      // overdue jobs. This is a stress case, not a new device recording.
      for(const at of pulses)host.pulse(at)
    }else host.advance(span)
  }
  const {user,system}=process.cpuUsage(cpu),wallMs=performance.now()-start
  if(mode!=='direct'){
    assert.equal(player.stats().errors,0,player.stats().lastError?.stack)
    assert.equal(player.stats().submissions,screen.flushes)
    if(verify)assert.equal(frames.length,screen.flushes)
    player.dispose()
  }
  if(reference)assert.equal(screen.flushes,reference.length)
  return {cost:{mode,frames:screen.flushes,userUs:user,systemUs:system,cpuUs:user+system,wallMs},
    frames,peak,metrics}
}

function fixedReport(metrics,span){
  const stats=metrics.report(span)
  // A virtual clock does not measure initialization or rendering cost.
  stats.p95DrawMs=stats.inputToFirstMs=null
  return stats
}

function split(frames,start,end){
  const metrics=new PlaybackMetrics()
  metrics.input(start)
  let key=0
  for(const f of frames)if(f.at>=start&&f.at<end){
    if(f.different)key++
    metrics.submit(f.at,key,{hit:f.hit})
  }
  const stats=fixedReport(metrics,end)
  stats.inputToChangeMs=stats.firstToChangeMs=null
  return stats
}

function paired(pairs,a,b){
  const deltas=pairs.map(row=>{
    const cpu=k=>row.find(x=>x.mode===k).cpuUs
    return 100*(cpu(b)/cpu(a)-1)
  })
  const sorted=deltas.slice().sort((x,y)=>x-y)
  return {deltas,medianPercent:(sorted[2]+sorted[3])/2,slower:deltas.filter(d=>d>0).length}
}

for(const scene of scenes){
  const {name,span}=scene
  const first=run(scene,'r2',{verify:true})
  const reference=first.frames
  const candidate=run(scene,'b',{reference,verify:true})
  assert.deepEqual(candidate.frames,reference)
  save(name+'-frames',reference)
  const result=summary.fixed[name]={rgbaCompared:reference.length*2,rgbaDiff:0,
    peakCacheBytes:first.peak,stats:fixedReport(first.metrics,span)}
  if(Array.isArray(scene.source)){
    result.wave=split(reference,0,6000)
    result.waveSecond=split(reference,2500,5000)
    result.jog=split(reference,6000,12000)
    result.return=split(reference,12000,32000)
  }
  // Two full warm-up passes for the scheduled renderers above, one for
  // plain paint here. Every timed run uses a fresh, empty R2/B cache.
  run(scene,'direct',{reference})
  const pairs=orders.map(order=>order.map(mode=>run(scene,mode,{reference}).cost))
  save(name+'-pairs',pairs)
  summary.pairs[name]={schedulerVsDirect:paired(pairs,'direct','r2'),experimentalVsR2:paired(pairs,'r2','b')}
  console.log(name,JSON.stringify({rgba:result.rgbaCompared,changes:result.stats.pose.count,
    hits:result.stats.hits,pairs:summary.pairs[name]}))
}

// Independent real Node timers. No display or compositor is simulated.
// Include Wasm read, instantiate, actor setup and the first draw in latency.
for(const mode of ['r2','b']){
  const screen=plane(),metrics=new PlaybackMetrics(),frames=[]
  let previous
  const cpu=process.cpuUsage(),inputAt=performance.now()
  const p=createEyePlayback(screen,eyeKernel(mode),{metrics,zoom:1.025,hz:44,
    onSubmit(f,{at,poseKey,hit,costMs}){
      const different=previous!=null&&!samePose(previous,poseKey)
      frames.push({at:at-inputAt,row:f.row,elapsedMs:f.elapsedMs,costMs,hit,different})
      previous=poseKey
    }})
  p.play(0,{inputAt})
  await new Promise(resolve=>setTimeout(resolve,5200))
  const end=performance.now()
  assert.equal(p.stats().errors,0,p.stats().lastError?.stack)
  assert.equal(p.stats().submissions,frames.length)
  assert.equal(screen.flushes,frames.length)
  p.dispose()
  const {user,system}=process.cpuUsage(cpu)
  summary.wall[mode]={userUs:user,systemUs:system,stats:metrics.report(end)}
  save(mode+'-node-timers',frames)
}
save('summary',summary)
console.log('Node timing only',JSON.stringify(summary.wall))
