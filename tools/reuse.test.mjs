import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {createPlayback,RasterCache,AssetLoader,AssetSlot,loadMono3D,pixelBytes,workBytes} from 'aiui-mono3d'
import {buildAssets} from './assets.mjs'
import {createEyePlayback} from 'aiui-mono3d/misa-eye-v3/playback'
import {transform} from '../lib/matrix.js'
import {Misa360} from '../examples/characters/misa-360/misa.js'
import {Clock,eyeKernel,plane} from './playback-fixtures.mjs'

const state=()=>({geometry:1,material:1,lighting:1,depthState:1,generation:1,camera:[1,0,1],
  width:4,rgba:new Uint32Array(12),depth:new Uint32Array(12)})
const frame=(serial,value)=>({serial,poseKey:new Uint16Array([value,17])})

test('exact bytes only, two preceding segments, promotion, jumps and bounded storage',()=>{
  const cache=new RasterCache(),s=state()
  let n=0
  function draw(f){
    return cache.draw(f,s,()=>{
      s.rgba.fill(++n)
      s.depth.fill(n+100)
    })
  }
  const a=frame(0,3)
  assert(!draw(a).hit)
  a.poseKey[1]++
  assert(!draw(a).hit)
  assert(!draw(frame(1,5)).hit)
  assert.equal(draw(frame(1,3)).distance,1)
  assert.equal(s.depth[2],101)
  assert(!draw(frame(2,6)).hit)
  assert.equal(draw(frame(3,3)).distance,2)
  assert(!draw(frame(3,4)).hit)
  assert(!draw(a).hit)
  assert(!draw(frame(2,3)).hit)
  assert(!draw(frame(5,3)).hit)
  assert(!draw(frame(4,3)).hit)
  assert.equal(cache.carried,2)
  assert(cache.bytes<=cache.limit)
  const tiny=new RasterCache({limit:cache.bytes})
  for(let j=0;j<100;j++){
    tiny.draw(frame(j,j),s,()=>{})
    assert(tiny.bytes<=tiny.limit)
  }
  assert(tiny.peak>0)
  tiny.pressure()
  assert(!tiny.draw(frame(99,99),s,()=>{}).hit)
  assert.equal(tiny.bytes,0)
  assert.throws(()=>new RasterCache({limit:-1}),RangeError)
})

test('mutable camera, render domain, buffer offsets and generation fence reuse',()=>{
  const s=state(),c=new RasterCache()
  const paint=()=>c.draw(frame(0,1),s,()=>{}).hit
  assert(!paint())
  assert(paint())
  s.camera[0]+=1e-9
  assert(!paint())
  for(const name of ['geometry','material','lighting','depthState','generation']){
    assert(paint())
    s[name]++
    assert(!paint())
  }
  for(const name of ['rgba','depth']){
    const buffer=new ArrayBuffer(96)
    for(const offset of [0,48]){
      s[name]=new Uint32Array(buffer,offset,12)
      assert(!paint())
    }
  }
  s.camera=[Infinity]
  assert.throws(paint,RangeError)
  s.camera=[0]
  s.depth=s.rgba
  assert.throws(paint,RangeError)
})

test('warming only commits a complete future raster, restores both planes and stops under pressure',()=>{
  const s=state(),c=new RasterCache()
  const render=v=>()=>{
    s.rgba.fill(0);s.depth.fill(0)
    s.rgba[6]=v;s.depth[6]=v+1
    return {x:2,y:1,w:1,h:1}
  }
  c.draw(frame(0,1),s,render(11))
  assert(!c.warm(frame(2,2),s,render(22)))
  assert(c.warm(frame(1,2),s,render(22)))
  assert.deepEqual([s.rgba[6],s.depth[6]],[11,12])
  s.rgba.fill(31);s.depth.fill(33)
  assert(c.draw(frame(1,2),s,()=>assert.fail()).hit)
  assert.deepEqual([s.rgba[6],s.depth[6],s.rgba[11],s.depth[0]],[22,23,0,0])
  assert.equal(c.warmHits,1)
  assert(!c.warm(frame(1,3),s,()=>{render(33)();throw RangeError('allocation')}))
  assert.deepEqual([s.rgba[6],s.depth[6],c.bytes,c.blocked],[22,23,0,true])
  assert(!c.draw(frame(2,2),s,render(44)).hit)
})

test('Mono3D public kernel keeps exact RGBA and inverse depth, including a warmed occluder and 2x fallback',async()=>{
  const memory=new WebAssembly.Memory({initial:70,maximum:70}),scratch=65536
  const renderer=await loadMono3D(readFileSync(new URL('../assets/mono3d.wasm',import.meta.url)),
    memory,scratch,scratch+workBytes(2))
  const mesh={vertices:4096,indices:8192,count:3,length:3,solid:0}
  new Uint16Array(memory.buffer,mesh.indices,3).set([0,1,2])
  const tri=(z,tone)=>{
    new Float32Array(memory.buffer,mesh.vertices,12).set([-.5,-.25,z,tone,.5,-.25,z,tone,0,.35,z,tone])
    renderer.draw(mesh,transform(),500)
  }
  const draw=()=>{tri(-2,215);tri(-3,55)}
  const depth=new Uint32Array(memory.buffer,scratch,pixelBytes/4),s=state(),cache=new RasterCache()
  const run=(i,k,fn=draw,opts)=>renderer.renderPose(cache,frame(i,k),s,fn,opts)
  run(0,0)
  const pixels=renderer.pixels.slice(),z=depth.slice()
  assert(pixels.some(Boolean)&&z.some(Boolean))
  assert(run(1,2,()=>tri(-4,11),{warm:true}))
  assert.deepEqual(renderer.pixels,pixels)
  assert.deepEqual(depth,z)
  assert(run(1,2,()=>assert.fail()).hit)
  assert.notDeepEqual(depth,z)
  assert.equal(run(2,0,()=>assert.fail()).distance,2)
  assert.deepEqual(renderer.pixels,pixels)
  assert.deepEqual(depth,z)
  assert(!run(2,0,draw,{scale:2}).hit)
  assert(!cache.bytes)
  assert(!run(2,0).hit)
  assert.throws(()=>renderer.finish(),/begin/)
})

test('40 Hz uses the native 30, 32, 40 and 60 Hz ceilings, including held camera updates',()=>{
  for(const continuous of [false,true])for(const fps of [30,32,40,60]){
    const host=new Clock(),seen=[],player=createPlayback({host,adaptive:true,continuous,draw:f=>seen.push(f.row)})
    player.play({count:fps*10,fps,poseKey:i=>i,loop:false})
    host.advance(9999)
    const distinct=Math.min(fps,40)*10
    assert.equal(seen.length,continuous?400:distinct)
    assert.equal(new Set(seen).size,distinct)
    assert.equal(player.hz,40)
    player.dispose()
  }
})

test('explicit 30 aligns inside source cells, rebases at cuts and recovers after overload and clock rollback',()=>{
  const host=new Clock(),seen=[],tiers=new Set()
  let cost=0,resets=0
  const p=createPlayback({host,adaptive:true,hz:30,onReset:()=>resets++,draw:f=>{
    seen.push([f.segment,f.row,host.now()])
    tiers.add(f.hz)
    host.nowMs+=cost
  }})
  p.play([{fps:30,count:30},{fps:30,count:900,poseKey:i=>i}])
  assert.equal(host.timer.at,41)
  host.advance(1000)
  assert.deepEqual(seen[30],[1,0,1000])
  cost=31
  while(host.now()<3500)host.wake()
  assert.equal(p.hz,15)
  cost=1
  while(host.now()<9500)host.wake()
  assert.deepEqual([...tiers],[30,15])
  assert.equal(p.hz,30)
  const before=p.elapsedMs,stale=host.timer.fn
  host.wake(0)
  assert(p.elapsedMs>=before&&host.timer.at<100)
  host.wake()
  assert(resets>=2)
  p.hide();stale()
  assert(!host.timer)
  p.show();assert(host.timer)
  p.dispose()
})

test('never warm on an expensive miss, a carried hit, low slack or after overrunning a warm slice',()=>{
  const host=new Clock(),calls=[]
  let cost=6,hit=false,distance=0
  const p=createPlayback({host,hz:40,draw(){host.nowMs+=cost;return {hit,distance}},
    warm(next,stop){calls.push(next.row);assert.equal(stop-host.now(),4);host.nowMs+=5}})
  p.play({count:60,fps:40})
  hit=true;cost=1;host.wake()
  assert.deepEqual(calls,[])
  hit=false;host.wake()
  hit=true;distance=2;host.wake()
  distance=0;cost=18;host.wake()
  assert.deepEqual(calls,[])
  cost=2;host.wake();host.wake()
  assert.deepEqual(calls,[6])
  p.dispose()
})

test('verified source upgrade retains play time, cancels stale work and rolls back on incompatible spans',async()=>{
  const host=new Clock(),seen=[],slot=new AssetSlot(null)
  const p=createPlayback({host,hz:40,draw:f=>seen.push([f.clip.fps,f.row])})
  const slow={count:30,fps:30},fast={count:40,fps:40}
  p.play(slow)
  host.advance(500)
  const version='demo',bytes=Uint8Array.of(40,40)
  const {manifest,chunks}=buildAssets({version,assets:{track:bytes},chunkBytes:1})
  const loader=new AssetLoader(manifest,{version,read:({sha256})=>chunks.get(sha256)})
  const load=async()=>slot.select(loader,'track',{prepare:([count,fps])=>({count,fps})})
  assert(await p.prepare(load,{preserveTime:true}))
  assert.deepEqual(seen.at(-1),[40,20])
  assert.equal(slot.generation,1)
  await assert.rejects(p.prepare(async()=>({...fast,count:41}),{preserveTime:true}),/boundaries/)
  const broken=new AssetLoader(manifest,{version,read:()=>Uint8Array.of(30)})
  await assert.rejects(slot.select(broken,'track'))
  assert.deepEqual(slot.current,fast)
  assert.equal(slot.generation,1)
  const expired=p.prepare(async()=>slow,{timeoutMs:10,preserveTime:true})
  host.advance(525)
  assert(!await expired)
  assert.deepEqual(seen.at(-1),[40,21])
  const pending=p.prepare(async()=>slow,{preserveTime:true})
  p.hide()
  assert(!await pending)
  slot.reset()
  assert.equal(slot.generation,2)
  p.dispose()
})

test('cold playlists fall back, zero cache budgets and camera motion retain no poses',()=>{
  for(const [reuse,ids] of [[true,[0,1,2]],[{limit:0},[0,1]],[true,[0,1,0,2]]]){
    const host=new Clock(),ctx=plane(),player=createEyePlayback(ctx,eyeKernel(),{host,hz:40,reuse})
    player.play(ids.map((id,j)=>({id,durationMs:400,offsetMs:j===2?750:0})))
    host.advance(3500)
    assert.equal(player.cacheBytes,0)
    if(ids.length===4)assert.equal(player.cacheStats.misses,96)
    else assert.equal(player.cacheStats.peak,0)
    player.setView({turn:1})
    host.advance(3800)
    assert.equal(player.cacheBytes,0)
    player.dispose()
  }
})

test('eye R2 and B public paths restore color and depth after cuts, preheat, pause and memory replacement',()=>{
  for(const name of ['r2','b']){
    const host=new Clock(),screen=plane(),w=eyeKernel(name)
    const control=new Misa360(eyeKernel('misa-eye-v3'))
    const depth=k=>Buffer.from(k.memory.buffer,280000,pixelBytes)
    let count=0,d2=0
    const p=createEyePlayback(screen,w,{host,hz:60,reuse:true,zoom:1.025,onSubmit(f,s){
      const ref=control.frame(f.clip.id,f.row/60,f.yaw,f.pitch,f.zoom)
      assert(Buffer.from(screen.bytes).equals(Buffer.from(ref)))
      assert(depth(w).equals(depth(control.wasm)))
      if(s.distance===2)d2++
      count++
    }})
    p.play([{id:0,durationMs:200},{id:1,durationMs:200},{id:0,durationMs:200}])
    host.advance(599)
    assert(d2>0)
    p.play({id:0,offsetMs:110*1000/60})
    host.advance(799)
    assert(p.cacheStats.warmed>0&&p.cacheStats.warmHits>0)
    p.setView({yaw:.00000001})
    p.setPaused(true);p.setPaused(false)
    p.setView({pitch:.02,zoom:1.75})
    p.setView({turn:.5})
    host.advance(1000)
    p.setView({turn:0})
    p.hide()
    assert.equal(p.cacheBytes,0)
    w.memory.grow(0)
    p.show()
    const t=host.timer.fn
    p.pressure()
    host.advance(1200)
    assert.equal(p.cacheBytes,0)
    p.dispose()
    t()
    assert.equal(screen.flushes,count)
    assert(!host.raf&&!host.timer)
  }
})

test('generated adaptive, performance and timed projects preserve the public lifecycle and rollback option',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'mono-play-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  for(const profile of ['adaptive','performance','timed']){
    const target=join(dir,profile)
    execFileSync(process.execPath,[fileURLToPath(new URL('misa-360.mjs',import.meta.url)),'--eye-v3',target,'en',profile])
    const script=readFileSync(join(target,'pages/index/index.ink'),'utf8').split('<script setup>')[1]
      .split('</script>')[0].replace(/^import .*$/gm,'').replace('export default {','return {')
    const init=new Function('wx','model','performance','requestAnimationFrame','cancelAnimationFrame','setTimeout','clearTimeout',script)
    const ctx=plane(),h=new Clock()
    const app=init({createCanvasContext:()=>ctx},{arrayBuffer:()=>readFileSync(join(target,'assets/misa360.wasm'))},
      h,...['requestAnimationFrame','cancelAnimationFrame','setTimeout','clearTimeout'].map(k=>h[k].bind(h)))
    app.setData=data=>Object.assign(app.data,data)
    app.onShow();await app.open()
    assert.equal(app.loop.hz,profile==='timed'?44:40)
    h.advance(6050)
    assert(ctx.flushes>200)
    assert.equal(!!app.loop.cacheStats,profile!=='timed')
    const s=app.loop.stats()
    assert.equal(!!s.performance,profile==='performance')
    if(profile==='performance'){
      assert.equal(s.cache.limit,8388608)
      assert(s.performance.windows>=5&&s.load.windows>=5)
      assert.equal(s.errors,0)
    }
    app.onHide()
    assert(!h.timer&&!h.raf)
    app.onShow()
    app.onUnload()
    assert(!h.timer&&!h.raf)
  }
})
