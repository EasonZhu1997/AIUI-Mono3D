// node --expose-gc tools/raster-adaptive-bench.mjs <trusted baseline> [even rounds] [r2|b]
// Each JSONL timing includes the first 96 and all 384 complete callbacks,
// including work after onSubmit. Foreground samples end at onSubmit. A
// separate pass checks the stock planes and counts logical byte transfers.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {loadavg} from 'node:os'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {Misa360} from '../examples/characters/misa-360/misa.js'
import {Clock} from './playback-fixtures.mjs'
import {color,depth,planeBytes,transferStage,view} from './raster-transfer-fixtures.mjs'

const [base,n='10',name='r2']=process.argv.slice(2),rounds=Number(n)
if(!base||!Number.isSafeInteger(rounds)||rounds<0||rounds%2||!['r2','b'].includes(name))
  throw Error('Expected a baseline, even round count and r2 or b')
const roots=[pathToFileURL(resolve(base)+'/'),new URL('../',import.meta.url)]
const stage='examples/characters/misa-eye-v3/'
const versions=await Promise.all(roots.map(async root=>({
  create:(await import(new URL(stage+'playback.js',root))).createEyePlayback,
  Cache:(await import(new URL('lib/raster-cache.js',root))).RasterCache
})))
function moduleFor(file){
  const [a,b]=roots.map(root=>readFileSync(new URL(stage+file+'.wasm',root)))
  assert(a.equals(b),'Wasm inputs differ')
  return new WebAssembly.Module(a)
}
const stock=moduleFor('misa-eye-v3'),kernel=moduleFor(name)
const instance=module=>new WebAssembly.Instance(module).exports
const ref=new Misa360(instance(stock))
const modes={off:[0,false],legacy:[0,true],currentOff:[1,false],currentLegacy:[1,true],adaptive:[1,{adaptive:true}]}
const playlist=(ids,rows=[])=>ids.map((id,i)=>({id,durationMs:400,offsetMs:(rows[i]??0)*1000/60}))
const hot=playlist([0,1]),low=playlist([0,1,0,2],[0,0,45,0])
const scenes={hot,three:playlist([0,1,2]),low,warm:playlist([0,1,0,2],[110,0,45,0]),orbit:hot,
  recovery:[...low,...low,...low,...hot,...hot,...hot,...hot,...hot,...hot]}
const emit=data=>console.log(JSON.stringify(data))

// Instrument the baseline and candidate identically. No patches in timed
// passes. A native color save is already included in savedBytes.
function instrument(Cache,w){
  const mem=w.memory.buffer,box=new Int32Array(mem,74000,4)
  const events={renders:0,packedBytes:0,queries:0,warmQueries:0,saves:0,keyBytes:0,savedBytes:0,
    stagedBytes:0,restores:0,restoredBytes:0,clearedBytes:0}
  const wasm={...w,present(...args){
    const p=w.present(...args)
    events.renders++
    assert(p===0||p===74000||p===2540000)
    events.packedBytes+=p===74000?4*box[2]*box[3]:p===2540000?4*192*352:0
    return p
  }}
  const proto=Cache.prototype,{draw,warm,save,find}=proto,{fill}=Uint32Array.prototype
  let speculative=false
  Uint32Array.prototype.fill=function(v,start=0,end=this.length){
    if(this.buffer===mem&&this.byteLength===planeBytes)events.clearedBytes+=4*(end-start)
    return fill.call(this,v,start,end)
  }
  proto.find=function(...args){
    if(speculative)events.warmQueries++
    else events.queries++
    return find.apply(this,args)
  }
  proto.save=function(...args){
    const entry=save.apply(this,args)
    events.keyBytes+=args[3].byteLength
    if(entry){
      events.saves++
      events.savedBytes+=2*entry.rgba.byteLength
      if(args[5]&&args[5]===args[4].packedRect)events.stagedBytes+=2*entry.rgba.byteLength
    }
    return entry
  }
  const restore=entry=>{
    events.restores++
    events.restoredBytes+=2*entry.rgba.byteLength
  }
  proto.draw=function(...args){
    const result=draw.apply(this,args)
    if(result.hit&&!result.unchanged)restore(this.front)
    return result
  }
  proto.warm=function(...args){
    const front=this.front
    speculative=true
    try{
      const ok=warm.apply(this,args)
      if(ok)restore(front)
      return ok
    }finally{speculative=false}
  }
  return {wasm,events,undo(){
    Uint32Array.prototype.fill=fill
    Object.assign(proto,{draw,warm,save,find})
  }}
}
function traffic(p,ctx,events){
  const {hits=0,misses=0,warmed=0,warmHits=0,carried=0,peak=0,bytes=0,nativeSavedBytes=0,
    bypassed,backoffs,retries,warmSkips}=p.cacheStats??{}
  for(const key of Object.keys(events)){
    if(p.cacheStats?.[key]!=null)assert.equal(p.cacheStats[key],events[key],key)
  }
  const {packedBytes,savedBytes,stagedBytes,keyBytes,restoredBytes,renders,clearedBytes}=events
  const {setBytes,putBytes,fillBytes,clearBytes}=ctx.traffic
  const copyBytes=packedBytes+savedBytes+stagedBytes+keyBytes+restoredBytes+setBytes+putBytes
  const zeroBytes=renders*2*planeBytes+clearedBytes+fillBytes+clearBytes
  return {...events,hits,misses,carried,warmed,warmHits,bypassed,backoffs,retries,warmSkips,
    requestHitRate:hits+misses?hits/(hits+misses):null,queryHitRate:events.queries?hits/events.queries:null,
    rasterPeak:peak,rasterBytes:bytes,nativeSavedBytes,...ctx.traffic,copyBytes,zeroBytes,totalBytes:copyBytes+zeroBytes}
}
function start(){
  return {cpu:process.cpuUsage(),thread:process.threadCpuUsage(),time:performance.now()}
}
function elapsed(begin){
  const wallUs=Math.round((performance.now()-begin.time)*1000)
  const t=process.threadCpuUsage(begin.thread),c=process.cpuUsage(begin.cpu)
  return {wallUs,threadUs:t.user+t.system,processUs:c.user+c.system}
}
const inputs={}
function pass(scene,mode,check){
  const [version,reuse]=modes[mode],{Cache,create}=versions[version],list=scenes[scene]
  const turn=scene==='orbit'?.4:0,host=new Clock(),ctx=transferStage(check),w=instance(kernel)
  const trace=check?instrument(Cache,w):null
  const rows=[],foregroundUs=[],hitAt=[]
  let before,frame,first96,full384,player
  try{
    player=create(ctx,trace?.wasm??w,{host,hz:40,zoom:1.025,turn,reuse,warmMs:4,
      onSubmit(f,result){
        foregroundUs.push(Math.round((performance.now()-before)*1000))
        if(result.hit)hitAt.push(rows.length)
        rows.push(150*f.clip.id+f.row)
        frame=f
      }})
    if(!check)global.gc?.()
    const begin=start()
    for(let i=0;i<384;i++){
      frame=null
      before=performance.now()
      if(i===0)player.play(list)
      else host.wake()
      if(i===95)first96=check?traffic(player,ctx,trace.events):elapsed(begin)
      if(!check)continue
      assert(frame,player.stats().lastError?.stack)
      const k=Math.floor(i/16)%list.length,clip=list[k],row=Math.round(clip.offsetMs*.06)+Math.floor(i%16*1.5)
      assert.deepEqual([frame.elapsedMs,frame.serial,frame.clip.id,frame.row,frame.yaw,frame.pitch,frame.zoom],
        [25*i,Math.floor(i/16),clip.id,row,25*i*turn/1000,0,1.025])
      const expected=view(ref.frame(clip.id,row/60,frame.yaw,0,1.025))
      assert(view(ctx.pixels).equals(expected),'canvas at '+i)
      assert(color(w).equals(expected),'color at '+i)
      assert(depth(w).equals(depth(ref.wasm)),'depth at '+i)
    }
    full384=check?traffic(player,ctx,trace.events):elapsed(begin)
    const info=player.stats(),s=player.cacheStats
    assert.equal(info.errors,0,info.lastError?.stack)
    assert.equal(host.timer.at,9600)
    assert.deepEqual([info.submissions,info.skipped,info.unchanged,ctx.traffic.flushes],[384,0,0,384])
    if(!inputs[scene])inputs[scene]=rows
    assert.deepEqual(rows,inputs[scene])
    const queries=s?.queries??((s?.hits??0)+(s?.misses??0))
    if(scene==='hot'&&reuse)assert.deepEqual([queries,s.hits],[384,352])
    if(scene==='low'||scene==='warm'){
      const legacy=reuse===true
      assert.equal(queries,legacy?96:0)
      assert.equal(s?.hits??0,legacy&&scene==='warm'?4:0)
    }
    if(scene==='orbit'||scene==='three')assert.equal(queries,0)
    const record={scene,mode,queries,hits:hitAt.length,first96,full384}
    if(!check)return {...record,foregroundUs,hitAt}
    assert.equal(ctx.traffic.puts,384)
    return {...record,rows,rgbaDiff:0,depthDiff:0,sampleDiff:0,resource:player.resourceStats?.()}
  }finally{
    trace?.undo()
    player?.dispose()
    assert(!host.timer&&!host.raf&&!player?.cacheBytes)
  }
}
emit({node:process.version,arch:process.arch,kernel:name,load:loadavg(),gc:!!global.gc,rounds,
  frames:384,hz:40,sourceHz:60,warmMs:4,first96:'inclusive of the work following submission 96'})
for(const scene of Object.keys(scenes))for(const mode of Object.keys(modes))emit({check:true,...pass(scene,mode,true)})
// Rotate the first arm in each pair of rounds. Reverse both arm and scene
// order in the second round, retaining every result including regressions.
for(let i=0;i<rounds;i++){
  const order=Object.keys(scenes),arms=Object.keys(modes)
  arms.push(...arms.splice(0,Math.floor(i/2)%arms.length))
  if(i%2){order.reverse();arms.reverse()}
  for(const scene of order)for(const mode of arms)emit({i,load:loadavg(),...pass(scene,mode,false)})
}
