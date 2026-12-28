import test from 'node:test'
import assert from 'node:assert/strict'
import {createPlayback} from '../lib/playback.js'
import {createDynamicPlayer} from '../lib/dynamic.js'
import {createDirectShowcase} from '../lib/rg-direct.js'
import {Clock} from './playback-fixtures.mjs'

const clip={count:150,fps:60,poseKey:i=>i}
const fail=()=>{throw Error('fault')}

for(const kind of ['playback','direct','dynamic']){
  test(kind+' delivers the committed fatal once even when cancellation starts a replacement',()=>{
    const host=new Clock(),seen=[]
    let bad=true,opened=0,p
    const draw=()=>{if(bad)fail();opened++}
    function onError(e,{phase,consecutive,fatal}){
      seen.push([phase,consecutive,fatal])
      fail()
    }
    function start(){
      if(kind==='playback')p.play(clip)
      else p.show()
    }
    function replace(){
      if(!bad)return
      bad=false
      start()
    }
    host.cancelAnimationFrame=()=>{host.raf=null;replace()}
    if(kind==='dynamic'){
      p=createDynamicPlayer({clips:[{...clip,maxBytes:1}],clock:()=>host.now(),onError,
        request:f=>host.requestAnimationFrame(f),cancel:()=>host.cancelAnimationFrame(),
        open:()=>({render:()=>Uint8Array.of(1),present:draw,compose(){}})})
    }else p=kind==='direct'?createDirectShowcase({},draw,{host,onError}):createPlayback({host,draw,onError})
    start()
    for(let i=1;i<=3&&bad;i++){
      if(host.timer)host.wake()
      else host.pulse(i*30)
    }
    if(kind==='direct'&&bad){host.pulse(90);host.wake()}
    if(host.timer)host.wake()
    assert(!bad)
    const name=kind==='dynamic'?'present':kind==='direct'?'paint':'draw'
    assert.deepEqual(seen,[[name,1,false],[name,2,false],[name,3,true]])
    assert(opened&&p.stats().visible&&!p.stats().stoppedByError)
    assert.equal(p.stats().consecutiveFailures,0)
    p.dispose()
    assert(!host.timer&&!host.raf)
  })
}

test('direct timer deadline rebases after a raw clock rollback, including a long submit callback',()=>{
  const host=new Clock()
  host.nowMs=10000
  host.requestAnimationFrame=null
  let calls=0
  const player=createDirectShowcase({},()=>{},{host,onSubmit(){if(++calls===3)host.nowMs+=433.8}})
  player.show()
  host.wake(0)
  assert(host.timer.at<=22,'rollback scheduled at '+host.timer.at)
  host.wake()
  assert(host.timer.at<=host.nowMs+1,'observer added a stale timer delay at '+host.timer.at)
  assert(player.stats().elapsed<.03)
  player.dispose()
})

test('failed host clock on hide releases both handles and never draws after hidden',()=>{
  const host=new Clock(),issues=[]
  let draws=0
  const player=createPlayback({host,draw(){draws++},onError:(_,info)=>issues.push(info.phase)})
  player.play(clip)
  const before=host.timer.fn
  host.now=fail
  player.hide()
  assert(!host.timer&&!host.raf)
  before()
  assert.deepEqual(issues,['clock'])
  assert.equal(draws,1)
  host.now=()=>2000
  player.show()
  assert.equal(draws,2)
  player.dispose()
})

test('a paused handoff from cancel never publishes a stale label or new clock',t=>{
  const host=new Clock(),labels=[]
  t.mock.method(globalThis,'setTimeout',host.setTimeout.bind(host))
  t.mock.method(globalThis,'clearTimeout',()=>{host.timer=null;player.hide()})
  const player=createDynamicPlayer({clips:[{...clip,maxBytes:1}],clock:()=>host.now(),
    open:()=>({render:()=>Uint8Array.of(1),present(){}}),update:s=>labels.push(s.paused)})
  player.show()
  player.toggle()
  assert.deepEqual(labels,[false])
  assert(!host.timer&&!host.raf&&!player.stats().visible)
  player.dispose()
})

test('timer registration failure during a recoverable observer is still one fatal',()=>{
  const host=new Clock(),events=[]
  let once=false
  const p=createPlayback({host,draw:f=>{if(!f.clip.id)fail()},onError:(_,info)=>{
    events.push([info.phase,info.fatal])
    if(!once){once=true;host.setTimeout=fail;p.play({...clip,id:1})}
  }})
  p.play(clip)
  assert.deepEqual(events,[['draw',false],['setTimeout',true]])
  assert.equal(p.stats().state,'error')
  assert(!host.raf&&!host.timer)
  p.dispose()
})

test('pause during submit fences overdue speculation, pressure never wakes a hidden player',()=>{
  const host=new Clock()
  let warm=0,submit=0
  const p=createPlayback({host,hz:40,draw:()=>({hit:true}),warm(){warm++;fail()},onSubmit(){
    if(++submit===2)p.setPaused(true)
  }})
  p.play(clip)
  host.advance(1000)
  assert.equal(p.elapsedMs,25)
  assert(!host.raf&&!host.timer&&!warm)
  p.setPaused(false)
  host.advance(1300)
  assert.equal(warm,1)
  assert(p.stats().warmBlocked)
  p.hide()
  p.setLowPower(true)
  assert(!host.timer&&!host.raf)
  p.show()
  assert.equal(p.hz,15)
  assert.equal(p.elapsedMs,325)
  p.dispose()
})

test('an expensive speculative miss cannot delay presentation of a cold cache hit',t=>{
  const host=new Clock(),submitted=[]
  t.mock.method(globalThis,'setTimeout',host.setTimeout.bind(host))
  t.mock.method(globalThis,'clearTimeout',host.clearTimeout.bind(host))
  const player=createDynamicPlayer({clock:()=>host.now(),clips:[{count:4,fps:40,maxBytes:1}],
    open:()=>({render(i){
      if(i===1)host.nowMs+=180
      return Uint8Array.of(i)
    },present(_,i){submitted.push([i,host.now()])}})})
  player.show()
  host.wake(50)
  host.wake(100)
  assert.deepEqual(submitted,[[0,0],[2,50],[0,100]])
  assert.equal(player.stats().filled,3)
  assert.equal(host.now(),280)
  player.dispose()
})

test('a synchronous timer cannot recurse or retain handle zero',()=>{
  const host=new Clock(),events=[]
  let retired=0
  host.setTimeout=fn=>{fn();return 0}
  host.clearTimeout=id=>{assert.equal(id,0);retired++}
  const p=createPlayback({host,draw(){},onError:(_,e)=>events.push([e.phase,e.fatal])})
  p.play(clip)
  assert.deepEqual(events,[['setTimeout',true]])
  assert.equal(retired,1)
  assert(!host.timer&&!host.raf)
  p.dispose()
})
