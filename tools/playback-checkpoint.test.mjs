import assert from 'node:assert/strict'
import test from 'node:test'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Clock,plane} from './playback-fixtures.mjs'
import {checkTimedCancellation} from './timed-cancel-fixtures.mjs'
import {createPlayback} from '../lib/playback.js'
import {createPlaybackCheckpoint} from '../lib/playback-checkpoint.js'

function disk(){
  const files=new Map()
  return {files,writes:0,
    getStorageSync:k=>files.get(k),
    setStorageSync(k,v){this.writes++;files.set(k,v)},
    removeStorageSync:k=>files.delete(k)}
}
const point=(storage,at=1000,profile='timed')=>createPlaybackCheckpoint(storage,{
  profile,durationMs:48000,now:()=>at})

test('one-use progress survives a cold open with no angle, gesture, device or resource data',()=>{
  const wx=disk(),p=point(wx)
  assert.equal(p.take(),null)
  assert(p.hide(58001.75,true))
  assert(!p.hide(2,false))
  assert.equal(wx.writes,1)
  assert.match([...wx.files.values()][0],/^1\|1000\|10001\.75\|1\|\d+$/)
  const next=point(wx,1200)
  assert.deepEqual(next.take(),{elapsedMs:10001.75,paused:true})
  assert.equal(next.take(),null)
  assert.equal(point(wx).take(),null)
  assert.equal(wx.files.size,0)
})

test('a live show drops only its own resume marker, active back suppresses saves until new input',()=>{
  const wx=disk(),p=point(wx)
  p.take()
  p.hide(1234,false)
  p.show();p.show()
  assert.equal(wx.files.size,0)
  p.discard()
  assert(!p.hide(333,false))
  p.interact()
  assert(p.hide(444,true))
  const next=point(wx,1200)
  next.take()
  next.hide(555,true)
  p.show()
  assert.deepEqual(point(wx,1400).take(),{elapsedMs:555,paused:true})
})

test('private progress rejects stale, future, wrong version, truncated and copied records',()=>{
  for(const corrupt of [r=>r.slice(0,-1),r=>r.replace('120','122'),r=>'2'+r.slice(1),
    r=>r+'|0',()=>null,()=>[],()=>({private:true}),()=>''.padEnd(101,'9')]){
    const wx=disk(),p=point(wx)
    p.take();p.hide(120,false)
    const [[key,value]]=wx.files
    wx.files.set(key,corrupt(value))
    assert.equal(point(wx).take(),null)
    assert.equal(wx.files.size,0)
  }
  for(const now of [999,1801001,NaN,Infinity]){
    const wx=disk(),p=point(wx)
    p.take();p.hide(120,false)
    assert.equal(point(wx,now).take(),null)
  }
  const wx=disk(),p=point(wx)
  p.take();p.hide(120,false)
  wx.files.set('mono3d.progress.stock',[...wx.files.values()][0])
  assert.equal(point(wx,1100,'stock').take(),null)
  assert.deepEqual(point(wx,1100).take(),{elapsedMs:120,paused:false})
})

test('storage write tears, failed consumption, missing and throwing old hosts fall back cold',()=>{
  for(const wx of [null,{}, {get getStorageSync(){throw Error('denied')}},
    {...disk(),setStorageSync(){throw Error('quota')}},
    {...disk(),setStorageSync(k,v){this.files.set(k,v.slice(0,4))}}]){
    const p=point(wx)
    assert.equal(p.take(),null)
    assert(!p.hide(120,false))
    assert.equal(point(wx).take(),null)
  }
  const wx=disk(),p=point(wx)
  p.take();p.hide(2000,true)
  wx.removeStorageSync=()=>{throw Error('denied')}
  assert.equal(point(wx).take(),null)
  assert.deepEqual([...wx.files.values()],[0])
})

test('explicit startMs preserves the first source row, phase, duration, runtime and prior owner on bad input',()=>{
  const host=new Clock(),frames=[]
  const p=createPlayback({host,hz:40,draw:f=>frames.push(f)})
  const clips=[{count:60,fps:60,durationMs:6000},{count:150,fps:60,durationMs:6000}]
  p.play(clips,{startMs:6125})
  assert.deepEqual([frames[0].segment,frames[0].row,frames[0].elapsedMs],[1,7,6125])
  assert.equal(p.stats().runtimeMs,0)
  const timer=host.timer
  for(const startMs of [Infinity,-1,NaN,12000,1e12])
    assert.throws(()=>p.play(clips,{startMs}),RangeError)
  assert.throws(()=>p.play(clips,{startMs:100,preserveTime:true}),RangeError)
  assert.equal(timer,host.timer)
  host.advance(25)
  assert.equal(p.stats().runtimeMs,25)
  assert.equal(p.elapsedMs,6150)
  p.dispose()
})

function build(t,profile){
  const dir=mkdtempSync(join(tmpdir(),'mono-resume-')),app=join(dir,'app')
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  execFileSync(process.execPath,['tools/misa-360.mjs','--eye-v3',app,'zh',profile])
  const ink=String(readFileSync(join(app,'pages/index/index.ink')))
  const model={arrayBuffer:()=>readFileSync(join(app,'assets/misa360.wasm'))}
  const body=ink.split('<script setup>')[1].split('</script>')[0]
    .replace(/^import .+$/gm,'').replace('export default {','return {')
  const launch=Function('wx','model','performance','setTimeout','clearTimeout',body)
  return async(wx,hide=false,{canvas,shown}={})=>{
    const host=new Clock(),ctx=Object.assign(plane(),{save(){},restore(){}})
    wx.createCanvasContext=()=>{canvas?.(page);return ctx}
    const page=launch(wx,model,host,host.setTimeout.bind(host),host.clearTimeout.bind(host))
    page.setData=data=>Object.assign(page.data,data)
    const key=code=>page.onKeyUp({code,preventDefault(){assert.notEqual(code,'Backspace')}})
    page.onShow();page.onShow()
    shown?.(page,host)
    if(page.open){
      const pending=page.open()
      if(hide)page.onHide()
      await pending
    }else await page.onReady()
    return {host,page,ctx,key}
  }
}

for(const profile of ['timed','r2','stock'])test(profile+' generated Ink cold open, hide without unload, paused restore, active exit',async t=>{
  const start=build(t,profile),wx=disk()
  const a=await start(wx)
  assert(a.host.timer)
  if(profile==='stock')a.host.wake(0)
  a.host.wake(6250)
  a.key('KeyP')
  const before=Buffer.from(a.ctx.bytes)
  assert(!a.host.timer)
  assert.equal(wx.writes,0)
  a.page.onHide();a.page.onHide()
  assert.equal(wx.writes,1)
  a.page.onShow();a.page.onShow()
  assert.equal(wx.files.size,0)
  assert(!a.host.timer)
  assert(before.equals(Buffer.from(a.ctx.bytes)))
  a.page.onHide()
  // The host can destroy the instance after hide with no final callback.
  const b=await start(wx)
  assert(b.page.paused)
  assert(!b.host.timer)
  assert.equal(wx.files.size,0)
  assert.equal(b.page.data.name,a.page.data.name)
  if(profile==='timed'){
    assert.equal(b.page.loop.elapsedMs,6250)
    assert(before.equals(Buffer.from(b.ctx.bytes)))
  }
  a.page.onUnload()
  assert.equal(wx.writes,2)
  b.key('KeyP')
  assert(b.host.timer)
  b.key('Backspace')
  b.page.onUnload();b.page.onUnload()
  assert.equal(wx.files.size,0)
  const c=await start(wx)
  assert(!c.page.paused)
  c.page.onUnload()
  assert(!c.host.timer)
})

test('timed unload during asynchronous open cannot publish a timer or consume an older marker',async t=>{
  const start=build(t,'timed'),wx=disk()
  const {page,host}=await start(wx,true)
  assert(!page.loop&&!host.timer)
  page.onUnload()
  page.onShow()
  assert(!host.timer)
  assert.equal(wx.writes,0)
})

test('a cancelled fallback cannot open the next show or clear its reused handle',async t=>{
  const start=build(t,'timed'),late=[]
  const first=await start(disk(),false,{shown(page,host){
    for(let i=0;i<4;i++){
      late.push(host.timer.fn)
      page.onHide()
      assert(!host.timer)
      page.onShow()
      const current=host.timer
      for(const fn of late)fn()
      assert.equal(host.timer,current)
      assert(!page.loading)
    }
    late.push(host.timer.fn)
  }})
  assert.equal(first.ctx.flushes,1)
  first.page.onUnload()
  const next=await start(disk())
  for(const fn of late.reverse())fn()
  assert(!first.host.timer&&!first.page.loop&&next.host.timer)
  next.host.wake()
  assert.equal(next.ctx.flushes,2)
  next.page.onUnload()
})

test('a hide inside canvas creation opens once on the next visible timed frame',async t=>{
  let once=true
  const start=build(t,'timed')
  const {page,host,ctx}=await start(disk(),false,{canvas(page){
    if(once){once=false;page.onHide()}
  }})
  assert(!page.loop&&!host.timer&&!ctx.flushes)
  page.onShow()
  await page.open()
  assert.equal(ctx.flushes,1)
  assert(host.timer)
  page.onUnload()
})

for(const profile of ['stock','r2','b','timed'])test(profile+' cannot republish a dead page after canvas reentry',async t=>{
  const start=build(t,profile)
  const {page,host,ctx}=await start(disk(),false,{canvas:page=>page.onUnload()})
  assert(page.dead&&!page.loop&&!page.actor&&!page.point&&!host.timer&&!ctx.flushes)
  page.onShow()
  await page.onReady()
  assert(!page.loop&&!page.actor&&!page.point&&!host.timer&&!ctx.flushes)
})

test('a live timed interruption resumes a single clock with a fresh surface and no wall-time catchup',async t=>{
  const start=build(t,'timed'),wx=disk()
  const first=await start(wx)
  first.host.wake(38025)
  const stale=first.host.timer.fn
  first.page.onHide()
  first.page.onUnload()
  stale()
  assert(!first.host.timer)
  const b=await start(wx)
  assert.equal(b.page.loop.elapsedMs,38025)
  assert.equal(b.page.data.name,first.page.data.name)
  assert(Buffer.from(first.ctx.bytes).equals(Buffer.from(b.ctx.bytes)))
  b.host.advance(50)
  assert.equal(b.page.loop.elapsedMs,38075)
  assert.equal(wx.writes,1)
  b.page.onUnload()
  assert.equal(wx.writes,2)
  const c=await start({})
  assert.equal(c.page.loop.elapsedMs,0)
  c.page.onUnload()
})

// The generated page calls the player synchronously. A canvas can return
// after another key, a new visibility interval or a terminal unload.
function onNextPut(ctx,callback){
  const put=ctx.putImageData
  let calls=0
  ctx.putImageData=function(...args){
    put.apply(this,args)
    if(!calls++)callback()
  }
  return ()=>assert(calls>0,'the key must have reached the canvas')
}

test('timed input cannot access its retired checkpoint after a synchronous unload',async t=>{
  const start=build(t,'timed'),wx=disk(),a=await start(wx)
  a.host.wake(6250)
  const stale=a.host.timer.fn,flushes=a.ctx.flushes
  const fired=onNextPut(a.ctx,()=>a.page.onUnload())
  a.key('ArrowRight')
  fired()
  assert(a.page.dead&&!a.page.point&&!a.host.timer)
  assert.equal(a.ctx.flushes,flushes)
  assert.equal(wx.writes,1)
  const next=await start(wx)
  assert.equal(next.page.loop.elapsedMs,6250)
  const current=next.host.timer
  stale();a.key('ArrowRight');a.page.onShow();a.page.onUnload()
  assert.equal(next.host.timer,current)
  assert.equal(wx.files.size,0)
  next.key('Backspace');next.page.onUnload()
  assert.equal(wx.writes,1)
})

test('timed input cannot rearm a newer user exit on its way back from drawing',async t=>{
  const start=build(t,'timed')
  for(const key of ['ArrowRight','Enter','KeyP']){
    const wx=disk(),a=await start(wx)
    a.host.nowMs=25
    const fired=onNextPut(a.ctx,()=>a.key('Backspace'))
    a.key(key)
    fired()
    a.page.onHide();a.page.onUnload()
    assert.equal(wx.writes,0,key)
    assert.equal(wx.files.size,0)
  }
})

test('timed input commits only a completed interaction in the same visible interval',async t=>{
  const start=build(t,'timed'),wx=disk(),a=await start(wx)
  a.key('Backspace')
  const fired=onNextPut(a.ctx,()=>{a.page.onHide();a.page.onShow();a.page.onShow()})
  a.key('ArrowLeft')
  fired()
  a.page.onHide()
  assert.equal(wx.writes,0)
  a.page.onShow()
  a.key('Unknown')
  a.page.onKeyUp({code:'KeyP',repeat:true})
  a.page.onHide();a.key('ArrowRight');a.page.onShow()
  assert.equal(wx.writes,0)
  const failure=Error('rejected operation'),setView=a.page.loop.setView
  a.page.loop.setView=()=>{throw failure}
  assert.throws(()=>a.key('ArrowRight'),e=>e===failure)
  a.page.loop.setView=setView
  a.page.onHide();a.page.onShow()
  assert.equal(wx.writes,0)
  a.key('ArrowRight')
  a.page.onHide();a.page.onHide();a.page.onUnload()
  assert.equal(wx.writes,1)
})

test('timed nested input respects the last completed user action and replacement owner',async t=>{
  const start=build(t,'timed')
  for(const kind of ['new-input','new-owner','ignored']){
    const wx=disk(),a=await start(wx)
    a.key('Backspace')
    let commits=0
    const point=a.page.point,interact=point.interact
    point.interact=()=>{commits++;interact()}
    const prior=a.page.loop
    const fired=onNextPut(a.ctx,()=>{
      if(kind==='new-owner')a.page.loop={...prior}
      else if(kind==='ignored')a.key('Unknown')
      else{a.key('Backspace');a.key('KeyP')}
    })
    a.key('ArrowRight')
    fired()
    a.page.onUnload()
    const expected=kind==='new-owner'?0:1
    assert.equal(commits,expected,kind)
    assert.equal(wx.writes,expected,kind)
  }
})

for(const profile of ['r2','stock'])test(profile+' paused redraw respects a nested exit or unload',async t=>{
  const start=build(t,profile)
  for(const action of ['exit','unload']){
    const wx=disk(),a=await start(wx)
    if(profile==='stock')a.host.wake(0)
    a.host.wake(6250)
    a.key('KeyP')
    const fired=onNextPut(a.ctx,()=>action==='exit'?a.key('Backspace'):a.page.onUnload())
    a.key('ArrowRight')
    fired()
    a.page.onUnload()
    assert.equal(wx.writes,action==='exit'?0:1)
    assert(!a.host.timer)
  }
})

for(const action of ['back','dispose','repeat'])
  test('timed event delivery may be superseded before its command starts by '+action,async t=>{
    const start=build(t,'timed')
    const wx=disk(),a=await start(wx)
    const flushes=a.ctx.flushes
    let first=true
    a.page.onKeyUp({
      get repeat(){if(action==='repeat')a.key('Backspace');return false},
      get code(){
        if(first){
          first=false
          if(action==='dispose')a.page.onUnload()
          else if(action==='back')a.key('Backspace')
        }
        return action==='dispose'?'Backspace':'ArrowRight'
      },
      preventDefault(){assert.fail('obsolete input')}
    })
    assert.equal(a.ctx.flushes,flushes)
    a.page.onUnload()
    assert.equal(wx.writes,action==='dispose'?1:0)
  })

test('timed ordinary keys retain completed commands across cancellation',async t=>{
  const start=build(t,'timed')
  await checkTimedCancellation(t,false,()=>start(disk()))
  await t.test('nested exit takes precedence without undoing a completed pause',async()=>{
    const wx=disk(),{page,host}=await start(wx)
    host.wake(6250)
    let reads=0,calls=0
    page.onKeyUp({code:'KeyP',get preventDefault(){
      assert(page.paused&&!host.timer)
      reads++
      page.onKeyUp({code:'Backspace'})
      return ()=>calls++
    }})
    assert.deepEqual([reads,calls],[1,0])
    page.onHide();page.onShow()
    assert(page.paused&&!host.timer)
    assert.equal(wx.writes,0)
    page.onKeyUp({code:'KeyP',preventDefault(){calls++}})
    assert(!page.paused&&host.timer)
    page.onUnload()
    assert.equal(calls,1)
    assert.equal(wx.writes,1)
    const next=await start(wx)
    assert.equal(next.page.loop.elapsedMs,6250)
    assert.equal(wx.files.size,0)
    next.key('Backspace');next.page.onUnload()
    assert(!host.timer&&!next.host.timer)
    assert.equal(wx.writes,1)
  })
})
