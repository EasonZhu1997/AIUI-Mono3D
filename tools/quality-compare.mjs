// Local companion to bench.mjs, reuse-bench and playback-bench. One group
// per invocation. The original commands have fixed assets and no tier flag.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {createQualityStage,qualityProfile} from '../lib/quality.js'
import {qualityKernels,createQualityEye} from '../lib/quality-eye.js'
import {loadCharacter} from '../lib/character.js'
import {PlaybackMetrics} from '../lib/playback-metrics.js'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'
import {gymTracks} from '../examples/characters/misa-gym/tracks.js'
import {Misa360} from '../examples/characters/misa-360/misa.js'
import {eyeLayout} from '../examples/characters/misa-360/direct.js'
import {Clock,plane} from './playback-fixtures.mjs'
import {report,median} from './bench-report.mjs'

const nativePairs={gym:['gym1','gym2'],stock:['stock360','stockEye'],r2:['r2','r2Cache'],b:['b','bCache']}
const tiers=Object.values(nativePairs).flat()
const cacheBytes=16*1024*1024,read=path=>readFileSync(new URL('../examples/characters/'+path,import.meta.url))
const now=()=>performance.now(),bytes=v=>Buffer.from(v.buffer,v.byteOffset,v.byteLength)
const jog={asset:'original',clip:'jog'}
const fixed={matrix:[1,0,0,0,0,1,0,0,0,0,1,0],yaw:0}
const gymLayers=[{...jog,transform:{x:136}},{asset:'boxing',clip:'boxing'},{...jog,transform:{x:344}}]
const isGym=id=>nativePairs.gym.includes(id)
function profile(id,hz=40,warm=false){
  assert(tiers.includes(id),'unknown tier')
  const character=isGym(id)?'gym':id==='stock360'?'360':'eye-v3'
  const kernel=id.startsWith('r2')?'r2':id.startsWith('b')?'b':'stock'
  return qualityProfile({character,kernel,hz,warm,scale:id==='gym2'?2:1,
    cacheBytes:id.endsWith('Cache')?cacheBytes:0})
}
export function matrix(){
  return tiers.map(id=>{
    const native=Object.keys(nativePairs).find(key=>nativePairs[key].includes(id))
    const reuse=native==='stock'?null:isGym(id)?id:native
    return {id,profile:profile(id),native,reuse,playback:id,wall:id,
      nativePath:isGym(id)?'actor.frame':native==='stock'?'render':'present('+!!profile(id).cacheBytes+')',
      reusePath:!reuse?null:isGym(id)?'same-frame A/B/A':'RasterCache off/on'}
  })
}
function distribution(times){
  if(!times.length)return null
  const list=times.slice().sort((a,b)=>a-b)
  return {n:list.length,median:median(list),p50:list[Math.ceil(list.length*.5)-1],p95:list[Math.ceil(list.length*.95)-1]}
}
function startCPU(){
  const processStart=process.cpuUsage(),thread=process.threadCpuUsage?.(),start=now()
  return ()=>{
    const wallMs=now()-start
    return {wallMs,processUs:process.cpuUsage(processStart),threadUs:thread?process.threadCpuUsage(thread):null}
  }
}

function gymInput(id){
  const {files,meta}=gymAssets(undefined,profile(id).scale)
  const original=meta.cast.find(d=>d.id==='original')
  // A separate instance of the exact same registered mesh is the control.
  return {meta:{...meta,cast:[original,meta.cast.find(d=>d.id==='boxing'),{...original,id:'peer'}]},
    read:key=>files[key==='peer'?'original':key]}
}
async function renderer(id,assets){
  if(isGym(id)){
    const {meta,read}=assets,actor=await loadCharacter(meta.cast[0],read('original'))
    const tracks=gymTracks(meta,read),sample=await tracks.select(meta.tracks.find(t=>t.id==='jog'))
    return {draw:row=>actor.frame(sample(row),fixed),close(){actor.dispose();return tracks.dispose()}}
  }
  const store=qualityKernels(read),tier=profile(id),w=store.open(tier)
  assert.equal(!!w.present,tier.kernel!=='stock')
  w.init()
  // The live direct writer calls present(false). The eligible cache miss
  // requests packed output via present(true). No cache lookup in this test.
  const draw=w.present?row=>w.present(900+row,1,0,1,0,1.025,!!tier.cacheBytes):
    row=>w.render(900+row,1,0,1,0,1.025,480,352)
  const pixels=new Uint8Array(w.memory.buffer,eyeLayout.rgba,480*352*4)
  return {draw(row){draw(row);return pixels},close:()=>store.dispose()}
}

// Same three rounds, 12 untimed frames, 72 measurements and alternating
// order as bench.mjs. One fixed frontal Jog view, no horse or canvas.
async function native(group){
  assert(Object.hasOwn(nativePairs,group),'native gym|stock|r2|b')
  const ids=nativePairs[group],renderers=[],runs=[]
  try{
    for(const id of ids)renderers.push(await renderer(id,isGym(id)?gymInput(id):null))
    for(let round=0;round<3;round++){
      const samples=[[],[]]
      for(let i=-12;i<72;i++){
        const row=((i+12)*4)%150
        for(const j of i%2===0?[0,1]:[1,0]){
          const start=now(),pixels=renderers[j].draw(row),elapsed=now()-start
          if(i>=0)samples[j].push(elapsed)
          if(i===-12)assert(pixels.some(Boolean),'empty native plane')
        }
      }
      runs.push(samples.map((ms,i)=>({id:ids[i],ms,...distribution(ms)})))
    }
    const score=(i,key)=>median(runs.map(r=>+r[i][key].toFixed(3)))
    return {ids,paths:matrix().filter(t=>ids.includes(t.id)),source:'Jog 60 Hz at 15 samples/s, fixed, no upload',runs,
      summary:ids.map((id,i)=>({id,median_ms:score(i,'p50'),p95_ms:score(i,'p95')}))}
  }finally{for(const r of renderers)await r.close()}
}

const turn=Math.PI*24/180
const playbackScenes=[
  {name:'switch',source:[{id:0,yaw:0,durationMs:6000},{id:6,yaw:Math.PI/2,durationMs:6000}],span:32000,zoom:1.025},
  {name:'turn',source:6,span:6000,zoom:1.025,turn},
  {name:'original',source:0,span:6000,zoom:.95,turn}]
function reuseScene(name,ids,rows=[],turn=0){
  const source=ids.map((id,i)=>({id,offsetMs:(rows[i]??0)*1000/60,durationMs:400}))
  return {name,source,span:9600,zoom:1.025,turn}
}
const reuseScenes=[reuseScene('two clips',[0,1]),reuseScene('three clips',[0,1,2]),
  reuseScene('different rows',[0,1,0,2],[0,0,45,0]),reuseScene('preheat',[0,1,0,2],[110,0,45,0]),
  reuseScene('orbit',[0,1],[],.4)]
function settings(mode,id){
  if(mode==='playback'){
    assert(tiers.includes(id),'playback requires a tier')
    return {ids:[id],hz:44,scenes:isGym(id)?[{name:'jog',span:6000}]:playbackScenes}
  }
  assert(mode==='reuse'&&['r2','b','gym1','gym2'].includes(id),'reuse r2|b|gym1|gym2')
  if(isGym(id))return {ids:[id,id],hz:40,scenes:[{name:'layers',span:9600}]}
  return {ids:nativePairs[id],hz:40,scenes:reuseScenes}
}

function owner(config,assets,host,ctx,scene,control,submit,kernels){
  const options={profile:config,host}
  if(assets){
    const layers=scene.name==='layers'?(control?[gymLayers[0],gymLayers[1],{...gymLayers[2],asset:'peer'}]:gymLayers):[jog]
    const p=createQualityStage(ctx,{...options,...assets,scene:{layers}})
    return {p,start:()=>p.show()}
  }
  const p=createQualityEye(ctx,{...options,...(kernels?{kernels}:{read}),ownsSurface:true,onSubmit:submit,
    view:{zoom:scene.zoom,turn:scene.turn??0}})
  return {p,start:()=>p.play(scene.source)}
}

function verifyEye(scene,at,frame,stock,active,ctx){
  const list=Array.isArray(scene.source),span=list?scene.source[0].durationMs:Infinity
  const clip=list?scene.source[Math.floor(at/span)%scene.source.length]:{id:scene.source}
  const seconds=(at%span+(clip.offsetMs??0))/1000,yaw=clip.yaw??at*(scene.turn??0)/1000
  const args=[clip.id,seconds,yaw,0,scene.zoom]
  assert.equal(frame.yaw,yaw)
  assert.equal(frame.clip.id*150+frame.row,stock.sample(...args))
  const expected=bytes(stock.frame(...args))
  assert(bytes(ctx.bytes).equals(expected),scene.name+' screen at '+at)
  assert.notEqual(active.memory,stock.wasm.memory)
  for(const address of [eyeLayout.rgba,eyeLayout.depth]){
    const plane=w=>Buffer.from(w.memory.buffer,address,480*352*4)
    assert(plane(active).equals(plane(stock.wasm)),scene.name+' native plane '+address+' at '+at)
  }
}

// Every tier goes through its actual public owner and copying upload sink.
// Hashing, stock comparison, pose metrics and schedule capture are untimed.
async function pass(mode,id,scene,assets,control,verify,limit=Infinity){
  const ctx=plane(),host=new Clock(),marks=[],hashes=[],samples=[],metrics=verify?new PlaybackMetrics():null
  const config=profile(id,mode==='reuse'?40:44,mode==='reuse'&&!assets)
  const ref=verify&&!assets?qualityKernels(read):null
  const stock=ref?new Misa360(ref.open(profile(id==='stock360'?id:'stockEye'))):null
  let active,frame,details
  if(ref){
    const open=ref.open
    ref.open=(...args)=>active=open(...args)
  }
  const {p,start}=owner(config,assets,host,ctx,scene,control,(f,d)=>{frame=f;details=d},ref)
  try{
    const cpu=verify?null:startCPU()
    let before=0,begin=verify?0:now(),firstMs
    assert(await start())
    for(;;){
      if(ctx.flushes!==before){
        assert.equal(ctx.flushes,++before)
        const at=host.now(),hit=details?.hit
        if(verify){
          if(stock){
            const {clip,row,yaw}=frame
            verifyEye(scene,at,frame,stock,active,ctx)
            marks.push([at,clip.id,row,yaw,hit])
          }else{
            const layers=p.stats().layers
            for(const layer of layers){
              const t=assets.meta.tracks.find(track=>track.id===layer.clip)
              assert.equal(layer.row,Math.floor(at*t.fps/1000+1e-6)%t.frames)
            }
            marks.push([at,...layers.map(l=>l.row)])
          }
          hashes.push(createHash('sha256').update(bytes(ctx.bytes)).digest('hex'))
          metrics.submit(at,details?.poseKey,{hit})
        }else{
          const ms=now()-begin
          if(!samples.length)firstMs=ms
          samples.push({at,ms,hit})
        }
      }
      if(before>=limit)break
      assert(host.timer,'unexpected stop')
      if(mode==='reuse'?host.timer.at>=scene.span:host.timer.at>scene.span)break
      if(!verify)begin=now()
      host.wake()
    }
    const cost=cpu?.()
    if(mode==='playback'&&!Number.isFinite(limit))host.nowMs=scene.span
    const s=p.stats()
    assert.equal(s.errors,0)
    assert.equal(s.submissions,before)
    assert((s.cache?.peak??0)<=config.cacheBytes)
    if(scene.turn)assert.equal(s.cache?.hits??0,0)
    if(scene.name==='layers')assert.equal(s.renderCalls,before*(control?3:2))
    const data={id,profile:config,control,submissions:before,renderCalls:s.renderCalls,
      cache:s.cache,quality:s.quality,skipped:s.skipped,unchanged:s.unchanged}
    if(verify){
      const fixed=metrics.report(Number.isFinite(limit)?host.now():scene.span)
      fixed.p95DrawMs=fixed.inputToFirstMs=null
      return {...data,frameSha256:hashes,marks,fixed,stockPlanesChecked:stock?before:null}
    }
    // For these fixed reuse lists, cache queries form a prefix before
    // the heuristic can decline. Exclude the first play from this split.
    const queries=(s.cache?.hits??0)+(s.cache?.misses??0)
    const split=asked=>mode==='reuse'&&config.cacheBytes?distribution(samples.flatMap((x,i)=>
      i&&x.hit!==true&&(i<queries)===asked?[x.ms]:[])):null
    return {...data,cost,firstMs,samples,foregroundMs:distribution(samples.slice(1).map(x=>x.ms)),
      queriedMissMs:split(true),bypassMs:split(false),
      hitMs:distribution(samples.filter(x=>x.hit).map(x=>x.ms)),
      missMs:distribution(samples.filter(x=>x.hit===false).map(x=>x.ms))}
  }finally{
    await p.dispose()
    ref?.dispose()
    assert(!host.timer&&!host.raf)
  }
}

async function compare(mode,key,limit=Infinity){
  const {ids,hz,scenes}=settings(mode,key)
  const assets=isGym(key)?gymInput(key):null,results=[]
  for(const scene of scenes){
    const verified=[],runs=[]
    for(const [i,id] of ids.entries()){
      const row=await pass(mode,id,scene,assets,i===0,true,limit)
      if(i){
        assert.deepEqual(row.frameSha256,verified[0].frameSha256)
        const inputs=r=>r.marks.map(x=>x.slice(0,4))
        assert.deepEqual(inputs(row),inputs(verified[0]))
      }
      verified.push(row)
    }
    if(!Number.isFinite(limit)){
      for(let round=0;round<6;round++){
        const group=[]
        for(const i of ids.length===1?[0]:round%2===0?[1,0]:[0,1]){
          const run=await pass(mode,ids[i],scene,assets,i===0,false)
          assert.deepEqual(run.samples.map(s=>s.at),verified[i].marks.map(m=>m[0]))
          group.push(run)
        }
        runs.push(group)
      }
    }
    const deltas=ids.length===2?runs.map(pair=>{
      const ms=control=>pair.find(r=>r.control===control).cost.wallMs
      return 100*(ms(false)/ms(true)-1)
    }):[]
    results.push({scene,verified,runs,wallDeltaPercent:deltas,medianPercent:deltas.length?median(deltas):null})
    if(Number.isFinite(limit))break
  }
  return {mode,ids,hz,results}
}

async function wall(id){
  const config=profile(id,44),assets=isGym(id)?gymInput(id):null,ctx=plane()
  const host={now,setTimeout,clearTimeout},times=[],metrics=new PlaybackMetrics()
  const screenFlush=ctx.flush
  ctx.flush=()=>{times.push(now());screenFlush.call(ctx)}
  const cpu=startCPU(),at=now()
  const {p,start}=owner(config,assets,host,ctx,{name:'wall',source:0,zoom:1.025},false)
  try{
    assert(await start())
    await new Promise(resolve=>setTimeout(resolve,5200))
    const end=now(),cost=cpu(),s=p.stats()
    assert.equal(s.errors,0)
    assert.equal(s.submissions,times.length)
    metrics.input(at)
    for(const t of times)metrics.submit(t)
    return {id,config,source:assets?jog:0,cost,quality:s.quality,flushMs:times.map(t=>t-at),stats:metrics.report(end)}
  }finally{await p.dispose()}
}

// Two frames, no performance loop. A fixture, never a benchmark record.
export async function probe(mode,id){
  if(mode!=='native')return compare(mode,id,2)
  const r=await renderer(id,isGym(id)?gymInput(id):null)
  try{
    const pixels=r.draw(0)
    assert(pixels.some(Boolean))
    return createHash('sha256').update(bytes(pixels)).digest('hex')
  }finally{await r.close()}
}

const entryURL=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(import.meta.main??(entryURL&&(entryURL===import.meta.url||import.meta.resolve(entryURL)===import.meta.url))){
  const [mode,id,...rest]=process.argv.slice(2)
  assert(!rest.length&&['matrix','native','reuse','playback','wall'].includes(mode),'matrix | native | reuse | playback | wall')
  const result=mode==='matrix'?{tiers:matrix()}:mode==='native'?await native(id):
    mode==='wall'?await wall(id):await compare(mode,id)
  console.log(JSON.stringify(report('quality-'+mode,{width:480,height:352,deviceCPU:null,layer:null,...result}),null,2))
}
