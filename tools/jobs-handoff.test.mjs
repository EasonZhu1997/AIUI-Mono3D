import test from 'node:test'
import assert from 'node:assert/strict'
import {createDynamicPlayer} from '../lib/dynamic.js'
import {createDirectShowcase} from '../lib/rg-direct.js'

// Retain cancelled closures independently from the actual queue, including
// the very first callback with handle 0. Register and cancel may re-enter.
function harness(t,mode){
  const raf=new Map(),timer=new Map(),archive=[],frames=[],closed=[],errors=[]
  const hooks={}
  let index=0,time=0
  const fire=kind=>{
    const fn=hooks[kind]
    delete hooks[kind]
    fn?.()
  }
  function store(set,key,fn){
    const id=index++
    set.set(id,fn)
    archive.push(fn)
    try{fire(key)}catch(e){set.delete(id);throw e}
    return id
  }
  function deliver(pool){
    const [id,fn]=pool.entries().next().value
    pool.delete(id)
    time+=30
    fn()
  }
  const host={
    now(){fire('clock');return time},
    requestAnimationFrame:fn=>store(raf,'raf',fn),
    cancelAnimationFrame(id){raf.delete(id);fire('cancel')},
    setTimeout:fn=>store(timer,'timer',fn),
    clearTimeout(id){timer.delete(id);fire('clear')}
  }
  const dynamic=mode.startsWith('dynamic'),spatial=mode!=='dynamic-timer'
  if(dynamic){
    t.mock.method(globalThis,'setTimeout',host.setTimeout)
    t.mock.method(globalThis,'clearTimeout',host.clearTimeout)
  }
  const onError=(err,info)=>errors.push([info.phase,info.fatal])
  const p=dynamic?createDynamicPlayer({
    clips:[0,1,2].map(id=>({id,count:12,maxBytes:1})),clock:host.now,
    request:host.requestAnimationFrame,cancel:host.cancelAnimationFrame,onError,
    open:(_,id)=>({render:i=>Uint8Array.of(i),present(){frames.push(id)},
      compose:spatial?()=>{}:undefined,close(){closed.push(id)}})
  }):createDirectShowcase({},()=>frames.push('draw'),{host,onError})
  function verify(r,j){assert.deepEqual([raf.size,timer.size],[r,j])}
  function check(afterWake=false){
    assert(p.stats().visible&&!p.stats().stoppedByError)
    assert.deepEqual(errors,[])
    // After a direct paint only the display observer remains. Its next
    // pulse enqueues the next paint, never a second concurrent timer.
    verify(spatial?1:0,!spatial||(!dynamic&&!afterWake)?1:0)
  }
  function finish(){
    p.dispose()
    verify(0,0)
    const count=frames.length
    for(const late of [...archive])late()
    verify(0,0)
    assert.equal(frames.length,count)
  }
  return {p,host,hooks,frames,errors,closed,archive,verify,check,finish,
    step(){if(raf.size)deliver(raf);if(timer.size)deliver(timer)}}
}

for(const mode of ['dynamic-raf','dynamic-timer','direct-raf','direct-timer']){
  const key=mode.endsWith('raf')?'raf':'timer'
  for(const action of ['hide','reopen','dispose']){
    test(mode+' retires even an unreturned handle on '+action,t=>{
      const {p,hooks,archive,frames,step,verify,check,finish}=harness(t,mode)
      hooks[key]=()=>{if(action==='reopen'){p.hide();p.show()}else p[action]()}
      p.show()
      assert(!hooks[key])
      if(action!=='reopen'){
        verify(0,0)
        assert.equal(frames.length,0)
      }
      if(action==='hide')p.show()
      if(action!=='dispose'){
        check()
        const before=frames.length
        archive[key==='timer'&&mode.startsWith('direct')?1:0]()
        assert.equal(frames.length,before)
        check()
        step()
        assert(frames.length>before)
        check(true)
      }
      finish()
    })
  }
  test(mode+' ignores a second delivery of a consumed job',t=>{
    const {p,frames,archive,step,check,finish}=harness(t,mode)
    p.show()
    const stale=archive.slice()
    step()
    const prior=frames.slice()
    for(const late of stale)late()
    assert.deepEqual(frames,prior)
    check(true)
    finish()
  })
}
for(const mode of ['dynamic-raf','dynamic-timer']){
  test(mode+' keeps the clip selected inside cancel',t=>{
    const {p,hooks,frames,closed,step,check,finish}=harness(t,mode)
    p.show()
    hooks[mode.endsWith('raf')?'cancel':'clear']=()=>p.select(2)
    p.select(1)
    for(let i=0;i<3;i++)step()
    assert.equal(p.stats().current,2)
    check()
    assert.deepEqual(frames,[0,2,2,2,2])
    assert.deepEqual(closed,[0])
    finish()
    assert.deepEqual(closed,[0,2])
  })
  test(mode+' does not revive a scene disposed during its initial clock read',t=>{
    const {p,hooks,frames,closed,finish}=harness(t,mode)
    hooks.clock=p.dispose
    p.show()
    assert.deepEqual(frames,[])
    assert.deepEqual(closed,[0])
    finish()
  })
}
for(const key of ['cancel','clear']){
  test('direct restart while cancelling '+key+' belongs to the inner call',t=>{
    const {p,hooks,check,step,frames,finish}=harness(t,'direct')
    p.show()
    hooks[key]=()=>{p.hide();p.show()}
    p.invalidate()
    check()
    assert.equal(frames.length,0)
    step()
    assert.equal(frames.length,1)
    finish()
  })
}
for(const op of ['hide','dispose']){
  test('direct '+op+' from time read suppresses the paint',t=>{
    const {p,hooks,step,frames,finish}=harness(t,'direct')
    p.show()
    hooks.clock=p[op]
    step()
    assert.deepEqual(frames,[])
    finish()
  })
}
for(const mode of ['dynamic-raf','direct']){
  test(mode+' recovers from a registration error after a replacement opens',t=>{
    const {p,hooks,frames,check,finish,step}=harness(t,mode)
    hooks.raf=()=>{
      p.hide();p.show()
      throw Error('old request failed')
    }
    p.show()
    check()
    step()
    assert(frames.length)
    finish()
  })
}

for(const mode of ['dynamic-raf','direct']){
  test(mode+' falls back on rejected RAF and restarts after a rejected timer',t=>{
    const {p,hooks,errors,frames,verify,finish,step}=harness(t,mode)
    hooks.raf=()=>{throw Error('no display observer')}
    hooks.timer=()=>{throw Error('no timer service')}
    p.show()
    verify(0,0)
    assert.deepEqual(errors,[['requestAnimationFrame',false],['setTimeout',true]])
    assert(p.stats().stoppedByError)
    p.show()
    verify(0,1)
    step()
    assert(frames.length>=2)
    assert(!p.stats().stoppedByError)
    verify(0,1)
    finish()
  })
}
