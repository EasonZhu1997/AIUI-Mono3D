// node [--expose-gc] tools/raster-transfer-bench.mjs <trusted baseline checkout> [even pairs]
// Traffic passes intercept actual native writes. No prototype patches are
// installed during timed passes. Pixel and depth comparisons are outside them.
import assert from 'node:assert/strict'
import {loadavg} from 'node:os'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {Misa360} from '../examples/characters/misa-360/misa.js'
import {Clock} from './playback-fixtures.mjs'
import {view,color,depth,planeBytes,transferStage} from './raster-transfer-fixtures.mjs'

const [, ,base,n='12']=process.argv,pairs=Number(n)
if(!base||!Number.isSafeInteger(pairs)||pairs<0||pairs%2)throw Error('Expected a baseline and even pair count')
const roots=[pathToFileURL(resolve(base)+'/'),new URL('../',import.meta.url)]
const stage='examples/characters/misa-eye-v3/'
const versions=await Promise.all(roots.map(async root=>({
  RasterCache:(await import(new URL('lib/raster-cache.js',root))).RasterCache,
  create:(await import(new URL(stage+'playback.js',root))).createEyePlayback
})))
function kernel(name){
  const [a,b]=roots.map(root=>readFileSync(new URL(stage+name+'.wasm',root)))
  assert(a.equals(b))
  const module=new WebAssembly.Module(a)
  return ()=>new WebAssembly.Instance(module).exports
}
const r2=kernel('r2'),stock=kernel('misa-eye-v3'),ref=new Misa360(stock())
const scenes={
  hot:{},retained:{retained:true},low:{offset:[0,0,45,0]},warm:{offset:[110,0,45,0]}
}
const emit=data=>console.log(JSON.stringify(data))
function quantiles(a){
  if(!a.length)return null
  a.sort((x,y)=>x-y)
  return [.5,.95].map(q=>a[Math.ceil(q*a.length)-1])
}
function pass(index,scene,check){
  const {RasterCache,create}=versions[index],{retained,offset}=scenes[scene]
  const ctx=transferStage(check),host=new Clock(),wasm=r2(),mem=wasm.memory.buffer
  const clips=(offset?[0,1,0,2]:[0,1]).map((id,i)=>({id,durationMs:400,offsetMs:(offset?.[i]??0)*1000/60}))
  const events={renders:0,packed:0,packBytes:0,saves:0,saveBytes:0,stageCopies:0,stageBytes:0,
    restores:0,restoreBytes:0,clearPlanes:0,clearPlaneBytes:0,keys:0,keyBytes:0,
    nativeWrites:0,nativeWriteBytes:0,hitSets:0,hitFullSets:0,hitSetBytes:0,hitPuts:0,hitPutBytes:0}
  const box=new Int32Array(mem,74000,4)
  const kernel=check?{...wasm,present(...args){
    const ptr=wasm.present(...args)
    events.renders++
    if(ptr){
      assert(ptr===74000||ptr===2540000)
      events.packed++
      events.packBytes+=ptr===74000?4*box[2]*box[3]:4*192*352
    }
    return ptr
  }}:wasm
  const proto=RasterCache.prototype,{save,draw,warm}=proto,{set,fill}=Uint32Array.prototype
  function restore(front){
    events.restores++;events.restoreBytes+=2*front.rgba.byteLength
  }
  if(check){
    Uint32Array.prototype.fill=function(v,start=0,end=this.length){
      if(this.buffer===mem&&this.byteLength===planeBytes){
        events.clearPlanes++;events.clearPlaneBytes+=4*(end-start)
      }
      return fill.call(this,v,start,end)
    }
    Uint32Array.prototype.set=function(source,...args){
      if(ctx.native.has(this.buffer)){
        events.nativeWrites++;events.nativeWriteBytes+=source.byteLength
      }
      return set.call(this,source,...args)
    }
    proto.save=function(...args){
      const entry=save.apply(this,args)
      events.keys++;events.keyBytes+=args[3].byteLength
      if(entry){
        events.saves++;events.saveBytes+=2*entry.rgba.byteLength
        if(args[5]===args[4].packedRect&&args[5]){
          // Depth staged in packed scratch, then the original color is restored.
          events.stageCopies+=2;events.stageBytes+=2*entry.rgba.byteLength
        }
      }
      return entry
    }
    proto.draw=function(...args){
      const r=draw.apply(this,args)
      if(r.hit&&!r.unchanged)restore(this.front)
      return r
    }
    proto.warm=function(...args){
      const front=this.front,ok=warm.apply(this,args)
      if(ok)restore(front)
      return ok
    }
  }
  const rows=[],times=[],cpus=[],miss=[],hit=[]
  const tr=ctx.traffic
  let start,c,prevSets=0,prevFull=0,prevBytes=0,prevPuts=0,prevPutBytes=0,hits=0,player
  try{
    player=create(ctx,kernel,{host,hz:40,zoom:1.025,reuse:true,warmMs:offset?4:0,
      surface:retained?{exclusive:true,retained:true}:undefined,
      onSubmit(f,result){
        const us=Math.round((performance.now()-start)*1000),used=process.threadCpuUsage(c)
        cpus.push(used.user+used.system);times.push(us)
        rows.push(150*f.clip.id+f.row)
        if(result.hit){hit.push(us);hits++}
        else miss.push(us)
        if(!check)return
        const expected=view(ref.frame(f.clip.id,f.row/60,f.yaw,f.pitch,f.zoom))
        assert(view(ctx.pixels).equals(expected))
        assert(color(wasm).equals(expected))
        assert(depth(wasm).equals(depth(ref.wasm)))
        if(result.hit){
          events.hitSets+=tr.sets-prevSets;events.hitSetBytes+=tr.setBytes-prevBytes
          events.hitFullSets+=tr.fullSets-prevFull
          events.hitPuts+=tr.puts-prevPuts;events.hitPutBytes+=tr.putBytes-prevPutBytes
        }
        prevSets=tr.sets;prevFull=tr.fullSets;prevBytes=tr.setBytes;prevPuts=tr.puts;prevPutBytes=tr.putBytes
        assert(player.cacheBytes<=16*1024*1024)
      }})
    if(!check)global.gc?.()
    const begin=performance.now(),thread=process.threadCpuUsage()
    do{
      start=performance.now();c=process.threadCpuUsage()
      if(!rows.length)player.play(clips)
      else host.wake()
    }while(host.timer&&host.timer.at<(offset?9600:4800))
    const elapsedUs=Math.round((performance.now()-begin)*1000),cost=process.threadCpuUsage(thread)
    const info=player.stats(),stats=player.cacheStats,queries=stats.hits+stats.misses
    assert.equal(info.errors,0,info.lastError?.stack)
    assert.equal(rows.length,offset?384:192)
    assert.equal(tr.flushes,rows.length)
    assert.equal(queries,offset?96:192)
    assert.equal(hits,offset?(offset[0]?4:0):160)
    assert.equal(stats.hits,hits)
    if(offset){assert.equal(player.cacheBytes,0);assert(!info.eligible)}
    const record={index,scene,frames:rows.length,hits,queries,peak:stats.peak,warmed:stats.warmed}
    if(!check)return {...record,elapsedUs,threadUs:cost.user+cost.system,
      first:times[0],cpu:quantiles(cpus),wall:quantiles(times),miss:quantiles(miss),hit:quantiles(hit)}
    assert.equal(tr.puts,rows.length)
    assert.equal(events.hitPuts,hits)
    // A historical control can still perform full copies on hits.
    if(index===1&&scene!=='low'){
      assert.equal(events.hitFullSets,0)
      assert(tr.fullSets<=(offset?61:1))
    }
    // Count each snapshot write once, even if it already targets native storage.
    const copyBytes=events.packBytes+events.saveBytes+events.stageBytes+events.restoreBytes+events.keyBytes+
      tr.setBytes+tr.putBytes
    const clearBytes=events.renders*2*planeBytes+events.clearPlaneBytes+tr.fillBytes+tr.clearBytes
    return {...record,rows,...events,...tr,copyBytes,zeroBytes:clearBytes,totalBytes:copyBytes+clearBytes}
  }finally{
    player?.dispose()
    if(check){
      Uint32Array.prototype.set=set
      Uint32Array.prototype.fill=fill
      Object.assign(proto,{draw,save,warm})
    }
  }
}
emit({node:process.version,arch:process.arch,pairs,load:loadavg(),gc:!!global.gc})
for(const scene of Object.keys(scenes)){
  const a=pass(0,scene,true),b=pass(1,scene,true)
  assert.deepEqual(a.rows,b.rows)
  for(const {rows,...record} of [a,b])emit({check:true,...record})
}
for(let i=0;i<pairs;i++){
  const list=Object.keys(scenes)
  if(i%2)list.reverse()
  for(const scene of list)for(const index of i%2?[1,0]:[0,1])emit({i,load:loadavg(),...pass(index,scene,false)})
}
