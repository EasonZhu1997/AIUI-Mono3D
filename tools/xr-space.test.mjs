import test from 'node:test'
import assert from 'node:assert/strict'
import {spaceSupport,createSpaceSession,spaceCamera,createDemandLoop} from '../lib/xr-space.js'
import {SceneCamera} from '../lib/camera.js'

function fakeSession({layerFails=false,delay=null}={}){
  const l=new Map(),log=[]
  const s={
    log,inputSources:[],enabled:null,
    addEventListener(t,f){l.set(t,f)},removeEventListener(t,f){if(l.get(t)===f)l.delete(t)},
    fire(t,e){l.get(t)?.(e)},
    async requestPageLayer(){
      log.push('layer')
      if(delay)await delay
      if(layerFails)throw Error('layer failed')
      return {id:'layer'}
    },
    updateRenderState(o){log.push(['render',o])},
    async end(){log.push('end');l.get('end')?.()},
    listeners:l
  }
  return s
}
function fakeNav(session,{reject,gate}={}){
  const calls=[]
  return {calls,xr:{
    isSessionSupported:async m=>m==='immersive-ar',
    async requestSession(mode,options){
      calls.push([mode,options])
      if(gate)await gate
      if(reject)throw Object.assign(Error('denied'),{name:reject})
      return session
    }}}
}

test('support probe reports modes and never throws',async()=>{
  assert.deepEqual(await spaceSupport({}),{available:false,immersive:false,inline:false,reason:'no-xr'})
  assert.deepEqual(await spaceSupport(null),{available:false,immersive:false,inline:false,reason:'no-xr'})
  assert.deepEqual(await spaceSupport({xr:{requestSession(){},isSessionSupported:async m=>m==='inline'}}),
    {available:true,immersive:false,inline:true,reason:null})
  assert.deepEqual(await spaceSupport({xr:{requestSession(){},isSessionSupported:async()=>{throw Error('x')}}}),
    {available:false,immersive:false,inline:false,reason:'unsupported'})
  assert.equal((await spaceSupport({xr:{requestSession(){}}})).reason,'unprobed')
  const throwing={get xr(){throw Error('no')}}
  assert.equal((await spaceSupport(throwing)).available,false)
  const unavailable={xr:{get requestSession(){throw Error('unavailable')}}}
  assert.equal((await spaceSupport(unavailable)).available,false)
  assert.equal(await createSpaceSession({navigator:unavailable}).enter(),false)
  assert.equal((await spaceSupport({xr:{requestSession(){},get isSessionSupported(){throw Error('denied')}}})).available,false)
})

test('enter attaches the page layer; end event clears state, including system Back',async()=>{
  const s=fakeSession(),nav=fakeNav(s),changes=[]
  const space=createSpaceSession({navigator:nav,onChange:c=>changes.push(c.state)})
  assert.equal(await space.enter(),true)
  assert.deepEqual(nav.calls,[['immersive-ar',undefined]])
  assert.equal(space.active,true)
  assert.deepEqual(s.log,['layer',['render',{baseLayer:{id:'layer'}}]])
  assert.equal(await space.enter(),false,'no duplicate request while active')
  s.fire('end')   // system Back
  assert.equal(space.state,'idle')
  assert.deepEqual(changes,['entering','active','idle'])
  assert.equal(space.session,null)
})

test('denied, unsupported or throwing hosts keep the ordinary page',async()=>{
  const errors=[]
  const space=createSpaceSession({navigator:fakeNav(null,{reject:'NotAllowedError'}),onError:e=>errors.push(e.name)})
  assert.equal(await space.enter(),false)
  assert.equal(space.state,'idle')
  assert.deepEqual(errors,['NotAllowedError'])
  const none=createSpaceSession({navigator:{},onError:e=>errors.push(e.message)})
  assert.equal(await none.enter(),false)
  assert.equal(errors.at(-1),'WebXR is unavailable')
  // A thrown onError must not leave the machine stuck.
  const bad=createSpaceSession({navigator:fakeNav(null,{reject:'SecurityError'}),onError(){throw Error('ui')}})
  assert.equal(await bad.enter(),false)
  assert.equal(bad.state,'idle')
  assert.equal(await bad.enter(),false)
})

test('a failed layer ends the session and returns to the page',async()=>{
  const s=fakeSession({layerFails:true}),errors=[]
  const space=createSpaceSession({navigator:fakeNav(s),onError:e=>errors.push(e.message)})
  assert.equal(await space.enter(),false)
  assert(s.log.includes('end'))
  assert.equal(space.state,'idle')
  assert.deepEqual(errors,['layer failed'])
  assert.equal(space.session,null)
})

test('exit ends once and is safe if the end event never comes',async()=>{
  const s=fakeSession()
  s.end=async()=>{s.log.push('end')}   // host that does not fire 'end'
  const space=createSpaceSession({navigator:fakeNav(s)})
  assert.equal(await space.enter(),true)
  assert.equal(await space.exit(),true)
  assert.equal(space.state,'idle')
  assert.equal(s.log.filter(x=>x==='end').length,1)
  assert.equal(await space.exit(),false)
})

test('unload while the host is still asking releases the late session',async()=>{
  let open
  const gate=new Promise(r=>{open=r}),s=fakeSession(),nav=fakeNav(s,{gate})
  const space=createSpaceSession({navigator:nav})
  const pending=space.enter()
  await space.dispose()
  open()
  assert.equal(await pending,false)
  assert(s.log.includes('end'))
  assert(!s.log.includes('layer'))
  assert.equal(space.state,'idle')
})

test('system Back during layer attach cancels the entry without attaching',async()=>{
  let open
  const delay=new Promise(r=>{open=r}),s=fakeSession({delay})
  const space=createSpaceSession({navigator:fakeNav(s)})
  const pending=space.enter()
  while(!s.log.includes('layer'))await Promise.resolve()
  s.fire('end')
  open()
  assert.equal(await pending,false)
  assert(!s.log.some(x=>Array.isArray(x)&&x[0]==='render'))
  assert.equal(space.state,'idle')
})

test('exit button overlay: optional by default, required on request, skipped when unmounted',async()=>{
  const root={id:'controls'}
  let nav=fakeNav(fakeSession())
  await createSpaceSession({navigator:nav,overlay:{root:()=>root}}).enter()
  assert.deepEqual(nav.calls[0][1],{optionalFeatures:['dom-overlay'],domOverlay:{root}})
  nav=fakeNav(fakeSession())
  await createSpaceSession({navigator:nav,overlay:{root:()=>root,required:true}}).enter()
  assert.deepEqual(nav.calls[0][1],{requiredFeatures:['dom-overlay'],domOverlay:{root}})
  nav=fakeNav(fakeSession())
  await createSpaceSession({navigator:nav,overlay:{root:()=>null}}).enter()
  assert.equal(nav.calls[0][1],undefined)
})

test('inline mode carries the field of view in radians and the Ring feature',async()=>{
  const s=fakeSession(),nav=fakeNav(s),seen=[]
  const target={dispatch:(t,v)=>{seen.push([t,v]);return true}}
  const space=createSpaceSession({navigator:nav,mode:'inline',fieldOfView:60,ring:true,target})
  assert.equal(await space.enter(),true)
  assert.deepEqual(nav.calls[0],['inline',{optionalFeatures:['rokid-ring']}])
  assert.equal(s.log[1][1].inlineVerticalFieldOfView,Math.PI/3)
  const source={handedness:'right'}
  s.inputSources=[source]
  s.fire('select',{inputSource:source})
  assert.deepEqual(seen,[['confirm',undefined]])
  s.fire('end')
  assert(!s.listeners.has('select'))
  s.fire('select',{inputSource:source})
  assert.equal(seen.length,1)
})

test('invalid options are rejected before any request',()=>{
  for(const o of [{mode:'vr'},{fieldOfView:60},{mode:'inline',fieldOfView:0},{mode:'inline',fieldOfView:180},
    {ring:true},{ring:true,mode:'inline'},{overlay:{}},{mode:'immersive-ar',ring:true,target:{dispatch(){}}}])
    assert.throws(()=>createSpaceSession(o),RangeError,JSON.stringify(o))
})

test('space camera freezes the head view, then restores the previous mode',()=>{
  const camera=new SceneCamera({simulation:true})
  camera.show()
  camera.setMode('simulate')
  const hold=spaceCamera(camera)
  const before=camera.calibration
  assert.equal(hold.enter(),true)
  assert.equal(camera.mode,'fixed')
  assert.equal(camera.state,'fixed')
  assert(camera.calibration>before)
  assert.equal(hold.enter(),false)
  assert.equal(hold.leave(),true)
  assert.equal(camera.mode,'simulate')
  assert.equal(hold.leave(),false)
  const fixed=new SceneCamera()
  const noop=spaceCamera(fixed)
  const c=fixed.calibration
  noop.enter();noop.leave()
  assert.equal(fixed.calibration,c,'a fixed camera is not recalibrated')
  assert.throws(()=>spaceCamera({}),TypeError)
})

function frames(){
  let t=0,next=null,count=0
  return {
    raf:f=>{assert.equal(next,null,'overlapping frame request');next=f;return ++count},
    caf:()=>{next=null},
    now:()=>t,
    get pending(){return next!=null},
    step(ms=16){t+=ms;const f=next;next=null;f?.(t)},
    set time(v){t=v}
  }
}

test('demand loop draws on invalidate and on animation, sleeps when idle',()=>{
  const f=frames(),draws=[]
  let animating=false
  const loop=createDemandLoop({draw:t=>draws.push(t),animated:()=>animating,raf:f.raf,caf:f.caf,now:f.now,fps:20})
  loop.start()
  f.step()
  assert.equal(draws.length,1)
  assert.equal(f.pending,false,'idle after one content draw: no frame request pending')
  assert.equal(loop.sleeping,true)
  for(let i=0;i<100;i++)f.step()   // a turned head produces no call at all
  assert.equal(draws.length,1)
  loop.invalidate()
  assert.equal(f.pending,true)
  f.step()
  assert.equal(draws.length,2)
  animating=true
  loop.wake()
  const before=draws.length
  for(let i=0;i<20;i++)f.step(16)    // 320 ms at 20 fps = about 6 draws
  assert(draws.length-before>=5&&draws.length-before<=7,String(draws.length-before))
  animating=false
  f.step(60)
  assert.equal(f.pending,false)
  assert.equal(loop.stats().errors,0)
  loop.stop()
})

test('demand loop stops on a draw error and on stop(), and can restart',()=>{
  const f=frames(),errors=[]
  let boom=true,n=0
  const loop=createDemandLoop({draw(){n++;if(boom)throw Error('raster')},animated:()=>true,raf:f.raf,caf:f.caf,now:f.now,onError:e=>errors.push(e.message)})
  loop.start()
  f.step()
  assert.deepEqual(errors,['raster'])
  assert.equal(loop.running,false)
  assert.equal(f.pending,false)
  boom=false
  loop.start()
  f.step(40)
  assert.equal(n,2)
  loop.stop()
  assert.equal(f.pending,false)
  loop.invalidate()
  assert.equal(f.pending,false,'stopped loop ignores invalidate')
  assert.throws(()=>createDemandLoop({draw(){},raf(){},caf(){},fps:0}),RangeError)
  assert.throws(()=>createDemandLoop({}),RangeError)
})

// ---- Session ownership, late completions and cleanup (0.22 pre-push review #7) ----
// An EventTarget session that counts its live listeners and end() calls.
class HostSession extends EventTarget{
  constructor({features,sources=[]}={}){super();this.ends=0;this.renders=0;this.live=new Map();this.enabledFeatures=features;this.inputSources=sources}
  addEventListener(type,f){this.live.set(type,(this.live.get(type)??0)+1);super.addEventListener(type,f)}
  removeEventListener(type,f){if(this.live.get(type))this.live.set(type,this.live.get(type)-1);super.removeEventListener(type,f)}
  count(type){return this.live.get(type)??0}
  async requestPageLayer(){return this.layer?this.layer.promise:{}}
  updateRenderState(){this.renders++}
  async end(){
    this.ends++
    if(this.endFails?.())throw Object.assign(Error('host end failed'),{name:'InvalidStateError'})
    this.dispatchEvent(new Event('end'))
  }
}
const pending=()=>Promise.withResolvers()
const host=(...replies)=>{
  const calls=[]
  return {calls,xr:{isSessionSupported:async()=>true,requestSession(mode,options){calls.push([mode,options]);return replies.shift()}}}
}
const flush=async()=>{for(let i=0;i<5;i++)await Promise.resolve()}

test('exit while the host is still asking cancels; the late session is ended unused',async()=>{
  const ask=pending(),s=new HostSession(),changes=[],errors=[]
  const c=createSpaceSession({navigator:host(ask.promise),onChange:x=>changes.push(x.state),onError:e=>errors.push(e)})
  const entry=c.enter()
  assert.equal(c.state,'entering')
  assert.equal(await c.exit(),true)
  assert.equal(c.state,'idle')
  ask.resolve(s)
  assert.equal(await entry,false)
  assert.deepEqual([s.ends,s.renders,s.count('end')],[1,0,0])
  assert.deepEqual(changes,['entering','idle'])
  assert.deepEqual(errors,[])
  assert.equal(c.error,null)
})

test('exit while the layer is pending ends that session once and never attaches it',async()=>{
  const s=new HostSession()
  s.layer=pending()
  const c=createSpaceSession({navigator:host(s)})
  const entry=c.enter()
  await flush()
  assert.equal(c.session,s)
  assert.equal(await c.exit(),true)
  assert.deepEqual([c.state,s.ends,s.count('end')],['idle',1,0])
  s.layer.resolve({})
  assert.equal(await entry,false)
  assert.equal(s.renders,0)
})

test('a stale failure cannot reset, report into or end a newer attempt',async()=>{
  const a=new HostSession(),b=new HostSession(),later=pending(),errors=[],changes=[]
  a.layer=pending()
  const c=createSpaceSession({navigator:host(a,later.promise),onError:e=>errors.push(e.message),onChange:x=>changes.push(x.state)})
  const first=c.enter()
  await flush()
  await c.exit()
  const second=c.enter()
  a.layer.reject(Error('old request denied'))
  assert.equal(await first,false)
  assert.equal(c.state,'entering','the newer request still owns the controller')
  later.resolve(b)
  assert.equal(await second,true)
  assert.deepEqual([c.state,c.error,errors,a.ends,a.count('end'),b.count('end')],['active',null,[],1,0,1])
  assert.deepEqual(changes,['entering','idle','entering','active'])
})

test('a stale success after re-entry is ended without a layer; the newer one attaches',async()=>{
  const a=new HostSession(),b=new HostSession(),oldAsk=pending()
  const c=createSpaceSession({navigator:host(oldAsk.promise,b)})
  const first=c.enter()
  await c.exit()
  assert.equal(await c.enter(),true)
  oldAsk.resolve(a)
  assert.equal(await first,false)
  assert.deepEqual([a.ends,a.renders,b.renders,c.session],[1,0,1,b])
})

test('a rejected end() keeps the session active and retryable; the error has phase exit',async()=>{
  const s=new HostSession(),errors=[],ended=[]
  let fails=1
  s.endFails=()=>fails-->0
  const c=createSpaceSession({navigator:host(s),onError:(e,phase)=>errors.push([e.name,phase]),onEnd:x=>ended.push(x)})
  assert.equal(await c.enter(),true)
  const exit=c.exit()
  assert.equal(c.state,'ending')
  assert.equal(c.exit(),exit,'a repeated exit returns the same pending result')
  assert.equal(await exit,false)
  assert.deepEqual([c.state,c.session,errors,s.count('end')],['active',s,[['InvalidStateError','exit']],1])
  assert.equal(await c.exit(),true)
  assert.deepEqual([c.state,s.ends,s.count('end'),ended],['idle',2,0,[s]])
  assert.equal(c.error,null)
  assert.equal(await c.exit(),false)
})

test('end() that resolves without an end event still releases once',async()=>{
  const s=new HostSession(),ended=[]
  s.end=async()=>{s.ends++}
  const c=createSpaceSession({navigator:host(s),onEnd:x=>ended.push(x)})
  await c.enter()
  assert.equal(await c.exit(),true)
  assert.deepEqual([c.state,s.ends,s.count('end'),ended.length],['idle',1,0,1])
  s.dispatchEvent(new Event('end'))
  assert.equal(ended.length,1)
})

test('unload during a failing end() never revives the session or reports after dispose',async()=>{
  const s=new HostSession(),gate=pending(),errors=[],changes=[]
  s.end=async()=>{s.ends++;await gate.promise;throw Error('late failure')}
  const c=createSpaceSession({navigator:host(s),onError:e=>errors.push(e),onChange:x=>changes.push(x.state)})
  await c.enter()
  const exit=c.exit()
  const unload=c.dispose()
  gate.resolve()
  assert.equal(await exit,false,'unload does not prove the rejected host end succeeded')
  await unload
  assert.deepEqual([c.state,errors.length,s.count('end')],['idle',0,0])
  assert.equal(s.ends,1,'dispose shares the pending end')
  assert.deepEqual(changes,['entering','active','ending','idle'])
  assert.equal(await c.enter(),false)
})

test('an old end promise cannot clear the pending exit of a newer session',async()=>{
  const a=new HostSession(),b=new HostSession(),old=pending(),next=pending()
  a.end=()=>{a.ends++;return old.promise}
  b.end=()=>{b.ends++;return next.promise}
  const c=createSpaceSession({navigator:host(a,b)})
  await c.enter()
  const first=c.exit()
  a.dispatchEvent(new Event('end'))
  assert.equal(await c.enter(),true)
  const second=c.exit()
  old.reject(Error('already ended'))
  assert.equal(await first,true)
  assert.equal(c.exit(),second)
  next.resolve()
  assert.equal(await second,true)
  assert.deepEqual([c.state,c.error,a.ends,b.ends],['idle',null,1,1])
})

test('reentrant exit joins the same end and an ending Ring cannot still confirm',async()=>{
  const source={},s=new HostSession({features:['rokid-ring'],sources:[source]}),gate=pending()
  s.end=()=>{s.ends++;return gate.promise}
  let nested,actions=0
  const c=createSpaceSession({navigator:host(s),mode:'inline',ring:true,
    target:{dispatch(){actions++;return true}},
    onChange:({state})=>{if(state==='ending')nested=c.exit()}})
  await c.enter()
  const exit=c.exit()
  assert.equal(nested,exit)
  s.dispatchEvent(Object.assign(new Event('select'),{inputSource:source}))
  assert.equal(actions,0)
  gate.resolve()
  assert.equal(await exit,true)
  assert.deepEqual([s.ends,s.count('select'),s.count('end')],[1,0,0])
})

test('every path removes the end listener: event, failure, cancel and unload',async()=>{
  const viaEvent=new HostSession()
  const c1=createSpaceSession({navigator:host(viaEvent)})
  await c1.enter();viaEvent.dispatchEvent(new Event('end'))
  const failed=new HostSession()
  failed.requestPageLayer=async()=>{throw Error('denied')}
  await createSpaceSession({navigator:host(failed)}).enter()
  const cancelled=new HostSession();cancelled.layer=pending()
  const c3=createSpaceSession({navigator:host(cancelled)})
  const e3=c3.enter();await flush();await c3.exit();cancelled.layer.resolve({});await e3
  const unloaded=new HostSession()
  const c4=createSpaceSession({navigator:host(unloaded)})
  await c4.enter();await c4.dispose()
  for(const s of [viaEvent,failed,cancelled,unloaded])assert.equal(s.count('end'),0)
  assert.deepEqual([failed.ends,cancelled.ends,unloaded.ends],[1,1,1])
})

test('the error is set before the idle notification of a failed entry',async()=>{
  const s=new HostSession(),seen=[]
  s.requestPageLayer=async()=>{throw Error('layer denied')}
  const c=createSpaceSession({navigator:host(s),onChange:x=>seen.push([x.state,c.error?.message??null])})
  assert.equal(await c.enter(),false)
  assert.deepEqual(seen,[['entering',null],['idle','layer denied']])
})

test('an exit requested from the active notification itself completes',async()=>{
  const s=new HostSession()
  let c
  c=createSpaceSession({navigator:host(s),onChange:x=>{if(x.state==='active')c.exit()}})
  assert.equal(await c.enter(),true)
  await flush()
  assert.deepEqual([c.state,s.ends,s.count('end')],['idle',1,0])
})

test('Ring ownership follows the granted feature, so one gesture uses one route',async()=>{
  const target={dispatch:()=>true},source={}
  const granted=new HostSession({features:['rokid-ring'],sources:[source]})
  const c1=createSpaceSession({navigator:host(granted),mode:'inline',ring:true,target})
  assert.equal(c1.ownsInput,false)
  await c1.enter()
  assert.deepEqual([c1.ownsInput,granted.count('select')],[true,1])
  await c1.exit()
  assert.deepEqual([c1.ownsInput,granted.count('select')],[false,0])
  // Requested but not granted: no select route, the Page keeps onRingEvent.
  const refused=new HostSession({features:[],sources:[source]})
  const c2=createSpaceSession({navigator:host(refused),mode:'inline',ring:true,target})
  await c2.enter()
  assert.deepEqual([c2.ownsInput,refused.count('select')],[false,0])
  // Unknown feature list: ownership follows the presence of an input source.
  const unknown=new HostSession({sources:[]})
  const c3=createSpaceSession({navigator:host(unknown),mode:'inline',ring:true,target})
  await c3.enter()
  assert.deepEqual([c3.ownsInput,unknown.count('select')],[false,1])
  unknown.inputSources=[source]
  assert.equal(c3.ownsInput,true)
  // immersive-ar without ring never owns the Ring.
  const plain=new HostSession({features:['rokid-ring'],sources:[source]})
  const c4=createSpaceSession({navigator:host(plain)})
  await c4.enter()
  assert.equal(c4.ownsInput,false)
})

test('enter is refused while entering or ending, and works again after idle',async()=>{
  const s=new HostSession(),t=new HostSession(),gate=pending()
  s.end=async()=>{s.ends++;await gate.promise;s.dispatchEvent(new Event('end'))}
  const nav=host(s,t)
  const c=createSpaceSession({navigator:nav})
  const entry=c.enter()
  assert.equal(await c.enter(),false)
  await entry
  const exit=c.exit()
  assert.equal(await c.enter(),false)
  gate.resolve()
  assert.equal(await exit,true)
  assert.equal(await c.enter(),true)
  assert.equal(nav.calls.length,2)
})

test('demand loop counts an unchanged draw as held and marks invalidated draws forced',()=>{
  const f=frames(),seen=[]
  let change=false
  const loop=createDemandLoop({draw:(t,forced)=>{seen.push(forced);return change||forced?undefined:false},
    animated:()=>true,raf:f.raf,caf:f.caf,now:f.now,fps:60})
  loop.start()
  for(let i=0;i<4;i++)f.step(17)
  loop.invalidate()
  f.step(17)
  change=true
  f.step(17)
  assert.deepEqual(seen,[true,false,false,false,true,false])
  const s=loop.stats()
  assert.deepEqual([s.draws,s.held,s.ticks],[3,3,6])
  loop.resetStats()
  assert.equal(loop.stats().held,0)
  loop.stop()
})

test('an end event delivered inside a rejecting end() counts as a successful exit',async()=>{
  const s=new HostSession(),errors=[]
  s.end=async()=>{s.ends++;s.dispatchEvent(new Event('end'));throw Error('already ended')}
  const c=createSpaceSession({navigator:host(s),onError:e=>errors.push(e)})
  await c.enter()
  assert.equal(await c.exit(),true)
  assert.deepEqual([c.state,errors.length,s.count('end')],['idle',0,0])
})
