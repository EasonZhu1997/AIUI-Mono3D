import assert from 'node:assert/strict'
import test from 'node:test'
import {setImmediate as drain} from 'node:timers/promises'
import {createGym} from '../examples/characters/misa-gym/gym.js'
import {gymTracks} from '../examples/characters/misa-gym/tracks.js'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'
import {Clock,plane} from './playback-fixtures.mjs'

const {meta,files,pack}=gymAssets()
const [,boxing,jog,rope]=meta.tracks
const never=new Promise(()=>{})

for(const key of ['motion','taichi']){
  test('hide detaches a stalled packaged '+key+' before re-show',{timeout:5000},async t=>{
    const entered=Promise.withResolvers(),host=new Clock()
    let reads=0,settled=false
    const gym=createGym(plane(),{host,meta,read(id){
      if(key===id&&++reads===1){
        entered.resolve()
        return never
      }
      return files[id]
    }})
    t.after(()=>gym.dispose())
    if(key==='motion')assert(await gym.show())
    const stale=(key==='motion'?gym.select(1,2):gym.show()).finally(()=>{settled=true})
    await entered.promise
    await gym.hide()
    assert(!host.raf&&!host.timer)
    const fresh=gym.show()
    await drain()
    t.diagnostic(JSON.stringify({key,reads,settled}))
    assert.equal(reads,2)
    assert.equal(settled,true)
    assert.equal(await stale,false)
    assert.equal(await fresh,true)
    assert.equal(gym.status().sport,key==='motion'?1:0)
    assert.equal(gym.status().loading,false)
    assert.equal(gym.status().error,false)
    await gym.dispose()
    assert.equal(gym.report().characters,0)
    assert.equal(gym.report().assets,null)
    assert(!host.raf&&!host.timer)
  })
}

for(const late of ['resolve','reject']){
  test('an obsolete motion '+late+' cannot overwrite or clear a fresh setup',{timeout:5000},async t=>{
    const old=Promise.withResolvers(),fresh=Promise.withResolvers()
    let reads=0
    const tracks=gymTracks(meta,id=>{
      assert.equal(id,'motion')
      return ++reads===1?old.promise:fresh.promise
    })
    t.after(()=>tracks.dispose())
    const stale=tracks.select(boxing)
    await drain()
    tracks.cancel()
    const a=tracks.select(rope)
    await drain()
    assert.equal(reads,2)
    assert.equal(await stale,undefined)
    old[late](late==='resolve'?files.motion:Error('old host failed'))
    await drain()
    assert.equal(tracks.stats(),null)
    const b=tracks.select(jog)
    fresh.resolve(files.motion)
    assert.equal(await a,undefined)
    const sample=await b
    assert.equal(sample(0).length,336)
    assert.equal(reads,2)
    assert.equal(await tracks.select(jog),sample)
    assert.equal((await tracks.select(rope))(1).length,336)
    await tracks.pressure()
    assert.equal((await tracks.select(boxing))(1).length,336)
    assert.equal(reads,2)
  })
}

test('host re-entry cancels its own read and checked motion retries after bad length or tag',{timeout:5000},async t=>{
  let retry,reads=0
  const bad=Uint8Array.from(files.motion)
  bad[bad.length-1]^=1
  const tracks=gymTracks(meta,()=>{
    if(++reads===1){
      tracks.cancel()
      retry=tracks.select(rope)
      return never
    }
    if(reads===2)return bad.subarray(1)
    if(reads===3)return bad
    return files.motion
  })
  t.after(()=>tracks.dispose())
  const stale=tracks.select(boxing)
  await Promise.resolve()
  await assert.rejects(retry,/Motion mismatch/)
  assert.equal(await stale,undefined)
  await assert.rejects(tracks.select(jog),/Motion mismatch/)
  assert.equal((await tracks.select(rope))(0).length,336)
  assert.equal(reads,4)
})

test('a stalled whole motion releases on pressure or disposal without a new selection',{timeout:5000},async t=>{
  let reads=0
  const tracks=gymTracks(meta,()=>{reads++;return never})
  t.after(()=>tracks.dispose())
  for(const action of ['pressure','dispose']){
    const stale=tracks.select(boxing)
    await drain()
    await tracks[action]()
    assert.equal(await stale,undefined)
    assert.equal(tracks.stats(),null)
  }
  assert.equal(await tracks.select(rope),undefined)
  assert.equal(reads,2)
})

test('chunk cancellation still retries without consulting the packaged motion reader',{timeout:5000},async t=>{
  const host=new Clock(),entered=Promise.withResolvers()
  let hold=true
  const gym=createGym(plane(),{host,meta,read(id){
    assert.notEqual(id,'motion')
    return files[id]
  },assets:{readChunk(part){
    if(hold){entered.resolve(part.signal);return never}
    return pack.chunks.get(part.sha256)
  }}})
  t.after(()=>gym.dispose())
  assert(await gym.show())
  const stale=gym.select(2,0),signal=await entered.promise
  await gym.hide()
  assert(signal.aborted)
  assert.equal(await stale,false)
  assert.equal(gym.report().assets.cacheBytes,0)
  hold=false
  assert(await gym.show())
  assert.equal(gym.status().sport,2)
  assert.equal(gym.report().assets.writes,4)
  await gym.dispose()
  assert(!host.raf&&!host.timer)
})

for(const action of ['replace','pressure']){
  test('selection inside synchronous chunk abort survives '+action,{timeout:5000},async t=>{
    const entered=Promise.withResolvers(),seen=[]
    let newest
    const tracks=gymTracks(meta,assert.fail,{readChunk(part){
      seen.push(part.sha256)
      if(seen.length===1){
        part.signal.addEventListener('abort',()=>{newest=tracks.select(rope)})
        entered.resolve()
        return never
      }
      return pack.chunks.get(part.sha256)
    }})
    t.after(()=>tracks.dispose())
    const stale=assert.rejects(tracks.select(jog),{name:'AbortError'})
    await entered.promise
    const outer=action==='replace'?tracks.select(boxing):tracks.pressure()
    assert(newest)
    const [result,sample]=await Promise.all([outer,newest,stale])
    assert.equal(result,undefined)
    assert.equal(sample(0).length,336)
    assert.equal(await tracks.select(rope),sample)
    assert(!seen.some(hash=>meta.manifest.assets.find(a=>a.id==='boxing').chunks.some(p=>p.sha256===hash)))
    await tracks.pressure()
    const {bytes,active,queued,loads,jobs,cacheBytes}=tracks.stats()
    assert.deepEqual([bytes,active,queued,loads,jobs,cacheBytes],[0,0,0,0,0,0])
  })
}

test('packaged motion fallback still works without AbortController',{timeout:5000},async()=>{
  const saved=globalThis.AbortController
  const tracks=gymTracks(meta,id=>files[id])
  try{
    globalThis.AbortController=undefined
    assert.equal((await tracks.select(boxing))(0).length,336)
    assert.equal(tracks.stats(),null)
    await tracks.pressure()
    assert.equal((await tracks.select(jog))(0).length,336)
  }finally{
    globalThis.AbortController=saved
    await tracks.dispose()
  }
})

test('Gym pressure cannot overwrite the target of a selection started inside abort',{timeout:5000},async t=>{
  const host=new Clock(),entered=Promise.withResolvers()
  let newest,armed=true
  const gym=createGym(plane(),{host,meta,read:id=>files[id],assets:{readChunk(part){
    if(armed){
      armed=false
      part.signal.addEventListener('abort',()=>{newest=gym.select(3,0)})
      entered.resolve()
      return never
    }
    return pack.chunks.get(part.sha256)
  }}})
  t.after(()=>gym.dispose())
  assert(await gym.show())
  const stale=gym.select(2,0)
  await entered.promise
  const pressure=gym.pressure()
  assert(newest)
  assert.equal(await stale,false)
  await pressure
  assert(await newest)
  const {sport,model,target,loading,error}=gym.status()
  assert.deepEqual([sport,model,target,loading,error],[3,0,{sport:3,model:0},false,false])
  await gym.dispose()
  assert(!host.raf&&!host.timer)
})
