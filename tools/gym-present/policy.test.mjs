import test from 'node:test'
import assert from 'node:assert/strict'
import {createGym} from 'aiui-mono3d/misa-gym'
import {gymAssets} from 'aiui-mono3d/misa-gym/build'
import {createMono3DPlayer} from 'aiui-mono3d/scene'
import {Clock,plane} from '../playback-fixtures.mjs'
import {inspectActors,mount,retained,synchronous} from './demand.mjs'

const assets=gymAssets()

test('an explicit host veto takes priority over Gym surface lending',async()=>{
  const host=new Clock(),ctx=plane(),seen=[]
  host.probeContext=()=>({flush:false,imageDataView:false})
  Object.defineProperty(ctx,'flush',{get(){seen.push('flush');throw Error('flush')}})
  const g=createGym(ctx,{host,meta:assets.meta,read:id=>assets.files[id],
    surface:{exclusive:true,retained:true,synchronous:true,
      get ImageData(){seen.push('constructor');throw Error('alias')}}})
  try{
    assert(await g.show())
    assert.equal(g.stats().submissions,1)
    assert.equal(g.stats().errors,0)
    assert.deepEqual(seen,[])
  }finally{await g.dispose()}
})

test('adaptive Gym samples the 24 ms dwell even when the source row repeats',async t=>{
  const {meta,files}=assets
  for(const surface of [undefined,retained]){
    const host=new Clock(),ctx=plane(),seen=[],errors=[]
    const p=createMono3DPlayer(ctx,{host,playback:{adaptive:true,performance:true,surface},
      scene:{camera:{mode:'simulate'},layers:[{asset:'songfeng',clip:'taichi'}],
        hotspots:[{id:0,x:220,y:156,width:40,height:40,dwellMs:24}]},
      onConfirm:(id,source)=>seen.push([id,source,host.now()]),
      mount:(screen,opts)=>createGym(screen,{...opts,meta,read:id=>files[id],
        onError:(e,info)=>errors.push([e.message,info.phase])})})
    t.after(()=>p.dispose())
    assert(await p.show())
    host.wake()
    assert.deepEqual(seen,[[0,'dwell',24]])
    assert.deepEqual([p.stats().skipped,p.stats().draws,ctx.flushes],[1,1,1])
    const put=ctx.putImageData
    ctx.putImageData=()=>{ctx.putImageData=put;throw Error('lost')}
    host.wake()
    assert.deepEqual(errors,[['lost','draw']])
    host.wake()
    assert.equal(p.stats().consecutiveFailures,0)
    assert.equal(seen.length,1)
    p.recenter()
    assert.equal(p.dwellProgress,0)
    host.advance(host.now()+80)
    assert.equal(seen.length,2)
    p.setPaused(true)
    assert.equal(p.dwellProgress,0)
    p.recenter()
    host.advance(host.now()+250)
    assert.equal(seen.length,2)
    p.setPaused(false)
    host.advance(host.now()+80)
    assert.equal(seen.length,3)
    const late=host.timer.fn
    await p.dispose()
    late()
    assert.equal(seen.length,3)
    assert(!host.timer&&!host.raf)
  }
})

test('a held Gym frame keeps the clock, source pose and real load counters distinct',()=>inspectActors(async()=>{
  const s=mount(assets,synchronous,{performance:true,sustainedLoad:true})
  const {gym:g,host}=s
  try{
    assert(await g.show())
    const late=[host.timer.fn,host.raf]
    g.pause(true)
    const status=g.status(),before=g.stats(),d=Buffer.from(s.depth),rgba=Buffer.from(s.screen)
    for(let i=0;i<110;i++){
      host.nowMs+=40
      if(i%2)g.rotate(0)
      else g.recenter()
    }
    const held=g.stats(),report=g.report().playback
    assert.equal(held.unchanged-before.unchanged,110)
    assert.deepEqual([held.draws,held.unchanged,held.submissions,s.rasters,s.uploads,s.samples.length],
      [112,111,1,1,1,112])
    assert.deepEqual(g.status(),status)
    assert.deepEqual(held.performance,before.performance)
    assert.deepEqual(held.load,before.load)
    assert.deepEqual([report.submit.count,report.pose.count,report.layer],[1,0,null])
    assert(!host.timer&&!host.raf)
    // One actual boxing view changes the depth plane but no color byte.
    // Comparing pixels alone would lose this camera update.
    g.rotate(1e-6)
    assert(s.screen.equals(rgba)&&!s.depth.equals(d))
    assert.equal(s.rasters,2)
    assert.equal(g.stats().submissions,2)
    assert.equal(g.report().playback.pose.count,0)
    g.rotate(0)
    assert(s.depth.equals(d))
    const flush=g.stats().submissions
    s.screen.fill(0)
    s.beforeFlush=()=>{s.beforeFlush=null;throw Error('restore')}
    g.invalidate()
    assert.equal(g.stats().submissions,flush)
    assert.deepEqual(s.errors,[['restore','draw',0,1,false]])
    s.screen.fill(0)
    g.invalidate()
    assert(s.screen.equals(rgba)&&s.depth.equals(d))
    assert.equal(g.stats().consecutiveFailures,0)
    assert.equal(g.stats().submissions,flush+1)
    await g.hide()
    s.screen.fill(0)
    host.nowMs+=5000
    g.rotate(0);g.invalidate()
    for(const fn of late)fn()
    assert(!s.screen.some(Boolean)&&!host.timer&&!host.raf)
    await g.show()
    assert(s.screen.equals(rgba)&&s.depth.equals(d))
    assert.equal(g.stats().elapsedMs,before.elapsedMs)
    assert.deepEqual(g.stats().performance,before.performance)
    assert.equal(g.report().playback.submit.count,flush+2)
    g.pause(false)
    host.advance(host.now()+200)
    assert.equal(g.stats().elapsedMs,200)
    assert(g.stats().performance.samples>before.performance.samples)
    assert.equal(g.stats().errors,1)
  }finally{await g.dispose()}
}))

test('held view samples advance dwell exactly once and pause or hide resets it',async t=>{
  const {files,meta}=assets,host=new Clock(),seen=[]
  let gym
  const p=createMono3DPlayer(plane(),{host,playback:{performance:true,surface:retained},
    scene:{camera:{mode:'simulate'},layers:[{asset:'songfeng',clip:'taichi'}],
      hotspots:[{id:1,x:210,y:150,width:60,height:52,dwellMs:100}]},
    mount:(ctx,opts)=>gym=createGym(ctx,{...opts,meta,read:id=>files[id]}),
    onConfirm:(id,source)=>seen.push([id,source,host.now()])})
  t.after(()=>p.dispose())
  assert(await p.show())
  for(let i=0;i<4;i++){
    host.advance(host.now()+25)
    // Observe the current view again, including repeated source rows.
    p.simulate([0,0,0,1])
  }
  assert(p.stats().unchanged>0)
  assert.equal(p.dwellProgress,1)
  assert.deepEqual(seen,[[1,'dwell',100]])
  p.setPaused(true)
  for(let i=0;i<110;i++){
    host.nowMs+=25
    p.simulate([0,0,0,1])
  }
  assert.equal(p.dwellProgress,0)
  assert.equal(p.stats().elapsedMs,100)
  assert.equal(seen.length,1)
  await p.hide()
  assert.equal(p.focus,null)
  host.nowMs+=5000
  await p.show()
  p.setPaused(false)
  const at=host.now()
  host.advance(at+99)
  assert.equal(seen.length,1)
  host.advance(at+150)
  assert.equal(seen.length,2)
  assert(seen[1][2]>=at+100)
  assert.equal(p.stats().errors,0)
  assert.equal(gym.report().playback.submit.count,p.stats().submissions)
})
