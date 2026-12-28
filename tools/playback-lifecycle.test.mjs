import test from 'node:test'
import assert from 'node:assert/strict'
import {createPlayback,createTimeline} from '../lib/playback.js'
import {FramePacer} from '../lib/pacing.js'
import {createDynamicPlayer} from '../lib/dynamic.js'
import {createDirectShowcase} from '../lib/rg-direct.js'
import {Clock,plane,eyeKernel} from './playback-fixtures.mjs'
import {createEyePlayback} from '../examples/characters/misa-eye-v3/playback.js'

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

for(const actor of ['timeline','eye'])for(const fault of ['request','cancel','off','partial','missing','call']){
  test(actor+' keeps the timer on optional frame failure: '+fault,()=>{
    const host=new Clock(),errors=[],reads=[0,0]
    let submits=0
    if(fault==='missing')host.requestAnimationFrame=host.cancelAnimationFrame=undefined
    else Object.defineProperties(host,{
      requestAnimationFrame:{get(){
        reads[0]++
        if(fault==='request')throw Error('denied request')
        if(fault==='off')return null
        return function(){assert.equal(this,host);throw Error('frame call')}
      }},
      cancelAnimationFrame:{get(){
        reads[1]++
        if(fault==='off'||fault==='cancel')throw Error('denied cancel')
        return fault==='partial'?undefined:assert.fail
      }}
    })
    const options={host,hz:40,onSubmit(){submits++},onError:(e,i)=>errors.push([i.phase,i.fatal,e.message])}
    const p=actor==='eye'?createEyePlayback(plane(),eyeKernel(),options):createPlayback({...options,draw(){}})
    try{
      p.play(actor==='eye'?6:clip)
      host.wake(25)
      assert.equal(submits,2)
      assert.deepEqual(errors,fault==='call'?[['requestAnimationFrame',false,'frame call']]:[])
      assert.deepEqual(reads,fault==='missing'?[0,0]:[1,+!['request','off'].includes(fault)])
    }finally{p.dispose()}
    empty(host)
  })
}

for(const id of [0,Object.freeze({})]){
  test('one read per frame endpoint keeps the native receiver and '+(id?'object':'zero')+' handle',()=>{
    const host=new Clock(),reads=[0,0],errors=[],dropped=[],wakes=[]
    let draws=0
    Object.defineProperties(host,{
      requestAnimationFrame:{get(){
        if(++reads[0]>1)throw Error('request read twice')
        return function(fn){assert.equal(this,host);wakes.push(fn);return id}
      }},
      cancelAnimationFrame:{get(){
        if(++reads[1]>1)throw Error('cancel read twice')
        return function(handle){assert.equal(this,host);dropped.push(handle);wakes[0]()}
      }}
    })
    const p=createPlayback({host,hz:40,draw(){draws++},onError:e=>errors.push(e.message)})
    p.play(clip)
    const oldTimer=host.timer.fn
    p.hide()
    assert.equal(host.timer,null)
    p.show()
    const nextTimer=host.timer
    host.nowMs=25
    oldTimer()
    wakes[0]?.()
    assert.equal(host.timer,nextTimer)
    assert.equal(draws,2)
    assert.deepEqual(errors,[])
    assert.equal(wakes.length,2)
    wakes[1]()
    assert.equal(draws,3)
    p.dispose()
    for(const fn of wakes)fn()
    assert.equal(draws,3)
    assert.deepEqual(reads,[1,1])
    assert.equal(dropped.length,2)
    assert(dropped.every(value=>value===id))
    empty(host)
  })
}

test('a denied required timer or a failed draw is not an optional display probe',()=>{
  const host=new Clock()
  Object.defineProperty(host,'setTimeout',{get(){throw Error('timer denied')}})
  assert.throws(()=>createPlayback({host,draw(){}}),/timer denied/)
  const timer=new Clock(),seen=[]
  timer.requestAnimationFrame=null
  const p=createPlayback({host:timer,draw(){throw Error('draw failed')},onError:(e,i)=>seen.push([i.phase,e.message])})
  p.play(clip)
  assert.deepEqual(seen,[['draw','draw failed']])
  p.dispose()
  empty(timer)
})

// A getter can be consumable. A method on the same host can be changed
// while the callback is pending, including by overriding its prototype.
for(const target of ['requestAnimationFrame','cancelAnimationFrame']){
  test('live '+target+' coexists with the other endpoint being single-read',()=>{
    const host=new Clock(),log=[],errors=[],opening=target==='requestAnimationFrame'
    const key=opening?'cancelAnimationFrame':'requestAnimationFrame'
    const kept=host[key],replace=host[target]
    let reads=0
    Object.defineProperty(host,key,{get(){
      if(++reads>1)throw Error('one read only')
      return kept
    }})
    const p=createPlayback({host,hz:40,draw:f=>{log.push(f.clip.id)},onError:e=>errors.push(e)})
    p.play({...clip,id:0})
    const old=host.raf,stale=host.timer.fn
    host[target]=function(arg){
      assert.equal(this,host)
      delete this[target]
      if(opening)p.dispose()
      const id=replace.call(this,arg)
      if(!opening)p.play({...clip,id:6})
      return id
    }
    p.play({...clip,id:1})
    const next=host.raf,alarm=host.timer
    old();stale()
    assert.equal(next,host.raf)
    assert.equal(alarm,host.timer)
    assert.deepEqual(log,opening?[0,1]:[0,6])
    assert.equal(p.stats().state,opening?'disposed':'running')
    assert.equal(!!next,!opening)
    p.dispose()
    empty(host)
    assert.equal(reads,1)
    assert.deepEqual(errors,[])
  })
}
for(const id of [0,Object.freeze({})]){
  test('a replacement pair owns only its own '+(id?'object':'zero')+' handle',()=>{
    const host=new Clock(),log=[],wakes=[],errors=[]
    const install=name=>{
      host.requestAnimationFrame=function(fn){
        assert.equal(this,host)
        log.push(name+'+')
        wakes.push(fn)
        return id
      }
      host.cancelAnimationFrame=function(handle){
        assert.equal(this,host)
        assert.equal(handle,id)
        log.push(name+'-')
      }
    }
    install('a')
    const p=createPlayback({host,hz:40,draw(){},onError:e=>errors.push(e)})
    p.play(clip)
    install('b')
    p.hide()
    p.show()
    wakes[0]()
    host.requestAnimationFrame=null
    host.cancelAnimationFrame=null
    p.hide()
    p.show()
    assert(host.timer)
    p.dispose()
    for(const fn of wakes)fn()
    empty(host)
    assert.deepEqual(log,['a+','a-','b+','b-'])
    assert.deepEqual(errors,[])
  })
}
test('a replacement request failure disables only display pulses',()=>{
  const host=new Clock(),errors=[]
  let draws=0
  const p=createPlayback({host,hz:40,draw(){draws++},onError:(e,i)=>errors.push([e.message,i.fatal])})
  p.play(clip)
  host.requestAnimationFrame=()=>{throw Error('replaced')}
  p.hide()
  p.show()
  const count=draws
  host.wake()
  assert(draws>count)
  assert.deepEqual(errors,[['replaced',false]])
  p.dispose()
  empty(host)
})

test('a late frame registration returns to its own cancellation endpoint after teardown',()=>{
  const host=new Clock(),token=Object.freeze({}),log=[],errors=[]
  const p=createPlayback({host,hz:40,draw(){log.push('draw')},onError:e=>errors.push(e)})
  let stale
  host.requestAnimationFrame=function(fn){
    stale=fn
    this.requestAnimationFrame=()=>{throw Error('wrong queue')}
    this.cancelAnimationFrame=()=>log.push('wrong drop')
    p.dispose()
    return token
  }
  host.cancelAnimationFrame=id=>log.push(id)
  p.play(clip)
  stale()
  empty(host)
  assert.deepEqual(log,['draw',token])
  assert.equal(p.stats().state,'disposed')
  assert.deepEqual(errors,[])
})

test('a throwing cancellation replacement cannot wake a retired display callback',()=>{
  const host=new Clock(),errors=[]
  let draws=0,drops=0
  const p=createPlayback({host,hz:40,draw(){draws++},onError:e=>errors.push(e)})
  p.play(clip)
  const stale=host.raf
  host.cancelAnimationFrame=function(){
    drops++
    this.raf=null
    stale()
    throw Error('retired')
  }
  p.hide()
  stale()
  assert.equal(draws,1)
  assert.equal(drops,1)
  empty(host)
  p.dispose()
  assert.deepEqual(errors,[])
})


// Values obtained from a custom draw can run user code just like draw itself.
for(const field of ['then','hit','poseKey','unchanged','distance','warmed']){
  test('draw result '+field+' cannot publish after its owner is superseded',()=>{
    for(const action of ['play','hide','dispose']){
      const host=new Clock(),metrics=[],notices=[],reads=[],paints=[],trace=[]
      const next={count:8,fps:40,poseKey:i=>i===0?2:1}
      const first={...next,poseKey:i=>i+1}
      let cut=false
      const p=createPlayback({host,hz:40,draw(f){
        paints.push(f.poseKey)
        const value={hit:true,poseKey:f.poseKey,distance:0,unchanged:false,warmed:false}
        if(cut||field==='warmed'&&f.row===0)return value
        return new Proxy(value,{get(t,k){
          reads.push(k)
          if(!cut&&k===field){
            cut=true
            if(action==='play')p.play(next)
            else p[action]()
          }
          return t[k]
        }})
      },metrics:{input(){},submit:(at,key)=>metrics.push(key)},
        onSubmit:(f,s)=>notices.push([f.clip===next,s.poseKey]),
        trace:{now:()=>host.nowMs,span(){},submit:(at,k)=>trace.push(k)},warm(){}})
      p.play(first)
      if(field==='warmed')host.wake()
      assert(cut)
      assert.equal(reads.at(-1),field)
      const done=field==='warmed'?[1,2]:field==='distance'?[1]:[]
      const submitted=[...done,...(action==='play'?[2]:[])]
      assert.deepEqual(metrics,submitted)
      assert.deepEqual(trace,submitted)
      assert.equal(p.stats().submissions,submitted.length)
      assert.equal(p.stats().lookups,submitted.length)
      assert.deepEqual(notices,[...(field==='warmed'?[[false,1],[false,2]]:[]),
        ...(action==='play'?[[true,2]]:[])])
      assert.equal(p.stats().errors,0)
      assert.equal(p.stats().warms,0)
      if(action==='play'){
        host.wake()
        assert.deepEqual(paints.slice(-2),[2,1])
        assert.equal(p.stats().skipped,0)
        assert.deepEqual(notices.at(-1),[true,1])
      }else{
        empty(host)
        assert.equal(p.stats().state,action==='hide'?'hidden':'disposed')
      }
      p.dispose()
      empty(host)
    }
  })
}

test('draw result reads each getter once with its receiver and preserves falsy values and held results',()=>{
  const host=new Clock(),notices=[],metrics=[],warm=[],seen=[]
  const p=createPlayback({host,hz:40,draw(f){
    const hit=f.row!==2
    const data={then:undefined,hit,poseKey:f.row===0?0:f.row,distance:0,warmed:false,unchanged:false}
    const keys=new Set()
    seen.push(keys)
    const wrapper=new Proxy(data,{get(t,k,self){
      assert.equal(self,wrapper)
      assert(!keys.has(k),k)
      keys.add(k)
      return t[k]
    }})
    return wrapper
  },metrics:{input(){},submit:(at,key,{hit})=>metrics.push([at,key,hit])},
    warm:f=>warm.push(f.row),onSubmit:(f,s)=>notices.push(s)})
  p.play({...clip,fps:40})
  host.wake()
  host.wake()
  assert.equal(p.stats().errors,0)
  assert.deepEqual(metrics,[[0,0,true],[25,1,true],[50,2,false]])
  assert.deepEqual(notices.map(s=>[s.at,s.poseKey,s.hit,s.distance]),metrics.map(a=>[...a,0]))
  assert.deepEqual(warm,[2])
  assert.deepEqual(seen.map(s=>s.has('warmed')),[false,true,false])
  assert.equal(p.stats().hits,2)
  assert.equal(p.stats().lookups,3)
  p.dispose()
  empty(host)
})

for(const field of ['distance','warmed']){
  test('draw result '+field+' warm failure leaves the painted frame running',()=>{
    const host=new Clock(),events=[],bad=Error(field)
    let reads=0
    const p=createPlayback({host,hz:40,draw(){return {hit:true,get [field](){reads++;throw bad}}},
      warm(){assert.fail('ineligible')},onError:(e,s)=>events.push([e,s.phase,s.fatal,s.consecutive])})
    p.play({...clip,fps:40})
    assert.equal(reads,0)
    host.wake()
    host.wake()
    assert.equal(reads,1)
    assert.deepEqual(events,[[bad,'warm',false,0]])
    assert.equal(p.stats().warmBlocked,true)
    assert.equal(p.stats().errors,1)
    assert.equal(p.stats().submissions,3)
    assert.equal(p.stats().warms,0)
    assert.equal(p.stats().state,'running')
    p.dispose()
    empty(host)
  })
}

test('draw result distance required by the observer reports once after each completed submit',()=>{
  const host=new Clock(),events=[],keys=[]
  let reads=0
  const p=createPlayback({host,hz:40,draw(){return {hit:true,get distance(){reads++;throw Error('bad')}}},
    warm(){assert.fail('ineligible')},metrics:{input(){},submit:(at,key)=>keys.push(key)},
    onSubmit(){assert.fail('missing distance')},onError:(e,s)=>events.push([e.message,s.phase,s.fatal])})
  p.play({...clip,fps:40})
  host.wake()
  host.wake()
  assert.deepEqual(events,[false,false,true].map(fatal=>['bad','onSubmit',fatal]))
  assert.deepEqual(keys,[0,1,2])
  assert.equal(reads,3)
  assert.equal(p.stats().submissions,3)
  assert.equal(p.stats().state,'error')
  empty(host)
  p.dispose()
})

test('draw result thenable detection reads once and drains rejection with its original receiver',async()=>{
  const host=new Clock(),errors=[]
  let reads=0,called=0
  const job={get then(){
    reads++
    return function(ok,no){
      if(this===job)called++
      no(Error('late'))
    }
  }}
  const p=createPlayback({host,hz:40,draw:()=>job,onError:(e,s)=>errors.push([s.phase,e.message])})
  p.play(clip)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(reads,1)
  assert.equal(called,1)
  assert.deepEqual(errors,[['draw','Prepare asynchronously before draw']])
  assert.equal(p.stats().submissions,0)
  p.dispose()
  empty(host)
})

test('draw result returned frame and stale fallback never read a getter a second time',()=>{
  for(const alias of [false,true]){
    const host=new Clock(),notices=[]
    let count=0
    const p=createPlayback({host,hz:40,draw(f){
      Object.defineProperty(f,'poseKey',{get(){count++}})
      if(alias)return f
      return {get poseKey(){p.hide();return null}}
    },onSubmit:(f,s)=>notices.push(s.poseKey)})
    p.play(clip)
    assert.equal(count,alias?1:0)
    assert.deepEqual(notices,alias?[undefined]:[])
    assert.equal(p.stats().errors,0)
    p.dispose()
    empty(host)
  }
})

test('draw result obsolete then cannot reenter, and a native rejected promise is still drained',async()=>{
  for(const mode of ['inDraw','inGetter','native']){
    const host=new Clock(),events=[]
    const p=createPlayback({host,hz:40,draw(){
      if(mode!=='inGetter')p.hide()
      if(mode==='native')return Promise.reject(Error('late'))
      return {get then(){
        events.push('getter')
        p.hide()
        return ok=>{events.push('late');ok()}
      }}
    }})
    p.play(clip)
    await new Promise(resolve=>setImmediate(resolve))
    assert.deepEqual(events,mode==='inGetter'?['getter']:[])
    assert.equal(p.stats().state,'hidden')
    assert.equal(p.stats().errors,0)
    empty(host)
    p.dispose()
  }
})

test('draw result warm and notification accessors that revoke ownership then throw cannot poison a successor',()=>{
  for(const field of ['hit','distance','warmed']){
    const host=new Clock(),notices=[],errors=[]
    const next={fps:40,count:8,poseKey:i=>7-i}
    const p=createPlayback({host,hz:40,draw(f){
      if(f.clip===next)return {hit:true}
      return {hit:true,get [field](){p.play(next);throw Error('retired')}}
    },warm(){},onSubmit:(f,s)=>notices.push(s.poseKey),onError:e=>errors.push(e)})
    p.play({...clip,fps:40})
    if(field==='warmed')host.wake()
    host.wake()
    assert.deepEqual(notices,field==='warmed'?[0,1,7,6]:[7,6])
    assert.deepEqual(errors,[])
    assert.equal(p.stats().errors,0)
    assert.equal(p.stats().warmBlocked,false)
    p.dispose()
    empty(host)
  }
})

test('draw result observer replacement retains only the facts that already ran',()=>{
  for(const stage of ['metrics','notice']){
    const host=new Clock(),notices=[],metrics=[],span=[],submits=[]
    const next={fps:40,count:8,poseKey:i=>8-i}
    const p=createPlayback({host,hz:40,draw(){return {hit:true}},
      trace:{now:()=>host.nowMs,submit:(at,k)=>submits.push(k),span:k=>{if(k==='callback')span.push(k)}},
      metrics:{input(){},submit(at,k){metrics.push(k);if(k===0&&stage==='metrics')p.play(next)}},
      onSubmit(f,s){notices.push(s.poseKey);if(s.poseKey===0&&stage==='notice')p.play(next)}})
    p.play(clip)
    assert.deepEqual(metrics,[0,8])
    assert.deepEqual(submits,[0,8])
    assert.deepEqual(notices,stage==='metrics'?[8]:[0,8])
    assert.deepEqual(span,['callback'])
    assert.equal(p.stats().submissions,2)
    host.wake()
    assert.equal(notices.at(-1),7)
    p.dispose()
    empty(host)
  }
})

test('draw result rejection handler does not inspect properties of a callable proxy',async()=>{
  const host=new Clock(),events=[],errors=[]
  const then=new Proxy(function(resolve,reject){
    events.push(this===value?'receiver':'wrong')
    reject(Error('late'))
  },{get(t,k){events.push(k);throw Error('unexpected property')}})
  const value={then}
  const player=createPlayback({host,draw:()=>value,onError:(e,s)=>errors.push([s.phase,e.message])})
  player.play(clip)
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(errors,[['draw','Prepare asynchronously before draw']])
  assert.deepEqual(events,['receiver'])
  assert.equal(player.stats().submissions,0)
  player.dispose()
  empty(host)
})
