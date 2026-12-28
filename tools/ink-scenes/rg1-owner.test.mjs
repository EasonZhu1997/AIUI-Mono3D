import assert from 'node:assert/strict'
import test from 'node:test'
import {setImmediate as drain} from 'node:timers/promises'
import {inspectPage,limit} from './codec.mjs'
import {source} from './sources.mjs'
import {registerPage} from './verify.mjs'

const duration=14400000
const epoch=1800000000000
const messages=room=>room.log.map(line=>JSON.parse(line.slice(line.indexOf(' ')+1)))
async function settle(app){
  const until=Date.now()+10000
  while(app.loading&&Date.now()<until)await drain()
  assert(!app.loading)
}

for(const hz of [48,44])test('RG1 '+hz+' Hz requires the real ready callback and one terminal owner',async()=>{
  const spec=await source('eye-r2',{measurement:{tag:'LONG'+hz,long:true,reference48:hz===48}})
  assert(inspectPage(spec.page,'eye-r2').size<=limit)
  const register=()=>registerPage(spec,false,{epoch})
  {
    const room=register(),{app,host,ctx,calls}=room
    app.onShow()
    app.onShow()
    const old=host.timer.fn
    host.wake(150)
    await settle(app)
    assert.deepEqual(messages(room),[])
    assert(!calls.length&&!host.timer&&!host.raf&&!ctx.flushes)
    host.nowMs=duration
    app.onHide()
    app.onUnload()
    app.onShow()
    app.onReady()
    old()
    assert(!app.loop&&!host.timer&&!host.raf&&!calls.length)
    assert.deepEqual(messages(room),[['interrupted',0,0],['finish',0,'hidden',0]])
  }
  {
    // A synchronous hide during ready cancels the delayed-open ticket.
    const room=registerPage(spec,false,{epoch,onLog(line){
      if(line.includes('["ready"'))room.app.onHide()
    }})
    room.app.onShow()
    const old=room.host.timer.fn
    room.app.onReady()
    old()
    room.app.onReady()
    room.app.onUnload()
    await settle(room.app)
    assert(!room.calls.length&&!room.host.timer&&!room.host.raf)
    assert.deepEqual(messages(room),[['ready',14400,0,1],['interrupted',0,0],['finish',0,'hidden',0]])
  }
  for(const mode of ['late','early','hidden','hideFirst','dueFirst','hideLoading']){
    const room=register(),{app,host,ctx,calls}=room
    if(mode==='early')app.onReady()
    app.onShow()
    const pending=host.timer.fn
    if(mode==='late'||mode==='early')host.wake(150)
    if(mode==='late'){
      await settle(app)
      assert(!host.timer&&!host.raf&&!calls.length)
      assert.deepEqual(messages(room),[])
      host.nowMs=700
    }
    app.onReady()
    if(mode==='hideLoading')app.onHide()
    app.onReady()
    await settle(app)
    pending()
    if(mode==='hideLoading'){
      assert(!app.loop&&!host.timer&&!host.raf&&!ctx.flushes)
      assert(!messages(room).some(m=>m[0]==='start'||m[2]==='complete'))
      app.onUnload()
      continue
    }
    assert.equal(calls.length,1)
    assert.equal(ctx.flushes,1)
    assert.equal(app.loop.stats().hz,hz)
    const t=host.nowMs
    assert.deepEqual(messages(room),[['ready',14400,0,1],['start',t,epoch+t]])
    const owner=app.loop,old=host.timer.fn,pulse=host.raf
    // Another object's callbacks must not adopt or terminate this run.
    const foreign={...app,visible:false,loop:null,wait:null}
    foreign.onReady()
    foreign.onHide()
    assert.equal(app.loop,owner)
    assert.equal(messages(room).length,2)
    const hidden=mode==='hidden'||mode==='hideFirst'
    host.nowMs=t+duration+(mode==='hidden'?-1:mode==='late'?500:0)
    if(hidden)app.onHide()
    else host.wake(host.nowMs)
    app.onHide()
    app.onHide()
    app.onShow()
    app.onReady()
    pending();old();pulse()
    app.onUnload()
    app.onUnload()
    old();pulse()
    assert.equal(ctx.flushes,1)
    assert(!host.timer&&!host.raf&&!app.loop)
    assert(owner.resourceStats().disposed)
    assert.equal(owner.cacheBytes,0)
    const rows=messages(room)
    const minutes=rows.filter(m=>m[0]==='min')
    assert.equal(minutes.length,mode==='hidden'?239:240)
    assert(minutes.every((m,i)=>m[1]===i+1&&m[2]===(i+1)*60000))
    assert.equal(rows.filter(m=>m[0]==='interrupted').length,+hidden)
    assert.deepEqual(rows.filter(m=>m[0]==='finish'),[
      ['finish',1,hidden?'hidden':'complete',host.nowMs-t]])
    assert.equal(rows.at(-1)[0],'finish')
  }
})
