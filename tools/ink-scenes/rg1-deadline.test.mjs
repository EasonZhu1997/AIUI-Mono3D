import test from 'node:test'
import assert from 'node:assert/strict'
import {source} from './sources.mjs'
import {setImmediate as drain} from 'node:timers/promises'
import {registerPage} from './verify.mjs'

async function settle(app){
  const until=Date.now()+10000
  while(app.loading&&Date.now()<until)await drain()
  assert(!app.loading)
}

test('the ordinary unmarked Eye page still opens once via its fallback',async()=>{
  const spec=await source('eye-r2')
  assert(!spec.page.includes('M3RG1_'))
  const {app,host,calls,ctx,log}=registerPage(spec)
  app.onShow()
  assert.equal(host.timer.at,150)
  const old=host.timer.fn
  host.wake()
  await settle(app)
  assert.equal(ctx.flushes,1)
  assert.equal(app.loop.stats().hz,44)
  old()
  app.onReady()
  assert.equal(calls.length,1)
  assert.deepEqual(log,[])
  app.onHide()
  app.onUnload()
  assert(!host.timer&&!host.raf&&!app.loop)
})

// An edge test, not evidence of a four-hour run. Let the actual 150 ms
// fallback expire, then deliver ready, the last pre-deadline frame and the boundary.
for(const reference48 of [false,true])test('R2 late ready drains a populated final minute at '+(reference48?48:44)+' Hz',async()=>{
  const spec=await source('eye-r2',{measurement:{tag:'LATE',long:true,reference48}})
  for(const hidden of [false,true]){
    const {app,host,log,ctx,calls}=registerPage(spec,false,{epoch:1800000000000})
    app.onShow()
    host.wake()
    assert.equal(host.now(),150)
    assert(!app.loading&&!app.loop&&!host.timer&&!host.raf&&!calls.length&&!log.length)
    host.nowMs=700
    app.onReady()
    await settle(app)
    const owner=app.loop,end=700+14400000
    host.wake(end-25)
    const timer=host.timer.fn,pulse=host.raf
    if(hidden){host.nowMs=end;app.onHide()}
    else host.wake(end)
    assert(!app.loop&&!host.timer&&!host.raf)
    assert.equal(owner.resourceStats().disposed,true)
    app.onShow()
    timer()
    pulse()
    app.onUnload()
    app.onUnload()
    assert(!app.loop&&!host.timer&&!host.raf)
    assert.equal(ctx.flushes,2)
    const prefix='M3RG1_LATE '
    const rows=log.filter(x=>x.startsWith(prefix)).map(x=>JSON.parse(x.slice(prefix.length)))
    const minutes=rows.filter(x=>x[0]==='min')
    assert.equal(minutes.length,240)
    assert.deepEqual(minutes.at(-1).slice(1,5),[240,14400000,1,1])
    assert.deepEqual(rows.filter(x=>x[0]==='interrupted'),hidden?[['interrupted',2,14400000]]:[])
    assert.deepEqual(rows.filter(x=>x[0]==='finish'),[['finish',2,hidden?'hidden':'complete',14400000]])
    assert.equal(rows.at(-2),minutes.at(-1))
    assert.equal(rows.at(-1)[0],'finish')
  }
})
