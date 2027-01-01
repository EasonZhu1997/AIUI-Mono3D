// Paired CPU timings on selected Jog Wasm. A fake timer, synchronous Canvas
// and real eye playback provide the same inputs to both sides, even under
// preemption. Use the uninstrumented output of turn-build.mjs only.
import assert from 'node:assert/strict'
import {turnProfiles} from '../examples/characters/misa-eye-v3/turn-build.mjs'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {cpus,loadavg} from 'node:os'
import {createEyePlayback} from '../examples/characters/misa-eye-v3/playback.js'
import {eyeSlice} from './ink-scenes/sources.mjs'
import {hash} from './ink-scenes/codec.mjs'
import {Clock} from './playback-fixtures.mjs'
import {transferStage} from './raster-transfer-fixtures.mjs'

const [dir,profile,rate,cycles='2',...extra]=process.argv.slice(2)
const hz=Number(rate),count=Number(cycles)
if(!dir||!turnProfiles.includes(profile)||![44,48].includes(hz)||!Number.isInteger(count)||count<1||count>10||extra.length)
  throw Error('node tools/turn-bench.mjs TURN_BUILD_DIRECTORY r2|stock 44|48 [CYCLES]')
if(!process.threadCpuUsage)throw Error('Requires thread CPU timings')
// Exercise the same present() path on both sides to measure the cost
// of enabling half-row support before a slow turn has triggered it.
const fullRows=process.env.TURN_FULL_ROWS==='1'
const control=process.env.TURN_CONTROL
const jog=dir=>readFileSync(join(dir,profile+'-jog.wasm'))
const files=[control?jog(control):eyeSlice(profile).kernel,jog(dir)]
const repeat=process.env.TURN_REPEAT==='1'
if(repeat)assert.equal(hash(files[0]),hash(files[1]),'Expected identical control modules')
else assert.notEqual(hash(files[0]),hash(files[1]),'Expected a different trial module')
const modules=files.map(b=>new WebAssembly.Module(b))
const zoom=hz===44?1.025:.95,samplesPerRound=hz*15,blockSize=8
const us=v=>v.user+v.system
const emit=obj=>console.log(JSON.stringify(obj))
const round=v=>Math.round(v*100)/100
const total=a=>a.reduce((s,n)=>s+n,0)
function stats(a){
  const sorted=a.slice().sort((x,y)=>x-y)
  const q=t=>round(sorted[Math.ceil(t*sorted.length)-1])
  return {mean:round(total(a)/a.length),p50:q(.5),p95:q(.95),p99:q(.99),max:q(1)}
}
emit({profile,hz,zoom,node:process.version,arch:process.arch,cpus:cpus().length,
  modules:files.map(hash),...(fullRows&&{fullRows}),...(repeat&&{repeat}),load:loadavg(),flags:process.execArgv,blockSize,count,
  units:'us',canvas:'synchronous simulated',clock:'virtual',warmup:40,deviceCpu:null,layerFps:null})

function open(module,moving){
  const host=new Clock(),ctx=transferStage(false),w=new WebAssembly.Instance(module).exports
  const row={host,ctx,submits:0,turn:moving?24*Math.PI/180:0}
  // Only moving, uncached submissions may use the dedicated entry.
  const exports=moving&&!fullRows&&w.turn?{...w,present:w.turn}:w
  row.player=createEyePlayback(ctx,exports,{host,hz,zoom,yaw:Math.PI/2,turn:row.turn,
    onSubmit(frame,result){
      row.submits++
      row.elapsed=frame.elapsedMs
      row.pose=frame.row
      row.yaw=frame.yaw
      row.hit=!!result.hit
    }})
  return row
}
function oneBlock(actor,n,results){
  const {host,player}=actor
  const processBefore=process.cpuUsage()
  for(let i=0;i<n;i++){
    const before=process.threadCpuUsage(),time=performance.now()
    if(actor.submits)host.wake()
    else player.play(6)
    const wall=(performance.now()-time)*1000,cpu=us(process.threadCpuUsage(before))
    results.wall.push(wall)
    results.thread.push(cpu)
    results.trace.push([actor.elapsed,actor.pose,actor.yaw,actor.hit])
  }
  results.process+=us(process.cpuUsage(processBefore))
}
function measure(actors,scene,iteration,n){
  const samples=actors.map(()=>({wall:[],thread:[],trace:[],process:0}))
  const flushes=actors.map(a=>a.ctx.traffic.flushes)
  const submits=actors.map(a=>a.submits)
  for(let i=0;i<n;i+=blockSize){
    const order=(iteration+Math.floor(i/blockSize))%2?[1,0]:[0,1]
    for(const j of order)oneBlock(actors[j],Math.min(n-i,blockSize),samples[j])
  }
  assert.deepEqual(samples[0].trace,samples[1].trace)
  for(const [elapsed,pose,yaw] of samples[0].trace){
    assert.equal(pose,Math.floor(elapsed*60/1000+1e-6)%150)
    assert.equal(yaw,Math.PI/2+elapsed*actors[0].turn/1000)
  }
  for(const [j,a] of actors.entries()){
    assert.equal(a.ctx.traffic.flushes-flushes[j],n)
    assert.equal(a.submits-submits[j],n)
    assert.equal(a.player.stats().errors,0)
    assert.equal(a.player.hz,hz)
  }
  assert.equal(actors[0].player.cacheBytes,actors[1].player.cacheBytes)
  const hits=samples[0].trace.filter(x=>x[3]).length
  if(scene==='turn'||profile==='stock')assert.equal(hits,0)
  else if(scene==='fixed')assert.equal(hits,n)
  const records=samples.map(s=>({wall:stats(s.wall),thread:stats(s.thread),process:round(s.process/n)}))
  const delta=fn=>round(100*(fn(records[1])/fn(records[0])-1))
  const change={thread:delta(r=>r.thread.mean),process:delta(r=>r.process),wall:delta(r=>r.wall.mean),
    threadP95:delta(r=>r.thread.p95),threadP99:delta(r=>r.thread.p99)}
  emit({profile,hz,scene,iteration,n,hits,load:loadavg(),records,percent:change,
    trace:hash(JSON.stringify(samples[0].trace)),cacheBytes:actors.map(a=>a.player.cacheBytes)})
}
for(const moving of [true,false]){
  const actors=modules.map(m=>open(m,moving))
  try{
    if(moving){
      measure(actors,'warmup',0,40)
      for(let i=0;i<count;i++)measure(actors,'turn',i,samplesPerRound)
    }else{
      // Separate initial admission from steady side running. Advance every
      // timer through the first 10 seconds, including all cold samples.
      measure(actors,'fixed-first',0,2*hz)
      measure(actors,'fixed-admission',1,8*hz)
      for(let i=0;i<count;i++)measure(actors,'fixed',i,hz*4)
    }
  }finally{
    for(const {player,host} of actors){
      player.dispose()
      assert(!host.timer&&!host.raf)
    }
  }
}
