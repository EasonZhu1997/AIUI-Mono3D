import test from 'node:test'
import assert from 'node:assert/strict'
import {createPlayback,createTimeline} from '../lib/playback.js'
import {FramePacer} from '../lib/pacing.js'
import {createDynamicPlayer} from '../lib/dynamic.js'
import {createDirectShowcase} from '../lib/rg-direct.js'
import {Clock} from './playback-fixtures.mjs'

const clip={fps:60,count:1800,poseKey:i=>i}
const empty=h=>assert(!h.timer&&!h.raf)
const fail=()=>{throw Error('injected')}

for(const phase of ['draw','continuous','sample','onSubmit','metrics.submit','metrics.input','onReset','onEnd','warm']){
  test('one playback fault in '+phase+' is reported once and never leaves a half-live loop',()=>{
    const host=new Clock(),errors=[],seen=[]
    let issued=false
    function fault(at){
      if(!issued&&at===phase&&(host.now()>=50||at==='metrics.input'||at==='onReset')){
        issued=true
        fail()
      }
    }
    const p=createPlayback({host,hz:40,draw(f){fault('draw');seen.push(f.row);return {hit:true}},
      metrics:{input(){fault('metrics.input')},submit(){fault('metrics.submit')}},
      onSubmit(){fault('onSubmit')},onReset(){fault('onReset')},onEnd(){fault('onEnd')},
      continuous(){fault('continuous');return false},warm(){fault('warm')},
      onError(e,info){errors.push([e.message,info.phase,info.fatal]);fail()}})
    p.play({...clip,poseKey:i=>{fault('sample');return i},durationMs:300,loop:false})
    host.advance(1000)
    assert.deepEqual(errors,[['injected',phase,false]])
    assert.equal(seen.at(-1),17)
    assert.equal(p.elapsedMs,300)
    assert.equal(p.stats().lastError.message,'injected')
    assert(!p.stats().stoppedByError)
    empty(host)
    p.dispose()
  })
}

test('a speculative candidate that fails to sample cannot take down the foreground',()=>{
  const h=new Clock(),errors=[],rows=[]
  let future=true
  const p=createPlayback({host:h,hz:40,draw:f=>{rows.push(f.row);return {hit:true}},warm(){},
    onError:(e,info)=>errors.push(info.phase)})
  p.play({...clip,poseKey(i){if(i===3&&future){future=false;fail()}return i}})
  h.advance(150)
  assert.deepEqual(errors,['warm'])
  assert.deepEqual(rows,[0,1,3,4,6,7,9])
  p.dispose()
})

test('three consecutive failures stop, release all handles and stale prepares, and allow explicit play',async()=>{
  const h=new Clock(),events=[]
  let draws=0,bad=true,resolve
  const p=createPlayback({host:h,draw(){draws++;if(bad)fail()},
    onError:(e,{phase,fatal,consecutive})=>events.push([phase,consecutive,fatal])})
  p.play(clip)
  const late=h.raf
  const loading=p.prepare(()=>new Promise(r=>resolve=r))
  h.advance(2000)
  assert.deepEqual(events,[['draw',1,false],['draw',2,false],['draw',3,true]])
  assert.equal(p.stats().state,'error')
  assert(p.stats().stoppedByError)
  resolve(clip)
  assert.equal(await loading,false)
  empty(h)
  late()
  assert.equal(draws,3)
  bad=false
  p.play(clip)
  h.advance(2120)
  assert(draws>6&&!p.stats().stoppedByError)
  p.dispose()
  empty(h)
})

test('failed draws on display rescue retry on the timer, pinning the first successful frame',()=>{
  const h=new Clock(),rows=[],events=[]
  const p=createPlayback({host:h,hz:40,draw(f){rows.push(f.row);if(rows.length<=2)fail()},
    onError:(e,info)=>events.push(info.fatal)})
  p.play(clip)
  const stale=h.timer.fn
  h.pulse(25)
  stale()
  h.advance(100)
  assert.deepEqual(rows,[0,0,0,1,3])
  assert.deepEqual(events,[false,false])
  p.dispose()
  empty(h)
})

test('disposal, hide and replacement inside callbacks cannot leak work, errors or old resets',()=>{
  for(const site of ['draw','metrics.submit','onSubmit','onReset','warm','continuous','sample','onError']){
    const host=new Clock(),errors=[]
    let fired=false,count=0
    function act(phase){
      if(phase===site&&!fired){
        fired=true
        p.dispose()
        fail()
      }
    }
    const p=createPlayback({host,draw(){if(site==='onError')fail();act('draw');return {hit:true}},
      continuous(){act('continuous')},metrics:{input(){},submit(){act('metrics.submit')}},
      warm(){act('warm')},onReset(){act('onReset')},onSubmit(){count++;act('onSubmit')},
      onError(e,info){errors.push(info.phase);act('onError')}})
    p.play({...clip,poseKey(i){act('sample');return i}})
    host.advance(300)
    assert(fired,site)
    assert.deepEqual(errors,site==='onError'?['draw']:[],site)
    if(['onReset','continuous','sample','metrics.submit','draw'].includes(site))assert.equal(count,0,site)
    empty(host)
  }
  const h=new Clock(),seen=[]
  let action='switch'
  const p=createPlayback({host:h,draw:f=>seen.push(f.clip.id),onReset(){
    if(action==='switch'){action='';p.play({...clip,id:'B'})}
    if(action==='hide')p.hide()
  }})
  p.play({...clip,id:'A'})
  h.advance(100)
  assert(seen.length>2&&seen.every(id=>id==='B'))
  action='hide'
  p.invalidate()
  empty(h)
  p.dispose()
})

test('700 ms suspend rebases exactly once on timer or pulse, while real work still throttles',()=>{
  for(const wake of ['wake','pulse']){
    const h=new Clock(),rates=[]
    let resets=0,cost=0
    const p=createPlayback({host:h,adaptive:true,draw(f){rates.push(f.hz);h.nowMs+=cost},onReset(){resets++}})
    p.play(clip)
    h.advance(1000)
    const n=rates.length
    h[wake](1700)
    assert.equal(rates.length,n+1)
    h.advance(2500)
    assert.deepEqual([...new Set(rates)],[40])
    assert.equal(resets,2)
    assert.equal(p.elapsedMs,2500)
    cost=28
    while(h.now()<4000)h.wake()
    assert(p.hz<40)
    cost=0
    while(h.now()<13000)h.wake()
    assert.equal(p.hz,40)
    p.dispose()
  }
})

test('clock rollback observed from reads and prepare has no reset callbacks until the next run',async()=>{
  const h=new Clock()
  let resets=0
  const p=createPlayback({host:h,adaptive:true,draw(){},onReset(){resets++}})
  p.play(clip)
  h.advance(1000)
  const prior=p.elapsedMs
  h.nowMs=0
  assert.equal(p.elapsedMs,prior)
  assert.equal(p.elapsedMs,prior)
  assert.equal(await p.prepare(async()=>clip,{timeoutMs:0}),false)
  assert.equal(resets,1)
  h.pulse(1)
  assert.equal(resets,2)
  h.advance(300)
  assert.equal(resets,2)
  assert.equal(p.elapsedMs,prior+300)
  p.dispose()
})

test('preserveTime clears overload, misses and speculative blocks and never double-resets',()=>{
  const h=new Clock()
  let cost=0,resets=0,warm=0
  const p=createPlayback({host:h,adaptive:true,draw(){h.nowMs+=cost;return {hit:!cost}},
    onReset(){resets++},warm(){warm++;h.nowMs+=6}})
  p.play(clip)
  h.advance(200)
  assert.equal(warm,1)
  cost=26
  while(h.now()<1300)h.wake()
  assert(p.hz<40)
  cost=0
  h.nowMs+=700
  const elapsed=p.elapsedMs
  p.play({...clip},{preserveTime:true})
  assert.equal(p.elapsedMs,elapsed)
  assert.equal(p.hz,40)
  assert.equal(resets,2)
  h.advance(elapsed+150)
  assert.equal(warm,2)
  assert.equal(resets,2)
  p.dispose()
})

test('timed feedback ignores same-ms samples, retains the recovery window and distinguishes cuts',()=>{
  const pace=new FramePacer({rates:[40,30,15],recoveryMs:1800})
  for(let i=0;i<30;i++)pace.sample(i*25,24,i,60)
  assert.equal(pace.hz,30)
  const n=pace.n
  pace.sample(725,1,0,60)
  assert.equal(pace.hz,30)
  assert.equal(pace.n,n)
  for(let i=1;i<=40;i++)pace.sample(725+i*33,1,0,60,true,i)
  assert.equal(pace.hz,30)
  assert(pace.span>1200)
  assert.equal(pace.spare,0)
  pace.sample(1,1,0,60)
  assert.equal(pace.hz,40)
  assert.equal(pace.n,0)
})

test('invalid replacement validates before old clip sampling or cancelling the current timer',()=>{
  const h=new Clock()
  let calls=0
  const p=createPlayback({host:h,draw(){}})
  p.play({...clip,poseKey:i=>{calls++;return i}})
  const timer=h.timer
  assert.throws(()=>p.play({},{matchPhase:true}),/Invalid clip/)
  assert.equal(calls,1)
  assert.equal(h.timer,timer)
  assert.throws(()=>createTimeline({...clip,loop:'false'}))
  assert.throws(()=>createTimeline(clip,{repeat:1}))
  assert.throws(()=>createTimeline(clip,{from:{},blendMs:10}))
  p.dispose()
})

const tiny={count:4,maxBytes:1,fps:40}
function dynamic(host,options){
  return createDynamicPlayer({clips:[tiny,tiny],clock:()=>host.now(),
    request:f=>host.requestAnimationFrame(f),cancel:id=>host.cancelAnimationFrame(id),...options})
}
const scene=()=>({render:i=>Uint8Array.of(i),present(){},compose(){}})

for(const phase of ['render','present','compose']){
  test('dynamic retries '+phase+' faults, closes once on fatal and can show a new scene',()=>{
    const h=new Clock(),events=[]
    let closed=0,bad=true
    const p=dynamic(h,{open:()=>({...scene(),[phase](i){if(bad)fail();return Uint8Array.of(i)},
      close(){closed++}}),onError:(e,info)=>events.push([info.phase,info.fatal])})
    p.show()
    h.pulse(25)
    h.pulse(50)
    empty(h)
    assert.equal(closed,1)
    assert.deepEqual(events,[[phase,false],[phase,false],[phase,true]])
    assert(p.stats().stoppedByError)
    assert.equal(p.stats().lastError.message,'injected')
    bad=false
    p.show()
    h.pulse(75)
    assert(p.stats().draws>0)
    assert.equal(p.stats().stoppedByError,false)
    p.dispose()
    empty(h)
  })
}

test('dynamic speculative render and prepare faults disable only prefetch for this scene',()=>{
  for(const prefetch of ['prepare','render']){
    const h=new Clock(),events=[]
    let calls=0,bad=true
    const p=dynamic(h,{clips:[{...tiny,count:2,fps:60}],
      open:()=>({...scene(),render(i){
        if(prefetch==='render'&&i===1&&bad){bad=false;fail()}
        return Uint8Array.of(i)
      },prepare(){if(prefetch==='prepare')fail()},compose(){calls++}}),
      onError:(e,info)=>events.push([info.phase,info.fatal])})
    p.show()
    h.pulse(100)
    for(let i=1;i<=120;i++)h.pulse(100+i*1000/60)
    assert.deepEqual(events,[['warm',false]])
    assert(calls>110&&p.stats().draws>40)
    p.dispose()
    empty(h)
  }
})

test('dynamic reentry during render/close cannot draw or leak a stale scene',()=>{
  const h=new Clock(),frames=[],closed=[]
  let restart=true
  const p=dynamic(h,{open:(c,id)=>({...scene(),render(i){
    if(restart){restart=false;p.select(1)}
    return Uint8Array.of(i)
  },present(){frames.push(id)},close(){closed.push(id);if(id===1)p.dispose()}})})
  p.show()
  h.pulse(25)
  assert.deepEqual(frames,[1,1])
  assert.equal(p.stats().filled,2)
  p.invalidate()
  assert.deepEqual(closed,[0,1])
  empty(h)
})

for(const sync of [false,true]){
  for(const phase of ['paint','flush','onSubmit']){
    test('direct '+(sync?'RAF':'timer')+' failures in '+phase+' stop safely after three errors',()=>{
      const host=new Clock(),events=[]
      if(!sync)host.requestAnimationFrame=null
      let bad=true,paints=0
      const fault=s=>{if(bad&&s===phase)fail()}
      const p=createDirectShowcase({flush(){fault('flush')}},()=>{paints++;fault('paint')},
        {host,onSubmit(){fault('onSubmit')},onError(e,info){events.push([info.phase,info.fatal]);fail()}})
      p.show()
      for(let i=1;i<=3;i++){
        if(sync&&i>1)host.pulse(i*25)
        if(host.timer)host.wake()
      }
      empty(host)
      assert.deepEqual(events,[[phase,false],[phase,false],[phase,true]])
      assert.equal(paints,3)
      assert(p.stats().stoppedByError)
      assert.equal(p.stats().lastError.message,'injected')
      bad=false
      p.show()
      if(sync)host.wake()
      assert.equal(paints,4)
      p.dispose()
      empty(host)
    })
  }
}

test('direct supports standard canvas without flush, and disposal from flush cancels onSubmit',()=>{
  const host=new Clock(),ctx={}
  let submissions=0
  const p=createDirectShowcase(ctx,()=>{},{host,onSubmit(){submissions++}})
  p.show()
  host.wake()
  assert.equal(submissions,1)
  ctx.flush=()=>p.dispose()
  host.pulse(45)
  host.wake()
  assert.equal(submissions,1)
  empty(host)
})

test('optional display registration can fail without losing timer ownership',()=>{
  for(const direct of [false,true]){
    const host=new Clock(),errors=[]
    host.requestAnimationFrame=fail
    const options={host,onError:(e,info)=>errors.push(info.phase)}
    let calls=0
    const paint=()=>{calls++}
    const p=direct?createDirectShowcase({},paint,options):createPlayback({...options,draw:paint})
    if(direct)p.show()
    else p.play(clip)
    host.advance(500)
    assert.deepEqual(errors,['requestAnimationFrame'])
    assert(calls>15)
    p.dispose()
    empty(host)
  }
})

test('lost timer service reports fatal once and cancels the display observer',()=>{
  for(const direct of [false,true]){
    const host=new Clock(),errors=[]
    host.setTimeout=fail
    const options={host,onError:(e,info)=>errors.push([info.phase,info.fatal])}
    const p=direct?createDirectShowcase({},()=>{},options):createPlayback({...options,draw(){}})
    if(direct)p.show()
    else p.play(clip)
    assert.deepEqual(errors,[['setTimeout',true]])
    assert(p.stats().stoppedByError)
    empty(host)
    p.dispose()
  }
})

test('a thrown callback after hide or a new play cannot schedule or report against the replacement',()=>{
  for(const action of ['hide','play']){
    const host=new Clock(),errors=[],submitted=[]
    const p=createPlayback({host,draw(f){
      if(!f.clip.id){
        if(action==='play')p.play({...clip,id:1})
        else p.hide()
        fail()
      }
    },onSubmit:f=>submitted.push(f.clip.id),onError:e=>errors.push(e)})
    p.play(clip)
    host.advance(150)
    assert.equal(errors.length,0)
    if(action==='play')assert(submitted.length>3&&submitted.every(id=>id===1))
    else empty(host)
    p.dispose()
  }
})

test('a slow draw counts against the work budget even when its cost is over 600ms',()=>{
  const host=new Clock()
  let resets=0
  const p=createPlayback({host,adaptive:true,draw(){host.nowMs+=700},onReset(){resets++}})
  p.play(clip)
  host.wake()
  assert.equal(p.hz,15)
  assert.equal(resets,1)
  p.dispose()
})

test('dynamic disposal while opening or setting a label closes the borrowed scene exactly once',()=>{
  for(const phase of ['open','update']){
    const h=new Clock()
    let closes=0
    const p=dynamic(h,{open(){
      if(phase==='open')p.dispose()
      return {...scene(),close(){closes++}}
    },update(){if(phase==='update')p.dispose()}})
    p.show()
    assert.equal(closes,1)
    empty(h)
  }
})

test('a restarted clock and show or invalidate coalesce into one cache reset',()=>{
  for(const hide of [false,true]){
    const h=new Clock()
    let resets=0
    const p=createPlayback({host:h,adaptive:true,draw(){},onReset(){resets++}})
    p.play(clip)
    h.advance(1000)
    if(hide)p.hide()
    const before=resets
    h.nowMs=0
    if(hide)p.show()
    else p.invalidate()
    h.advance(200)
    assert.equal(resets,before+1)
    assert.equal(p.elapsedMs,1200)
    assert.equal(p.hz,40)
    p.dispose()
  }
})

test('pressure delivered from a hot presentation preserves the cold deadline',t=>{
  const h=new Clock()
  t.mock.method(globalThis,'setTimeout',(fn,ms)=>h.setTimeout(fn,ms))
  t.mock.method(globalThis,'clearTimeout',id=>h.clearTimeout(id))
  let trim=false
  const p=dynamic(h,{open:()=>({render:i=>Uint8Array.of(i),present(){
    if(trim){trim=false;p.pressure()}
  }})})
  p.show()
  h.advance(100)
  assert(p.stats().hot)
  trim=true
  h.pulse(125)
  assert(p.stats().blocked)
  const before=p.stats().draws
  h.advance(250)
  assert(p.stats().draws>before)
  p.dispose()
  empty(h)
})
