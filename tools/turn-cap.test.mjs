import test from 'node:test'
import assert from 'node:assert/strict'
import {createPlayback} from '../lib/playback.js'
import {createDirectShowcase} from '../lib/rg-direct.js'
import {Clock,eyeKernel} from './playback-fixtures.mjs'
import {createEyePlayback} from '../examples/characters/misa-eye-v3/playback.js'
import {transferStage,view,color} from './raster-transfer-fixtures.mjs'

const loop={id:'l',count:6000,fps:60,poseKey:k=>k}
const rate=xs=>xs.length>1?1000*(xs.length-1)/(xs.at(-1)-xs[0]):0

test('createPlayback: the cap applies only while the view moves and lifts as soon as it stops',()=>{
  const host=new Clock(),starts=[]
  let moving=false
  const p=createPlayback({host,hz:48,turnHz:30,continuous:()=>moving,draw:f=>{starts.push([host.nowMs,f.hz]);host.nowMs+=4}})
  p.play(loop)
  const until=ms=>{while(host.timer&&host.nowMs<ms)host.wake()}
  until(3000)
  const still=starts.splice(0)
  moving=true
  until(6000)
  const turn=starts.splice(0)
  moving=false
  until(9000)
  const after=starts.splice(0)
  const r=[still,turn,after].map(s=>rate(s.map(x=>x[0])))
  assert(Math.abs(r[0]-48)<1.5,String(r))
  assert(Math.abs(r[1]-30)<1.5,String(r))
  // One frame after the stop still runs on the 30 Hz deadline.
  assert(Math.abs(rate(after.slice(1).map(x=>x[0]))-48)<1.5,String(r))
  assert(turn.every(x=>x[1]===30))
  assert.equal(p.stats().turn.hz,30)
  assert(p.stats().turn.frames>80)
  assert.equal(p.stats().profile.turnHz,30)
  p.dispose()
  assert.throws(()=>createPlayback({host,hz:44,turnHz:50,draw(){}}),RangeError)
  assert.throws(()=>createPlayback({host,hz:44,turnHz:5,draw(){}}),RangeError)
  const plain=createPlayback({host:new Clock(),draw(){}})
  assert.equal(plain.stats().turn,undefined)
  assert.equal('turnHz' in plain.stats().profile,false)
  plain.dispose()
})

test('createPlayback: no cap and an equal-or-higher cap keep the original deadlines',()=>{
  const run=extra=>{
    const host=new Clock(),starts=[]
    const p=createPlayback({host,hz:44,continuous:true,...extra,draw:()=>{starts.push(host.nowMs);host.nowMs+=19}})
    p.play(loop)
    while(host.timer&&host.nowMs<5000)host.wake()
    p.dispose()
    return starts
  }
  const base=run({})
  assert.deepEqual(run({turnHz:44}),base)
  assert.deepEqual(run({turnHz:null}),base)
  assert(rate(run({turnHz:30}))<31)
})

function direct(opts,{hit=false,raf=true,ms=6000}={}){
  const host=new Clock(),starts=[]
  if(!raf){host.requestAnimationFrame=undefined;host.cancelAnimationFrame=undefined}
  let h=hit
  const p=createDirectShowcase({},()=>{starts.push(host.nowMs);host.nowMs+=6;return {hit:typeof h==='function'?h():h}},{host,...opts})
  p.show();if(host.timer)host.wake()
  for(let t=host.nowMs;t<ms;){
    if(raf){t=Math.max(t+1000/60,host.nowMs);host.pulse(t);if(host.timer&&host.timer.at<=host.nowMs)host.wake()}
    else{if(!host.timer)break;host.wake();t=host.nowMs}
  }
  const s=p.stats();p.dispose()
  return {starts,stats:s}
}

test('rg-direct: consecutive misses cap at turnHz, a hit lifts it, both drivers',()=>{
  for(const raf of [true,false]){
    const base=direct({},{raf}),capped=direct({turnHz:30},{raf}),hits=direct({turnHz:30},{raf,hit:true})
    assert(rate(base.starts)>39,raf+' '+rate(base.starts))
    assert(Math.abs(rate(capped.starts.slice(10))-30)<1.6,raf+' '+rate(capped.starts))
    assert.deepEqual(hits.starts,direct({},{raf,hit:true}).starts)
    assert(capped.stats.detail.turn.frames>100)
    assert.equal(base.stats.detail.turn,undefined)
  }
  // A predicate overrides miss counting.
  let on=false
  const host=new Clock(),starts=[]
  const p=createDirectShowcase({},()=>{starts.push(host.nowMs);host.nowMs+=6},{host,turnHz:24,turning:()=>on})
  p.show();if(host.timer)host.wake()
  const tick=until=>{for(let t=host.nowMs;t<until;){t=Math.max(t+1000/60,host.nowMs);host.pulse(t);if(host.timer&&host.timer.at<=host.nowMs)host.wake()}}
  tick(2000);const free=starts.splice(0)
  on=true;tick(4000);const turn=starts.splice(0)
  on=false;tick(6000);const back=starts.splice(0)
  assert(rate(free)>39&&rate(back.slice(2))>39)
  assert(Math.abs(rate(turn)-24)<1.5,String(rate(turn)))
  p.dispose()
  for(const bad of [{turnHz:5},{turnHz:60},{turnHz:30,turnMisses:0},{turnHz:30,turning:1}])
    assert.throws(()=>createDirectShowcase({},()=>{},{host:new Clock(),...bad}),RangeError)
})

test('eye playback: a turn at 30 Hz still paints the exact pose for each submitted time',()=>{
  const host=new Clock(),ctx=transferStage(),w=eyeKernel('r2'),ref=eyeKernel('misa-eye-v3')
  const seen=[]
  const p=createEyePlayback(ctx,w,{host,hz:48,turnHz:30,yaw:Math.PI/2,zoom:1.025,
    onSubmit:f=>seen.push({t:host.nowMs,row:f.row,yaw:f.yaw,hz:f.hz,pixels:Buffer.from(view(ctx.pixels))})})
  p.play(6)
  for(let i=0;i<60;i++)host.wake()
  const side=seen.splice(0)
  p.setView({turn:Math.PI*24/180})
  for(let i=0;i<90;i++)host.wake()
  const turn=seen.splice(0)
  p.setView({turn:0})
  for(let i=0;i<60;i++)host.wake()
  const after=seen.splice(0)
  assert(Math.abs(rate(side.map(s=>s.t))-48)<2)
  assert(Math.abs(rate(turn.slice(1).map(s=>s.t))-30)<1.5,String(rate(turn.map(s=>s.t))))
  assert(Math.abs(rate(after.slice(2).map(s=>s.t))-48)<2)
  // Each submitted canvas equals the stock kernel's render of that row and yaw.
  ref.init()
  for(const f of [...side.slice(0,5),...turn,...after.slice(0,5)]){
    ref.render(900+f.row,Math.cos(f.yaw),Math.sin(f.yaw),1,0,1.025,480,352)
    assert(f.pixels.equals(color(ref)),'row '+f.row+' yaw '+f.yaw)
  }
  for(const f of turn.slice(0,20))assert.equal(f.hz,30)
  assert.equal(p.stats().errors,0)
  p.dispose()
})
