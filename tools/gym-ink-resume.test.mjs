// Execute the generated Page with the packaged Wasm and a synchronous
// Canvas receiver. A first put is observable even if a later put replaces it.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {setImmediate as drain} from 'node:timers/promises'
import {gymProject} from '../examples/characters/misa-gym/generate.mjs'
import {groups} from '../examples/characters/misa-eye-v3/model.mjs'
import {createLitPacker,packCharacter} from './character.mjs'
import {misaLight} from 'aiui-mono3d/misa-light'
import {layeredPage} from './aix-layers/pages.mjs'
import {Clock,plane} from './playback-fixtures.mjs'

function build(legacy,packActor,layered=false){
  const dir=mkdtempSync(join(tmpdir(),'gym-resume-')),app=join(dir,'app')
  const original=process.env.MONO3D_STAGE_INPUT
  try{
    process.env.MONO3D_STAGE_INPUT=legacy?'0':'1'
    gymProject(app,'ja',undefined,packActor,{retained:true})
    const read=file=>readFileSync(join(app,file))
    const page=read('pages/index/index.ink')
    assert(page.length<=131072)
    const ink=layered?layeredPage(String(page),{kind:'gym',profile:'gym'},'ja',{}):String(page)
    const script=ink.match(/<script setup>(.*?)<\/script>/s)[1]
      .replace(/^import .*$/gm,'').replace('export default {','return {')
    const assets={}
    for(const key of ['motion','boxing','original','songfeng','taichi']){
      const bytes=read('assets/'+key+'.wasm')
      assets[key]={arrayBuffer:()=>Uint8Array.from(bytes).buffer}
    }
    return globals=>Function(...Object.keys(assets),...Object.keys(globals),'"use strict";\n'+script)(
      ...Object.values(assets),...Object.values(globals))
  }finally{
    if(original===undefined)delete process.env.MONO3D_STAGE_INPUT
    else process.env.MONO3D_STAGE_INPUT=original
    rmSync(dir,{recursive:true,force:true})
  }
}
const current=build(false),legacy=build(true)
function disk(){
  const files=new Map()
  return {files,writes:0,at:1000,
    getStorageSync:key=>files.get(key),
    setStorageSync(key,value){this.writes++;files.set(key,value)},
    removeStorageSync:key=>files.delete(key)}
}

function register(t,storage=disk(),make=current,options={}){
  const host=new Clock(),ctx=plane(),puts=[]
  const upload=ctx.putImageData
  ctx.putImageData=(image,x,y)=>{
    assert.deepEqual([image.w,image.h,image.data.length,x,y],[480,352,675840,0,0])
    puts.push(createHash('sha256').update(image.data).digest('hex'))
    upload(image,x,y)
  }
  const wx=Object.create(storage)
  wx.createCanvasContext=()=>ctx
  const globals={wx,performance:host,Date:class extends Date{static now(){return storage.at}},...options}
  for(const name of ['setTimeout','clearTimeout','requestAnimationFrame','cancelAnimationFrame'])
    globals[name]=(...args)=>host[name](...args)
  const page=make(globals)
  page.setData=data=>Object.assign(page.data,data)
  page.onLoad()
  t.after(()=>{
    page.onUnload()
    assert(!host.timer&&!host.raf&&!page.gym)
  })
  async function ready(){
    page.onShow()
    await page.onReady()
    const limit=Date.now()+3000
    while(page.gym?.status().loading&&Date.now()<limit)await drain()
    assert(page.gym&&!page.gym.status().loading&&!page.gym.status().error)
    return page.gym
  }
  function key(code){
    let prevented=false
    page.onKeyUp({code,preventDefault(){prevented=true}})
    return prevented
  }
  return {page,ready,key,host,ctx,puts,wx}
}

test('generated Gym invalidates retained frames and rope cycles on a lighting change',async t=>{
  const all=misaLight('enhanced'),pack=await createLitPacker(all)
  const a=register(t),b=register(t,disk(),build(false,pack))
  const gym=await a.ready(),lit=await b.ready()
  for(const g of [gym,lit])g.pause(true)
  for(const sport of [1,2,3]){
    for(const g of [gym,lit]){
      assert(await g.select(sport))
      g.seek(.21)
      g.seek(.27)
      g.seek(.21)
      // The first miss only observes the camera. Revisit an admitted row.
      g.seek(.27)
    }
    if(sport===3)assert(lit.report().cycle.hits>0)
    const enhanced=b.puts.at(-1)
    assert.notEqual(enhanced,a.puts.at(-1))
    assert(lit.setLighting(0))
    assert.equal(b.puts.at(-1),a.puts.at(-1))
    assert(lit.setLighting(all))
    assert.equal(b.puts.at(-1),enhanced)
    assert(!lit.setLighting(all))
  }
  assert.throws(()=>gym.setLighting(all),RangeError)
})

test('generated Gym restores the first and only Canvas upload across all motions and outfits',async t=>{
  for(let sport=0;sport<4;sport++)for(let model=0;model<3;model++){
    const storage=disk(),a=register(t,storage),g=await a.ready()
    const paused=!!((sport+model)%2),{frames,fps}=g.tracks[sport]
    g.pause(true)
    assert(await g.select(sport,model))
    g.seek(2*frames/fps+.23125)
    g.pause(paused)
    const expected=a.puts.at(-1),row=Math.floor(.23125*fps)
    assert.equal(g.status().frame,row)
    a.page.onHide();a.page.onHide();a.page.onUnload()
    assert(!a.host.timer&&!a.host.raf)
    const b=register(t,storage),restored=await b.ready()
    const s=restored.status()
    assert.deepEqual([s.sport,s.model,s.frame,s.paused],[sport,model,row,paused])
    assert(Math.abs(s.time-.23125)<1e-10)
    assert.deepEqual(b.puts,[expected])
    assert.equal(b.ctx.flushes,1)
    assert.equal(restored.stats().runtimeMs,0)
    assert.equal(!!b.host.timer,!paused)
    assert.equal(!!b.host.raf,!paused)
    assert.equal(storage.files.size,0)
    b.page.onUnload()
    t.diagnostic(JSON.stringify({sport,model,row,paused,first:expected}))
  }
})

test('a direct unload holds the clock between wakes, including a previous seek and a pending switch',async t=>{
  const storage=disk(),a=register(t,storage),g=await a.ready()
  assert(await g.select(2,1))
  g.seek(.610)
  a.host.nowMs=15
  const stale=g.select(3,2)
  a.page.onUnload()
  assert.equal(await stale,false)
  const b=register(t,storage),restored=await b.ready()
  const {sport,model,frame,time}=restored.status()
  assert.deepEqual([sport,model,frame,time],[2,1,37,.625])
  assert.equal(b.puts.length,1)
  restored.seek(.625)
  assert.equal(b.puts[0],b.puts.at(-1))
  assert.equal(storage.files.size,0)
})

test('another catalog with identical durations cannot consume or import a foreign progress value',async t=>{
  const other=build(false,(id,mesh,options)=>packCharacter(id,id==='boxing'?groups:mesh,options))
  const storage=disk(),a=register(t,storage),g=await a.ready()
  assert(await g.select(1,2))
  g.seek(.625)
  a.page.onUnload()
  const [[oldKey,value]]=storage.files
  assert.match(oldKey,/^mono3d\.progress\.gym-1\.[a-f0-9]{64}$/)
  assert.match(value,/^1\|1000\|[\d.]+\|[01]\|\d+$/)
  const b=register(t,storage,other)
  assert.equal((await b.ready()).status().sport,0)
  b.page.onUnload()
  assert.equal(storage.files.size,2)
  const newKey=[...storage.files.keys()].find(k=>k!==oldKey)
  storage.files.set(newKey,value)
  const c=register(t,storage,other)
  assert.equal((await c.ready()).status().sport,0)
  assert(!storage.files.has(newKey))
  assert.equal(storage.files.get(oldKey),value)
  const original=register(t,storage)
  assert.equal((await original.ready()).status().frame,30)
  assert.deepEqual(original.puts,[a.puts.at(-1)])
})

test('a layered Gym with no bundled motion never touches the complete project marker',async t=>{
  let calls=0
  const count=()=>{calls++}
  const storage={at:1000,getStorageSync:count,setStorageSync:count,removeStorageSync:count}
  const a=register(t,storage,build(false,undefined,true))
  await a.ready()
  a.page.onHide();a.page.onShow();a.key('Backspace');a.page.onUnload()
  assert.equal(calls,0)
})

test('head tracking and scheduler have one owner after a clock reset and none after unload',async t=>{
  const storage=disk(),sensors=[]
  class Sensor {
    listeners=new Map()
    stops=0
    start(){sensors.push(this)}
    stop(){this.stops++}
    addEventListener(key,fn){this.listeners.set(key,fn)}
    removeEventListener(key,fn){if(this.listeners.get(key)===fn)this.listeners.delete(key)}
  }
  const options={AbsoluteOrientationSensor:Sensor}
  const a=register(t,storage,current,options),{host,page,puts}=a,g=await a.ready()
  g.view('head')
  host.advance(101)
  const stale=host.timer.fn,raf=host.raf,read=sensors[0].listeners.get('reading')
  page.onHide();page.onHide()
  assert.equal(sensors[0].stops,1)
  assert(!sensors[0].listeners.size&&!host.timer&&!host.raf)
  host.nowMs=0
  const count=puts.length
  page.onShow();page.onShow()
  assert.equal(sensors.length,2)
  const live=host.timer
  stale();raf();read({timestamp:99,quaternion:[0,1,0,0]})
  assert.equal(host.timer,live)
  assert(live&&host.raf)
  assert.equal(puts.length,count+1)
  assert.equal(g.status().frame,3)
  assert.equal(g.stats().errors,0)
  page.onUnload()
  assert(sensors.every(s=>s.stops===1&&!s.listeners.size))
  const b=register(t,storage,current,options)
  const restored=await b.ready()
  assert.equal(restored.status().frame,3)
  assert.equal(restored.status().mode,'fixed')
  assert.equal(sensors.length,2)
})

for(const cause of ['show','hide'])test('the latest hide survives a storage callback reentering '+cause,async t=>{
  const storage=disk(),a=register(t,storage),g=await a.ready()
  const {page,wx,host}=a
  assert(await g.select(2))
  g.seek(.625)
  if(cause==='show'){
    page.onHide()
    wx.getStorageSync=function(key){
      delete this.getStorageSync
      page.onHide()
      return this.files.get(key)
    }
    page.onShow()
  }else{
    wx.setStorageSync=function(key,value){
      delete this.setStorageSync
      page.onShow()
      g.seek(1.25)
      page.onHide()
      this.files.set(key,value)
    }
    page.onHide()
  }
  assert(!host.timer&&!host.raf&&!g.status().visible)
  page.onUnload()
  const b=register(t,storage),restored=await b.ready()
  assert.equal(restored.status().frame,cause==='show'?37:75)
  assert.deepEqual(b.puts,[a.puts.at(-1)])
})

test('an interrupted cold read survives unload without ever booting a visible player',async t=>{
  const storage=disk(),a=register(t,storage),g=await a.ready()
  g.seek(.625)
  a.page.onUnload()
  const b=register(t,storage)
  b.wx.getStorageSync=function(key){
    delete this.getStorageSync
    b.page.onHide()
    return this.files.get(key)
  }
  b.page.onShow();await b.page.onReady()
  assert(!b.page.gym&&!b.puts.length)
  b.page.onUnload()
  const c=register(t,storage)
  assert.equal((await c.ready()).status().frame,18)
  assert.deepEqual(c.puts,[a.puts.at(-1)])
})

test('a fatal first flush cannot republish the consumed marker for the next instance',async t=>{
  const storage=disk(),a=register(t,storage),g=await a.ready()
  g.seek(.625)
  a.page.onUnload()
  const b=register(t,storage)
  b.ctx.flush=()=>{throw Error('lost Canvas')}
  const broken=await b.ready()
  b.host.wake();b.host.wake()
  assert(broken.stats().stoppedByError)
  assert.equal(broken.stats().submissions,0)
  assert(!b.host.raf&&!b.host.timer)
  b.page.onUnload()
  assert.equal(storage.files.size,0)
  const c=register(t,storage)
  assert.equal((await c.ready()).status().frame,0)
})

test('a fatal first flush can be retried at the saved position after the host recovers',async t=>{
  const storage=disk(),a=register(t,storage),g=await a.ready()
  assert(await g.select(2,0))
  g.seek(.625)
  a.page.onUnload()
  const b=register(t,storage)
  let broken=true
  b.ctx.flush=function(){if(broken)throw Error('Canvas');this.flushes++}
  const restored=await b.ready()
  b.host.wake();b.host.wake()
  assert(restored.stats().stoppedByError)
  broken=false
  assert(b.key('Enter'))
  const limit=Date.now()+3000
  while(restored.status().loading&&Date.now()<limit)await drain()
  assert(!restored.stats().stoppedByError)
  assert.equal(b.ctx.flushes,1)
  assert.equal(restored.status().frame,37)
  assert.equal(b.puts.at(-1),a.puts.at(-1))
  assert(b.host.timer&&b.host.raf)
})

test('a second interruption before the cold load settles preserves the last committed pose',async t=>{
  const storage=disk(),a=register(t,storage),g=await a.ready()
  assert(await g.select(2,2))
  g.seek(.625);g.pause(true)
  a.page.onUnload()
  const b=register(t,storage)
  b.page.onShow()
  const loading=b.page.onReady()
  assert(b.page.gym.status().loading)
  b.page.onHide();b.page.onUnload()
  assert.equal(await loading,false)
  assert(!b.host.timer&&!b.host.raf&&!b.puts.length)
  const c=register(t,storage),restored=await c.ready()
  assert.deepEqual(c.puts,[a.puts.at(-1)])
  assert.equal(restored.status().frame,37)
  assert(restored.status().paused&&!c.host.timer&&!c.host.raf)
})

for(const [name,make] of [['shared',current],['legacy',legacy]]){
  test(name+' keys keep native Back, suppress progress until new input and cancel a live marker once',async t=>{
    const storage=disk(),a=register(t,storage,make),g=await a.ready()
    const {page,key,host,puts}=a
    assert(await g.select(2))
    g.seek(.625)
    page.onHide();page.onHide()
    assert.equal(a.wx.writes,1)
    assert.equal(storage.files.size,1)
    const n=puts.length
    host.nowMs+=5000
    page.onShow();page.onShow()
    assert.equal(puts.length,n+1)
    assert.equal(g.status().frame,37)
    assert.equal(storage.files.size,0)
    assert(!key('Backspace'))
    assert(!key('KeyX'))
    page.onHide()
    assert.equal(storage.files.size,0)
    page.onShow()
    assert(key('KeyP'))
    page.onUnload()
    assert.equal(storage.files.size,1)
    const b=register(t,storage,make)
    b.page.onShow()
    assert(!b.key('Backspace'))
    b.page.onUnload()
    assert.equal(storage.files.size,0)
  })
}

test('unavailable, throwing, torn, expired or rolled-back storage starts cold without a second upload',async t=>{
  for(const fault of ['missing','throw','torn','expired','rollback','denied']){
    const storage=disk()
    if(fault==='missing')delete storage.setStorageSync
    if(fault==='throw')storage.setStorageSync=()=>{throw Error('full')}
    if(fault==='torn')storage.setStorageSync=(k,v)=>storage.files.set(k,v.slice(0,-1))
    const a=register(t,storage),g=await a.ready()
    g.seek(.625)
    a.page.onUnload()
    if(fault==='expired')storage.at+=1800001
    if(fault==='rollback')storage.at--
    if(fault==='denied')storage.removeStorageSync=()=>{throw Error('denied')}
    const b=register(t,storage),cold=await b.ready()
    assert.equal(cold.status().frame,0,fault)
    assert.equal(b.puts.length,1,fault)
  }
})

test('a stale fallback cannot start a later visit or release its reused zero timer handle',async t=>{
  const {page,host}=register(t)
  page.onShow()
  const stale=host.timer.fn
  page.onHide()
  page.onShow()
  const current=host.timer
  stale()
  assert(!page.gym&&current&&host.timer===current)
  page.onUnload()
  current.fn()
  assert(!host.timer&&!page.gym)
})

test('a hide during fallback registration cancels the late handle even with throwing cleanup',t=>{
  const {page,host}=register(t)
  host.setTimeout=function(...args){
    delete this.setTimeout
    const id=this.setTimeout(...args)
    page.onHide()
    return id
  }
  host.clearTimeout=function(){this.timer=null;throw Error('denied')}
  page.onShow()
  assert(!host.timer&&!page.gym)
})

for(const hook of ['context','image'])test('unload inside '+hook+' cannot publish a retired player',async t=>{
  const {page,host,wx,ctx,puts}=register(t)
  if(hook==='context')wx.createCanvasContext=()=>{page.onUnload();return ctx}
  else{
    const create=ctx.createImageData
    ctx.createImageData=(...args)=>{page.onUnload();return create(...args)}
  }
  page.onShow()
  await page.onReady()
  assert(!page.gym&&!host.raf&&!host.timer)
  assert.equal(puts.length,0)
})

test('a second visit during image allocation cannot publish the retired Canvas',async t=>{
  const a=register(t),{page,ctx,wx,host}=a
  const create=ctx.createImageData,other=plane()
  ctx.createImageData=(...args)=>{
    ctx.createImageData=create
    wx.createCanvasContext=()=>other
    page.onHide();page.onShow()
    return create(...args)
  }
  page.onShow();await page.onReady()
  if(!page.gym)host.wake()
  const limit=Date.now()+3000
  while(page.gym?.status().loading&&Date.now()<limit)await drain()
  assert.equal(ctx.flushes,0)
  assert.equal(other.flushes,1)
  assert(host.timer&&host.raf)
})

test('a synchronous unload during cancellation retains the held position exactly once',async t=>{
  const storage=disk(),a=register(t,storage),g=await a.ready()
  assert(await g.select(2))
  g.seek(.625)
  a.host.clearTimeout=function(...args){
    delete this.clearTimeout
    this.clearTimeout(...args)
    a.page.onUnload()
  }
  a.page.onHide()
  assert(!a.page.gym&&!a.host.timer&&!a.host.raf)
  assert.equal(a.wx.writes,1)
  const b=register(t,storage)
  assert.equal((await b.ready()).status().frame,37)
  assert.deepEqual(b.puts,[a.puts.at(-1)])
})

for(const [name,make] of [['shared',current],['legacy',legacy]]){
  for(const source of ['key getter','HUD'])test(name+' Back during '+source+' takes precedence over the interrupted key',async t=>{
    const storage=disk(),a=register(t,storage,make),g=await a.ready()
    const {page,key}=a
    if(source==='HUD')page.setData=()=>{page.setData=()=>{};key('Backspace')}
    let prevented=false
    page.onKeyUp({
      get code(){if(source==='key getter')key('Backspace');return 'KeyP'},
      preventDefault(){prevented=true}
    })
    const paused=g.status().paused
    page.onUnload()
    assert.equal(storage.files.size,0)
    assert.equal(paused,source==='HUD')
    assert.equal(prevented,false)
  })

  test(name+' stale key getters cannot apply a shortcut to the next visit',async t=>{
    const {ready,page}=register(t,disk(),make),g=await ready()
    let cancelled=false
    page.onKeyUp({
      get code(){page.onHide();page.onShow();return 'KeyP'},
      preventDefault(){cancelled=true}
    })
    assert.equal(g.status().paused,false)
    assert.equal(cancelled,false)
  })
}
