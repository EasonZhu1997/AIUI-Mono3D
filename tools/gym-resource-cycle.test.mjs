import assert from 'node:assert/strict'
import test from 'node:test'
import {setImmediate as drain} from 'node:timers/promises'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'
import {createGym} from '../examples/characters/misa-gym/gym.js'
import {AssetSlot} from '../lib/assets.js'
import {memoryStore} from '../lib/asset-io.js'
import {Clock,plane} from './playback-fixtures.mjs'

const {meta,files,pack}=gymAssets()
const online=p=>pack.chunks.get(p.sha256)

test('Gym binds optional presentation once per mount and calls the adapter after each upload',async()=>{
  const host=new Clock(),ctx=plane()
  let bindings=0,submitted=0
  Object.defineProperty(ctx,'flush',{get(){throw Error('unavailable extension')}})
  host.bindContext=screen=>{
    assert.equal(screen,ctx)
    bindings++
    return {submit(){submitted++}}
  }
  const gym=createGym(ctx,{host,meta,read:id=>files[id]})
  assert(await gym.show())
  host.advance(130)
  assert(submitted>1)
  assert.equal(bindings,1)
  await gym.dispose()
})

function mount(readChunk=online,options={}){
  const host=new Clock(),screen=plane()
  const gym=createGym(screen,{host,meta,read:id=>files[id],assets:{readChunk},...options})
  return {gym,host,screen}
}

test('Gym releases idle RAM at hide and keeps one playable outfit and the exact paused frame',async()=>{
  let connected=true
  const {gym,host,screen}=mount(p=>{
    if(!connected)throw Error('disconnected')
    return online(p)
  })
  await gym.show()
  assert(await gym.select(2,0))
  host.advance(750)
  gym.pause(true)
  const saved=screen.bytes.slice(),{frame}=gym.status()
  assert.equal(gym.report().characters,2)
  assert.equal(gym.report().assets.cacheBytes,201600)
  connected=false
  for(let i=0;i<12;i++){
    const hidden=gym.hide()
    assert.equal(gym.report().assets.cacheBytes,0)
    assert.equal(gym.report().characters,1)
    assert(!host.raf&&!host.timer)
    await hidden
    const count=screen.flushes
    host.advance(host.nowMs+1500)
    assert.equal(screen.flushes,count)
    await gym.show()
    assert.equal(gym.status().frame,frame)
    assert.deepEqual(screen.bytes,saved)
    await gym.pressure()
    assert(await gym.select(2,1))
    assert(await gym.select(2,0))
    assert.equal(gym.report().assets.requests,4)
  }
  gym.pause(false)
  assert(host.timer&&host.raf)
  const stopped=gym.dispose()
  assert.equal(gym.dispose(),stopped)
  await stopped
  assert(!host.timer&&!host.raf)
  assert.equal(gym.report().characters,0)
  assert.equal(gym.report().assets,null)
})

test('a hidden change retries once on show, pressure drops its intent and disposal rejects late promotion',
  {timeout:5000},async()=>{
  for(const action of ['hide','pressure','dispose']){
    const gate=Promise.withResolvers(),started=Promise.withResolvers()
    let hold=true
    const {gym,host,screen}=mount(part=>{
      if(hold){started.resolve(part.signal);return gate.promise}
      return online(part)
    })
    await gym.show()
    const stale=gym.select(2,0)
    const signal=await started.promise
    await gym[action]()
    assert(signal.aborted)
    assert.equal(await stale,false)
    assert.equal(gym.status().loading,false)
    hold=false
    if(action==='hide'){
      assert(await gym.show())
      assert.equal(gym.status().sport,2)
      assert.equal(gym.report().assets.writes,4)
    }else if(action==='pressure'){
      await gym.hide()
      await gym.show()
      assert.equal(gym.status().sport,0)
      assert.equal(gym.report().assets.writes,0)
    }
    const count=screen.flushes,current=gym.status()
    gate.reject(Error('late host rejection'))
    await drain()
    assert.equal(screen.flushes,count)
    assert.deepEqual(gym.status(),current)
    await gym.dispose()
    assert(!host.raf&&!host.timer)
  }
})

test('a borrowed store survives hide, pressure and disposal, including a fresh offline Gym',async()=>{
  const store=memoryStore()
  const first=mount(online,{assets:{store,readChunk:online}}).gym
  await first.show()
  await first.select(2,0)
  await first.hide()
  await first.pressure()
  await first.dispose()
  assert.equal(await store.usage(),201600)
  const second=mount(null,{assets:{store,offline:true,readChunk:assert.fail}}).gym
  await second.show()
  assert(await second.select(2,0))
  assert.equal(second.report().assets.requests,0)
  assert.equal(second.report().assets.hits,4)
  await second.dispose()
  await store.dispose()
  assert.equal(store.stats().bytes,0)
})

test('a newer selection issued inside onChange wins, without starting a stale transport',async()=>{
  let gym,newer
  const seen=[]
  gym=mount(p=>{seen.push(p.sha256);return online(p)},{onChange(state){
    if(state.loading&&state.target.sport===2)newer=gym.select(3,0)
  }}).gym
  await gym.show()
  assert.equal(await gym.select(2,0),false)
  assert(await newer)
  assert.equal(gym.status().sport,3)
  assert.deepEqual(seen,meta.manifest.assets.find(a=>a.id==='rope').chunks.map(c=>c.sha256))
  await gym.dispose()
})

test('synchronous abort re-entry wins over the enclosing replacement, including dispose and external abort',
  {timeout:2000},async()=>{
  for(const action of ['select','dispose','external']){
    const slot=new AssetSlot('initial'),external=new AbortController(),order=[]
    let newest
    const loader={load(id,{signal}){
      order.push(id)
      if(id!=='A')return id
      signal.addEventListener('abort',()=>{
        if(action==='select')newest=slot.select(loader,'C')
        if(action==='dispose')slot.dispose()
        if(action==='external')external.abort()
      })
      return new Promise(()=>{})
    }}
    const first=assert.rejects(slot.select(loader,'A'),{name:'AbortError'})
    const second=slot.select(loader,'B',{signal:external.signal})
    if(newest)assert.equal(await newest,'C')
    await first
    await assert.rejects(second,{name:'AbortError'})
    assert.deepEqual(order,newest?['A','C']:['A'])
    assert.equal(slot.current,newest?'C':action==='dispose'?null:'initial')
    assert.equal(slot.generation,newest?1:0)
    assert.equal(slot.pending,null)
  }
})
