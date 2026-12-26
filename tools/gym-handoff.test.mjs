// Minimal local probes of Gym's default scheduler and bundled asset path.
import assert from 'node:assert/strict'
import test from 'node:test'
import {createHash} from 'node:crypto'
import {setImmediate as drain} from 'node:timers/promises'
import {createGym} from '../examples/characters/misa-gym/gym.js'
import {Clock,plane} from './playback-fixtures.mjs'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'

const {meta,files}=gymAssets()
const get=id=>files[id]
function mount(t,read=get,options={},ctx=plane()){
  const host=new Clock(),p=createGym(ctx,{meta,host,read,...options})
  t.after(async()=>{await p.dispose();assert(!host.timer&&!host.raf)})
  return {host,ctx,p}
}
test('a selection during input timestamping retains both actual and requested motion',async t=>{
  const {p,host}=mount(t)
  assert(await p.show())
  let nested
  host.now=function(){delete host.now;nested=p.select(3,0);return this.nowMs}
  assert.equal(await p.select(1,2),false)
  assert.equal(await nested,true)
  const {target,sport,model,loading,error}=p.status()
  t.diagnostic(JSON.stringify({target,sport,model,loading,error}))
  assert.deepEqual([sport,model,loading,error],[3,0,false,false])
  assert.deepEqual(target,{sport,model})
})
test('hide interrupted by synchronous disposal does not pressure a released track reader',async t=>{
  const {p,host}=mount(t)
  assert(await p.show())
  let disposal
  host.clearTimeout=function(id){delete host.clearTimeout;this.clearTimeout(id);disposal=p.dispose()}
  await p.hide()
  await disposal
  assert.equal(p.report().assets,null)
  assert.equal(p.report().characters,0)
  assert.equal(p.stats().state,'disposed')
  assert(!host.raf&&!host.timer)
})
for(const key of ['taichi','songfeng'])for(const action of ['hide','dispose'])for(const late of ['resolve','reject']){
  test('late '+key+' '+late+' after '+action+' cannot publish',async t=>{
    const entered=Promise.withResolvers(),gate=Promise.withResolvers()
    let missed=false
    const {p,ctx,host}=mount(t,id=>{
      if(id===key&&!missed){missed=true;entered.resolve();return gate.promise}
      return get(id)
    })
    const stale=p.show()
    await entered.promise
    await p[action]()
    assert.equal(await stale,false)
    assert.equal(ctx.flushes,0)
    assert(!host.raf&&!host.timer)
    if(action==='hide')assert.equal(await p.show(),true)
    const state=p.status(),count=ctx.flushes
    gate[late](late==='resolve'?get(key):Error('aborted'))
    await drain()
    assert.deepEqual(p.status(),state)
    assert.equal(ctx.flushes,count)
    assert.equal(p.status().error,false)
    assert.equal(p.report().characters,action==='hide'?1:0)
  })
}

for(const [sport,model] of [[1,2],[0,0]]){
  test('a hide while cancelling a timer retries the intended '+(sport?'motion':'outfit')+' atomically',async t=>{
    async function capture(interrupt){
      const frames=[],ctx=plane()
      const {p,host}=mount(t,get,{capacity:1,onSubmit:f=>{
        const {sport,model,frame}=p.status()
        const rgba=createHash('sha256').update(ctx.bytes).digest('hex')
        frames.push([sport,model,frame,f.clip.sport,f.clip.model,f.row,rgba])
      }},ctx)
      assert(await p.show())
      host.advance(128)
      const before=p.status()
      frames.length=0
      if(interrupt)host.clearTimeout=function(id){delete host.clearTimeout;this.clearTimeout(id);p.hide()}
      const result=await p.select(sport,model)
      if(interrupt){
        const s=p.status()
        assert(!s.visible&&!host.raf&&!host.timer)
        assert.deepEqual([s.sport,s.model,s.frame],[before.sport,before.model,before.frame])
        assert.deepEqual(s.target,{sport,model})
        assert.equal(result,false)
        assert.equal(frames.length,0)
        host.advance(1800)
        assert(await p.show())
      }else assert(result)
      host.advance(host.nowMs+170)
      assert(frames.length>=4)
      assert(frames.every(([a,b,c,d,e,f])=>a===d&&b===e&&c===f&&a===sport&&b===model))
      if(!sport)assert.equal(frames[0][2],before.frame)
      assert(!p.status().loading&&!p.status().error)
      assert.equal(p.report().characters,1)
      t.diagnostic(JSON.stringify({sport,model,interrupt,frames:frames.map(f=>[f[2],f[6].slice(0,16)])}))
      return frames
    }
    assert.deepEqual(await capture(true),await capture(false))
  })
}
for(const action of ['select','hidden selection','pressure','pause']){
  test('during cancellation the latest '+action+' controls the published actor and track',async t=>{
    const clips=[]
    const {p,host}=mount(t,get,{capacity:1,onSubmit:f=>clips.push(f.clip.sport)})
    assert(await p.show())
    clips.length=0
    let nested
    host.clearTimeout=function(id){
      delete host.clearTimeout
      this.clearTimeout(id)
      if(action==='pressure')nested=p.pressure()
      else if(action==='pause')p.pause(true)
      else{
        if(action==='hidden selection')p.hide()
        nested=p.select(3)
      }
    }
    const selected=await p.select(1)
    await nested
    if(action==='hidden selection')assert(await p.show())
    const expected=action==='pressure'?0:action==='pause'?1:3
    if(action==='pause')p.pause(false)
    else{
      assert(!clips.includes(1))
      assert.equal(selected,false)
    }
    host.advance(150)
    const {sport,model,target,error,loading}=p.status()
    assert.deepEqual([sport,model,error,loading],[expected,[1,2,0,0][expected],false,false])
    assert.deepEqual(target,{sport,model})
    assert.equal(clips.at(-1),expected)
    assert.equal(p.stats().errors,0)
    assert(host.raf&&host.timer)
  })
}

test('a synchronous show from timer cancellation owns the new visibility and input state',async t=>{
  const {p,host}=mount(t)
  assert(await p.show())
  p.view('head')
  host.clearTimeout=function(id){delete host.clearTimeout;this.clearTimeout(id);p.show()}
  await p.hide()
  assert(p.status().visible&&host.raf&&host.timer)
  assert.equal(p.status().view,'unavailable')
  await p.hide()
  assert(!host.timer&&!host.raf)
})

for(const hook of ['onSubmit','onChange','flush','upload']){
  test('a hide from '+hook+' cancels settlement and cannot leak a notification or callback',async t=>{
    let armed=false,late=0
    function cutoff(){
      if(armed){armed=false;p.hide()}
    }
    const ctx=plane()
    if(hook==='flush')ctx.flush=cutoff
    const {p,host}=mount(t,get,{
      onChange:s=>{
        if(!s.visible)late++
        if(hook==='onChange'&&!s.loading)cutoff()
      },
      onSubmit:()=>{if(hook==='onSubmit')cutoff()}
    },ctx)
    assert(await p.show())
    const original=ctx.putImageData.bind(ctx)
    if(hook==='upload')ctx.putImageData=(...args)=>{original(...args);cutoff()}
    armed=true
    assert.equal(await p.select(1),false)
    assert(!host.raf&&!host.timer&&!p.status().visible)
    assert.equal(late,0)
  })
}

test('a nested seek from putImageData owns the final frame and only one submission',async t=>{
  const {p,ctx,host}=mount(t)
  assert(await p.show())
  const put=ctx.putImageData.bind(ctx),start=ctx.flushes
  ctx.putImageData=(...args)=>{
    ctx.putImageData=put
    put(...args)
    p.seek(.5)
  }
  host.wake()
  assert.deepEqual([ctx.flushes-start,p.status().frame],[1,15])
  assert(host.timer&&host.raf)
})
