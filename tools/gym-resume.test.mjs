import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {Clock,plane} from './playback-fixtures.mjs'
import {createGym} from '../examples/characters/misa-gym/gym.js'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'
import {SceneCamera} from '../lib/camera.js'

const {files,meta}=gymAssets()
const layer={clip:'jog',asset:'original'}
function mount(t,extras={}){
  const host=new Clock(),ctx=plane(),frames=[],views=[]
  const gym=createGym(ctx,{host,meta,layer,read:key=>files[key],
    onSubmit:f=>frames.push([f.clip.sport,f.clip.model,f.row,createHash('sha256').update(ctx.bytes).digest('hex')]),
    onView:(_,f,source)=>views.push({...source,elapsed:f.elapsedMs}),...extras})
  t.after(async()=>{await gym.dispose();assert(!host.timer&&!host.raf)})
  return {gym,ctx,host,frames,views}
}

test('a cold start uploads the requested pose once, including a paused start and its marker origin',async t=>{
  const control=mount(t)
  assert(await control.gym.show())
  control.gym.seek(.625)
  assert.deepEqual(control.frames.map(f=>f[2]),[0,37])
  for(const paused of [false,true]){
    const {gym,frames,views,ctx,host}=mount(t,{startMs:625})
    if(paused)gym.pause(true)
    assert(await gym.show())
    assert.deepEqual(frames,[control.frames[1]])
    assert.equal(ctx.flushes,1)
    assert.deepEqual(views,[{clip:'jog',visit:1,offsetMs:625,seek:true,elapsed:0}])
    assert.equal(gym.stats().runtimeMs,0)
    assert.equal(!!host.timer,!paused)
    gym.pause(false)
    host.advance(100)
    assert(gym.status().frame>37)
    assert(await gym.select(1))
    assert(await gym.select(2))
    assert.equal(gym.status().frame,0)
  }
  t.diagnostic(JSON.stringify({control:control.frames}))
})

test('a hidden first read retries the same pose, a replacement outfit cannot inherit it',async t=>{
  for(const replace of [true,false]){
    const entered=Promise.withResolvers()
    let block=true
    const {gym,frames,host}=mount(t,{startMs:625,read(key){
      if(block){block=false;entered.resolve();return new Promise(()=>{})}
      return files[key]
    }})
    const stale=gym.show()
    await entered.promise
    await gym.hide()
    if(replace)assert.equal(await gym.select(2,1),false)
    assert(!host.timer&&!host.raf)
    assert.equal(await stale,false)
    assert(await gym.show())
    assert.deepEqual(frames.map(f=>f.slice(0,3)),[replace?[2,1,0]:[2,0,37]])
  }
})

test('initial position is validated before Canvas allocation and adapters retain two-argument play',async t=>{
  for(const startMs of [-1,2500,Infinity,NaN,'625',null])
    assert.throws(()=>createGym({createImageData:()=>assert.fail('early allocation')},{meta,layer,startMs}),RangeError)
  const calls=[]
  const {gym}=mount(t,{startMs:625,schedule:()=>({
    play(...args){calls.push(args)},show(){},hide(){},dispose(){}
  })})
  assert(await gym.show())
  assert.equal(calls.length,1)
  assert.equal(calls[0].length,2)
  assert.equal(calls[0][1].offsetMs,625)
})

for(const winner of ['rope','pressure','failed'])test('a superseded retry reveals only the latest selection or fallback: '+winner,async t=>{
  const {gym,frames,host}=mount(t,{read:id=>winner==='failed'&&id==='songfeng'?null:files[id]})
  assert(await gym.show())
  gym.seek(.625)
  await gym.hide()
  frames.length=0
  await gym.select(1)
  const stale=gym.show()
  const next=winner==='pressure'?gym.pressure():gym.select(3,winner==='failed'?1:0)
  assert.equal(await stale,false)
  await next
  const expected=winner==='rope'?[3,0,0]:[2,0,37]
  assert.deepEqual(frames.map(f=>f.slice(0,3)),[expected])
  assert.equal(gym.status().error,winner==='failed')
  assert(!gym.status().loading)
  assert(host.timer&&host.raf)
  assert.equal(gym.stats().errors,0)
})

test('a show reentering cancellation ends the old sensor session and owns exactly one loop',async t=>{
  const sensors=[]
  const camera=new SceneCamera({clock:()=>0,sensor(){
    const listeners=new Map(),s={stops:0,listeners,start(){},stop(){this.stops++},
      addEventListener:(type,fn)=>listeners.set(type,fn),removeEventListener:key=>listeners.delete(key)}
    sensors.push(s)
    return s
  }})
  const {gym,host,ctx}=mount(t,{camera})
  assert(await gym.show())
  gym.view('head')
  const retired=sensors[0],read=retired.listeners.get('reading'),late=host.timer.fn,raf=host.raf
  host.clearTimeout=function(){delete this.clearTimeout;this.clearTimeout();gym.show()}
  await gym.hide()
  assert.equal(retired.stops,1)
  assert.equal(retired.listeners.size,0)
  assert.equal(sensors.length,2)
  const {flushes}=ctx,{timer}=host
  read({quaternion:[0,0,0,1],timestamp:1});late();raf();gym.show()
  assert.equal(camera.head.seq,0)
  assert.equal(ctx.flushes,flushes)
  assert(timer&&host.raf&&host.timer===timer)
  await gym.hide()
  assert(sensors.every(s=>s.stops===1&&!s.listeners.size))
  assert(!host.timer&&!host.raf)
})
