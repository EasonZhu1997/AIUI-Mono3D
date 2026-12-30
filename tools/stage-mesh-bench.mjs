// One process, offline, fresh owner per run. Use --smoke only for wiring.
// The existing horse, raster reuse and playback benchmarks keep their own
// inputs. Here all three measurements use the same new public adapters.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {loadavg} from 'node:os'
import {createMeshStage,createMeshBatch} from '../lib/stage-mesh.js'
import {createVariantStage} from '../lib/stage-variants.js'
import {createQualityEye,qualityKernels} from '../lib/quality-eye.js'
import {loadMono3D,workBytes,pixelBytes} from '../lib/mono3d.js'
import {createPlayback} from '../lib/playback.js'
import {Misa360} from '../examples/characters/misa-360/misa.js'
import {groups} from '../examples/characters/misa-eye-v3/model.mjs'
import {trainingPair} from '../examples/stage-mesh/scene.js'
import {eyeWorldPoses} from './character-lod-preview.mjs'
import {Clock} from './playback-fixtures.mjs'
import {transferStage,depth,view} from './raster-transfer-fixtures.mjs'
import {report,median} from './bench-report.mjs'

const [family,flag,...extra]=process.argv.slice(2),smoke=flag==='--smoke'
if(!global.gc||!['mesh','variants','bands','bands-warm'].includes(family)||flag&&!smoke||extra.length)
  throw Error('node --expose-gc tools/stage-mesh-bench.mjs mesh|variants|bands|bands-warm [--smoke]')
const mesh=family==='mesh',bands=family.startsWith('bands')
const tiers=mesh?['1x','2x']:bands?['r2','b']:['stock360','stockEye','r2','b']
const methods=mesh?['single','separate','batch']:!bands?['original','cold','warm']:
  family==='bands'?['original','cold','band']:['original','warm','band-warm']
const orders=[[0,1,2],[2,1,0],[1,2,0],[0,2,1],[2,0,1],[1,0,2]]
const frames=smoke?4:192,pairs=smoke?1:6,hz=40
const read=p=>readFileSync(new URL('../examples/characters/'+p,import.meta.url))
const code=mesh?new WebAssembly.Module(readFileSync(new URL('../assets/mono3d.wasm',import.meta.url))):null
const motion=i=>{const b=eyeWorldPoses(i);return new Float32Array(b.buffer,b.byteOffset,b.length/4)}
const hello=mesh&&motion(0),jog=mesh&&motion(900)
const arena={start:4096,end:65536}
const now=()=>performance.now()
function distribution(data){
  const a=[...data].sort((x,y)=>x-y)
  return {n:a.length,p50:median(a),p95:a[Math.ceil(.95*a.length)-1]}
}
function memory(){
  const {heapUsed,rss,external,arrayBuffers}=process.memoryUsage()
  return {heapUsed,rss,external,arrayBuffers}
}
function timer(){
  const cpu=process.cpuUsage(),start=now()
  return ()=>{
    const elapsedMs=now()-start,{user,system}=process.cpuUsage(cpu)
    return {elapsedMs,cpuMs:(user+system)/1000}
  }
}
function spec(tier){
  return {character:tier==='stock360'?'360':'eye-v3',kernel:tier.startsWith('stock')?'stock':tier,
    id:6,yaw:Math.PI/2,pitch:0,zoom:1.025}
}

async function meshInput(tier,method){
  const scale=parseInt(tier),scratch=arena.end,out=scratch+workBytes(scale)
  const pages=Math.ceil((out+pixelBytes)/65536)
  const renderer=await loadMono3D(code,new WebAssembly.Memory({initial:pages,maximum:pages}),scratch,out)
  // Optional 2x box clear (MONO3D_BOX=1). The default measurement is unchanged.
  if(process.env.MONO3D_BOX==='1')renderer.boxClear(true,65535)
  const scene=trainingPair(groups,hello,jog,{actors:method==='single'?1:2,distance:.17})
  return {...scene,renderer,scale,...arena,batch:method==='batch'}
}

async function openMesh(tier,method,verify){
  const host=new Clock(),ctx=transferStage(verify)
  const opts=await meshInput(tier,method),{renderer,scale}=opts
  const calls={begin:0,draw:0,finish:0}
  if(verify)for(const key of Object.keys(calls)){
    const fn=renderer[key].bind(renderer)
    renderer[key]=(...args)=>{calls[key]++;return fn(...args)}
  }
  const stage=createMeshStage(ctx,opts)
  const player=createPlayback({host,hz,continuous:true,draw:stage.draw})
  return {player,host,ctx,calls,info:stage.stats,
    start(){player.play({count:150,fps:60})},
    plane:()=>Buffer.from(renderer.memory.buffer,renderer.scratch,scale===2?workBytes(2):pixelBytes),
    dispose(){player.dispose();stage.dispose()}}
}

function openEye(tier,method,verify){
  const host=new Clock(),ctx=transferStage(verify),input=spec(tier)
  const {character,kernel,id,...camera}=input
  let actor,row,store
  if(verify&&method==='original'){
    store=qualityKernels(read,{capacity:1})
    const open=store.open.bind(store)
    store.open=(...args)=>actor=open(...args)
  }
  const original=method==='original'
  const onSubmit=verify?f=>{row=f.row}:undefined
  const player=original?createQualityEye(ctx,{host,profile:{character,kernel,hz},view:camera,
    ownsSurface:true,onSubmit,...store?{kernels:store}:{read}}):
    createVariantStage(ctx,{read,playback:{host,hz},warmMs:16,firstFrameMs:25,onSubmit,
      surface:method.startsWith('band')?{exclusive:true,retained:true}:undefined})
  const copy=verify&&!original?new Uint32Array(480*352):null
  return {player,host,ctx,
    info:()=>original?player.stats().quality:player.stats().variants,
    row:()=>row,
    prepare(){if(method.endsWith('warm'))player.prepare([input])},
    start(){assert(player.play(original?id:input))},
    plane(){
      if(original)return depth(actor)
      assert(player.copyDepth(copy))
      return view(copy)
    },
    dispose(){player.dispose();store?.dispose()}}
}
const open=mesh?openMesh:openEye

// Exact complete color and inverse depth (plus 2x intensity), outside
// measurements. Verify the old upload path using a copying native sink.
async function verify(tier){
  const owners=[]
  const hash=createHash('sha256')
  const reference=mesh?null:new Misa360(qualityKernels(read).open({...spec(tier),kernel:'stock'}))
  try{
    for(const method of methods){
      const p=await open(tier,method,true)
      owners.push(p)
      p.prepare?.()
      assert.equal(p.ctx.traffic.puts,0)
      p.start()
    }
    for(let i=0;i<frames;i++){
      const row=Math.floor(i*1.5)%150
      for(const p of owners){
        if(i)p.host.wake(i*25)
        assert.equal(p.ctx.traffic.flushes,i+1)
        if(mesh)assert(p.info().rows.every(r=>r===row))
        else assert.equal(p.row(),row)
      }
      const truth=owners[mesh?1:0],rgba=view(truth.ctx.pixels),samples=truth.plane()
      assert(rgba.some(Boolean))
      if(reference){
        assert(view(reference.frame(6,row/60,Math.PI/2,0,1.025)).equals(rgba))
        assert(depth(reference.wasm).equals(samples))
      }
      for(const p of owners.slice(mesh?2:1)){
        assert(view(p.ctx.pixels).equals(rgba),'color at '+i)
        assert(p.plane().equals(samples),'samples at '+i)
      }
      hash.update(rgba).update(samples)
    }
    if(mesh)for(const [i,p] of owners.entries())
      assert.deepEqual(p.calls,{begin:frames,draw:i===1?2*frames:frames,finish:frames})
    if(bands)for(const [i,p] of owners.entries()){
      const {puts,putBytes,setBytes,clears}=p.ctx.traffic
      assert.equal(puts,frames)
      assert.equal(putBytes,(i===1?480:192)*352*4*frames)
      assert.equal(setBytes,putBytes)
      assert.equal(clears,i===1?0:1)
      if(i)assert.equal(p.info().putBytes,putBytes)
    }
    return {frames,sha256:hash.digest('hex'),traffic:owners.map(p=>p.ctx.traffic),
      calls:owners.map(p=>p.calls??{renderOrPresent:p.player.stats().draws})}
  }finally{for(const p of owners)p.dispose()}
}

// Follow bench.mjs' 12 warm-ups, 72 timed samples and three rounds.
// Include the skin, draw and resolve of a world mesh, or each direct
// variant's raw render. There is no image creation, upload or scheduler.
async function native(tier){
  const sources=[]
  if(mesh)for(const method of methods){
    const opts=await meshInput(tier,method),{layers,camera,renderer,scale}=opts
    const group=createMeshBatch(renderer,layers.map(({mesh,material})=>({mesh,material})),opts)
    const poses=[]
    const paint=pass=>group.draw(camera.matrix,camera.focal,pass,poses)
    sources.push({method,draw(row){
      for(let i=0;i<layers.length;i++)poses[i]=layers[i].track.sample(row)
      renderer.renderPose(null,null,null,paint,{scale})
    },dispose:group.dispose})
  }
  else{
    const w=qualityKernels(read).open(spec(tier)),actor=new Misa360(w)
    sources.push({method:'render',draw:row=>actor.raster(900+row,Math.PI/2,0,1.025)})
    if(w.present)sources.push({method:'present',draw:row=>w.present(900+row,Math.cos(Math.PI/2),1,1,0,1.025,false)})
  }
  try{
    const results=sources.map(({method})=>({method,rounds:[]}))
    for(let round=0;round<(smoke?1:3);round++){
      const times=sources.map(()=>[])
      for(let i=smoke?-1:-12;i<(smoke?3:72);i++){
        const row=((i+12)*4)%150
        for(let j=0;j<sources.length;j++){
          const k=(j+i+12+round)%sources.length
          const at=now()
          sources[k].draw(row)
          const dt=now()-at
          if(i>=0)times[k].push(dt)
        }
      }
      for(const [i,data] of times.entries())results[i].rounds.push({times:data,...distribution(data)})
    }
    for(const result of results)result.p95Ms=median(result.rounds.map(r=>r.p95))
    return results
  }finally{for(const src of sources)src.dispose?.()}
}

async function measure(tier,method){
  global.gc()
  const before=memory(),setup=timer(),p=await open(tier,method,false)
  try{
    p.prepare?.()
    const prepare=setup(),start=timer()
    p.start()
    const first=start(),times=[],run=timer()
    for(let i=1;i<frames;i++){
      const at=now()
      p.host.wake(i*25)
      times.push(now()-at)
    }
    const playback=run(),after=memory(),s=p.player.stats()
    assert.equal(s.errors,0,s.lastError?.stack)
    assert.equal(s.submissions,frames)
    return {prepare,first,playback,times,before,after,info:p.info(),submissions:s.submissions}
  }finally{
    p.dispose()
    assert(!p.host.timer&&!p.host.raf)
  }
}
function summarize(runs){
  const dist=f=>distribution(runs.map(f))
  return {firstMs:dist(r=>r.first.elapsedMs),setupMs:dist(r=>r.prepare.elapsedMs),
    totalFirstMs:dist(r=>r.prepare.elapsedMs+r.first.elapsedMs),firstCpuMs:dist(r=>r.first.cpuMs),
    continuousMs:distribution(runs.flatMap(r=>r.times)),
    cpuMsPerFrame:dist(r=>r.playback.cpuMs/(frames-1)),
    memoryDelta:Object.fromEntries(Object.keys(runs[0].before).map(k=>[k,dist(r=>r.after[k]-r.before[k])]))}
}
const results=[]
for(const tier of tiers){
  const load=[loadavg()],check=await verify(tier),direct=await native(tier)
  const series=methods.map(method=>({method,runs:[]}))
  for(const order of orders.slice(0,pairs)){
    for(const i of order)series[i].runs.push(await measure(tier,methods[i]))
    load.push(loadavg())
  }
  for(const s of series)s.summary=summarize(s.runs)
  results.push({tier,check,direct,series,load})
}
console.log(JSON.stringify(report('stage-'+family,{width:480,height:352,hz,frames,pairs,
  smoke,methods,orders:orders.slice(0,pairs),results})))
