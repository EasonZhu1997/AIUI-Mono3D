import test from 'node:test'
import assert from 'node:assert/strict'
import {createDebugProbe,stampSequence,readSequence} from '../lib/debug-probe.js'
import {createPlaybackTrace} from '../lib/playback-trace.js'
import {createDirectShowcase} from '../lib/rg-direct.js'
import {Clock} from './playback-fixtures.mjs'

function fixture(options={}){
  let t=0
  const trace=createPlaybackTrace({now:()=>t,originMs:0,capacity:64,thresholdMs:50})
  const probe=createDebugProbe(trace,{host:{},...options})
  return {probe,trace,set:v=>{t=v}}
}
const pose=n=>Uint8Array.of(n,0,0,0)

test('a submit gap above the threshold records its spans and a cause; the threshold itself does not',()=>{
  const {probe}=fixture()
  probe.submit(1000,pose(1))
  probe.span('wake',1010,1990)
  probe.submit(2000,pose(2))
  probe.submit(2500,pose(3))   // exactly 500 ms: not a gap
  probe.span('draw',2600,3300)
  probe.submit(3300.5,pose(4))
  probe.span('displayWait',3400,4100)
  probe.submit(4100.6,pose(5))
  probe.submit(4900,pose(5))   // nothing recorded in 800 ms
  const {debug}=probe.snapshot()
  assert.deepEqual(debug.recentGaps.map(g=>g.cause),['late-wake','slow-draw','display-wait','unaccounted'])
  assert.equal(debug.gaps,4)
  assert.equal(debug.recentGaps[0].spans.wake.totalMs,980)
  assert.equal(debug.recentGaps[0].gapMs,1000)
  assert(!debug.recentGaps.some(g=>g.atMs===2500))
  const hidden=fixture({visible:()=>false}).probe
  hidden.submit(0,pose(1));hidden.submit(900,pose(2))
  assert.equal(hidden.snapshot().debug.recentGaps[0].cause,'hidden')
})

test('pose changes are matched with display pulses and wasted submits are counted',()=>{
  const {probe}=fixture()
  probe.submit(0,pose(1))
  probe.submit(20,pose(2))               // change, no pulse before next submit
  probe.submit(40,pose(3))               // previous replaced before shown; this change pending
  probe.span('displayWait',41,45)
  probe.submit(60,pose(3))               // same pose
  probe.submit(80,pose(4))
  probe.span('displayWait',81,85)
  probe.submit(100,null)
  const {poses}=probe.snapshot().debug
  assert.equal(poses.changes,3)
  assert.equal(poses.replacedBeforeShown,1)
  assert.equal(poses.shownBeforeNextSubmit,2)
  assert.equal(poses.displayPulses,2)
})

test('the wrapper keeps the whole trace interface and totals',()=>{
  const {probe,trace}=fixture()
  for(const name of ['now','span','submit','surface','snapshot','copy','stop'])assert.equal(typeof probe[name],'function',name)
  probe.span('draw',0,10)
  probe.submit(5,pose(1));probe.submit(25,pose(2))
  const snap=probe.snapshot()
  assert.equal(snap.summary.draw.count,1)
  assert.equal(snap.submits,2)
  assert.equal(snap.schema,'mono3d-stalls/1')
  probe.stop()
  assert.equal(Object.isFrozen(probe),true)
  assert.throws(()=>createDebugProbe({}),RangeError)
  assert.throws(()=>createDebugProbe(trace,{gapMs:0}),RangeError)
  assert.throws(()=>createDebugProbe(trace,{intervalMs:10}),RangeError)
})

test('User Timing and PerformanceObserver are used only when the host has them',()=>{
  // 0.21 host: nothing to use, nothing thrown.
  const old=fixture({host:{performance:{now:()=>0}}}).probe
  old.span('draw',0,10);old.submit(1,pose(1))
  assert.deepEqual(old.snapshot().debug.userTiming,{available:false,observer:false,measures:0,observed:0,entries:{}})
  // 0.22 host with fakes.
  const measures=[],callbacks=[]
  class Observer{
    constructor(cb){callbacks.push(cb)}
    observe(options){this.options=options}
    disconnect(){this.off=true}
  }
  const host={performance:{mark(){},measure:(name,o)=>measures.push([name,o]),getEntriesByName(){},clearMeasures(){this.cleared=(this.cleared??0)+1}},
    PerformanceObserver:Observer}
  const {probe}=fixture({host,measureMinMs:2})
  probe.span('draw',0,10);probe.span('flush',10,10.5);probe.span('wake',20,30)
  assert.deepEqual(measures.map(m=>m[0]),['m3d.draw','m3d.wake'])
  assert.deepEqual(measures[0][1],{start:0,end:10})
  callbacks[0]({getEntries:()=>[{name:'m3d.draw',duration:10},{name:'other',duration:99},{name:'m3d.draw',duration:4}]})
  const timing=probe.snapshot().debug.userTiming
  assert.equal(timing.available,true)
  assert.equal(timing.observer,true)
  assert.deepEqual(timing.entries['m3d.draw'],{count:2,totalMs:14,maxMs:10})
  assert.equal(timing.observed,2)
  for(let i=0;i<600;i++)probe.span('draw',0,5)
  assert(host.performance.cleared>=2)
  probe.stop()
  // A host whose measure rejects the options form turns itself off.
  const picky={performance:{mark(){},measure(){throw TypeError('options')},getEntriesByName(){}}}
  const {probe:p2}=fixture({host:picky})
  p2.span('draw',0,10);p2.span('draw',0,10)
  assert.equal(p2.snapshot().debug.userTiming.measures,0)
})

test('cache, resource and memory records follow the submit clock and survive a failing source',()=>{
  let bytes=0
  const {probe}=fixture({intervalMs:1000,sources:{cache:()=>({bytes:bytes+=10}),broken(){throw Error('x')}},
    host:{performance:{memory:{usedJSHeapSize:12345}}}})
  for(let t=0;t<=3500;t+=100)probe.submit(t,pose(t))
  const {accounts,errors}=probe.snapshot().debug
  assert.deepEqual(accounts.map(a=>a.atMs),[0,1000,2000,3000])
  assert.deepEqual(accounts.map(a=>a.cache.bytes),[10,20,30,40])
  assert.equal(accounts[0].broken,null)
  assert.equal(accounts[0].jsHeapBytes,12345)
  assert.equal(errors,4)
  const bounded=fixture({intervalMs:1000,keep:3,sources:{n:()=>1}}).probe
  for(let t=0;t<20000;t+=1000)bounded.submit(t,pose(t))
  assert.equal(bounded.snapshot().debug.accounts.length,3)
})

test('the sequence stamp round-trips, marks only full uploads and is not in default pictures',()=>{
  const rgba=new Uint8ClampedArray(480*352*4)
  for(const n of [0,1,5,2047,4095,4096+7]){
    stampSequence(rgba,n)
    assert.equal(readSequence(rgba),n&4095)
  }
  assert.equal(readSequence(new Uint8ClampedArray(480*352*4)),-1)
  const {probe}=fixture()
  probe.submit(0,pose(1));probe.submit(10,pose(2))
  const full={data:new Uint8ClampedArray(480*352*4),width:480,height:352}
  assert.equal(probe.stamp(full),true)
  assert.equal(readSequence(full.data),3)
  assert.equal(probe.stamp({data:new Uint8ClampedArray(10*10*4),width:10,height:10}),false)
  assert.deepEqual(probe.snapshot().debug.stamps,{stamped:1,unstamped:1})
})

test('on the direct loop the probe sees every span and classifies an injected 1.1 s stall',()=>{
  const host=new Clock()
  const trace=createPlaybackTrace({now:()=>host.now(),originMs:0,capacity:128,thresholdMs:50})
  const probe=createDebugProbe(trace,{host:{}})
  let n=0
  const loop=createDirectShowcase({},()=>{
    n++
    host.nowMs+=n===30?1100:8
    return {poseKey:pose(n),hit:false}
  },{host,trace:probe})
  loop.show();host.wake()
  for(let i=1;i<80;i++){host.pulse(i*1000/60);if(host.timer&&host.timer.at<=host.nowMs)host.wake()}
  const {debug}=probe.snapshot()
  assert.equal(debug.gaps,1)
  assert.equal(debug.recentGaps[0].cause,'slow-draw')
  assert(debug.recentGaps[0].gapMs>1000)
  assert(debug.poses.displayPulses>10)
  assert.equal(debug.submits,n-0)
  loop.dispose()
})

test('no release generator bundles the debug probe',async()=>{
  const {readFileSync}=await import('node:fs')
  const {execFileSync}=await import('node:child_process')
  const root=new URL('../',import.meta.url).pathname
  for(const file of ['tools/misa-360.mjs','tools/taichi.mjs','tools/dynamic.mjs','tools/gym-bundle.mjs','tools/ink-scenes/sources.mjs',
    'examples/cube-lab/build.mjs','examples/debug-panel/build.mjs'])
    assert(!readFileSync(root+file,'utf8').includes("'lib/debug-probe.js'")||file==='tools/misa-360.mjs',file)
  for(const file of ['tools/misa-360.mjs','tools/taichi.mjs','tools/dynamic.mjs','tools/gym-bundle.mjs','examples/cube-lab/build.mjs','tools/starter-projects.mjs'])
    assert(!readFileSync(root+file,'utf8').includes('direct-schedule'),file)
  // misa-360 adds it only behind --trace.
  const source=readFileSync(root+'tools/misa-360.mjs','utf8')
  assert.match(source,/if\(trace\)\{[^}]*lib\/debug-probe\.js/s)
  void execFileSync
})
