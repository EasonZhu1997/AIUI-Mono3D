import assert from 'node:assert/strict'
import test from 'node:test'
import {setImmediate as drain} from 'node:timers/promises'
import {CharacterRack} from '../lib/character.js'
import {createStage} from '../lib/stage.js'
import {createGym} from '../examples/characters/misa-gym/gym.js'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'
import {Clock,plane} from './playback-fixtures.mjs'

const {files,meta}=gymAssets()
const never=new Promise(()=>{})
function stall(id){
  const entered=Promise.withResolvers(),restarted=Promise.withResolvers()
  let reads=0
  return {entered:entered.promise,restarted:restarted.promise,count:()=>reads,read(key){
    if(key===id&&++reads===1){
      entered.resolve()
      return never
    }
    if(key===id)restarted.resolve()
    return files[key]
  }}
}

async function settle(promise){
  let timer
  try{
    return await Promise.race([promise,new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(Error('selection did not settle')),2000)
    })])
  }finally{clearTimeout(timer)}
}

test('Gym re-show retries boxing when the old whole-character reader never responds',{timeout:5000},async t=>{
  const source=stall('boxing'),host=new Clock()
  const gym=createGym(plane(),{meta,host,read:source.read})
  t.after(()=>gym.dispose())
  assert(await gym.show())
  const stale=gym.select(1,2)
  await source.entered
  await gym.hide()
  assert(!host.raf&&!host.timer)
  const retry=gym.show()
  // Signal that the second read began before checking its completion.
  // On the old rack the same unresolved promise was joined indefinitely.
  try{
    await settle(source.restarted)
    assert.equal(await settle(retry),true)
  }
  finally{t.diagnostic(JSON.stringify({reads:source.count(),loading:gym.status().loading}))}
  assert.equal(source.count(),2)
  assert.equal(await settle(stale),false)
  assert.deepEqual([gym.status().sport,gym.status().model,gym.status().loading],[1,2,false])
  await gym.dispose()
  assert.equal(gym.report().characters,0)
  assert(!host.raf&&!host.timer)
})

test('a same-generation A-B-A shares B but cannot replace the final cached A',async t=>{
  const gate=Promise.withResolvers()
  let reads=0
  const rack=new CharacterRack(meta.cast,d=>{reads++;return d.id==='boxing'?gate.promise:files[d.id]})
  t.after(()=>rack.dispose())
  assert(await rack.select('original'))
  const first=rack.current,a=rack.select('boxing'),b=rack.select('boxing')
  assert(await rack.select('original'))
  gate.resolve(files.boxing)
  assert.deepEqual(await settle(Promise.all([a,b])),[false,false])
  assert.equal(reads,2)
  assert.equal(rack.current,first)
  assert.deepEqual([...rack.cache.keys()],['original'])
})

for(const late of ['resolve','reject']){
  test('cancelled character cannot publish or clear the shared replacement on late '+late,{timeout:5000},async t=>{
    const old=Promise.withResolvers(),fresh=Promise.withResolvers(),published=[]
    let reads=0
    const rack=new CharacterRack(meta.cast,()=>++reads===1?old.promise:fresh.promise)
    t.after(()=>rack.dispose())
    const select=()=>rack.select('boxing',undefined,actor=>published.push(actor))
    const a=select(),b=select()
    await drain()
    assert.equal(reads,1)
    rack.cancel()
    assert.equal(rack.pending.size,0)
    const next=select(),job=rack.pending.get('boxing')
    assert(job)
    assert.deepEqual(await settle(Promise.all([a,b])),[false,false])
    assert.equal(reads,2)
    old[late](late==='resolve'?files.boxing:Error('obsolete'))
    await drain()
    assert.equal(rack.current,null)
    assert.equal(rack.pending.get('boxing'),job)
    const join=select()
    fresh.resolve(files.boxing)
    assert.deepEqual(await settle(Promise.all([next,join])),[false,true])
    assert.equal(reads,2)
    assert.deepEqual(published,[rack.current])
    assert.equal(rack.pending.size,0)
  })
}

test('a reentrant reader can cancel itself, retry immediately and fail without poisoning the rack',{timeout:5000},async t=>{
  let calls=0,retry
  const rack=new CharacterRack(meta.cast,function(d){
    assert.equal(this,rack)
    if(++calls===1){
      rack.cancel()
      retry=rack.select(d.id)
      return never
    }
    if(calls===2)throw Error('read failed')
    return calls===3?files.original:files[d.id]
  })
  t.after(()=>rack.dispose())
  const skipped=rack.select('boxing')
  rack.cancel()
  assert.equal(await skipped,false)
  assert.equal(calls,0)
  assert.equal(await settle(rack.select('boxing')),false)
  await assert.rejects(retry,/read failed/)
  assert.equal(rack.pending.size,0)
  await assert.rejects(rack.select('boxing'),/module mismatch/)
  assert(await rack.select('boxing'))
  assert.equal(calls,4)
  assert.equal(rack.current.descriptor.id,'boxing')
})

test('pressure retains only the front frame, disposal retires pending reads and releases actors',{timeout:5000},async t=>{
  let reads=0
  const rack=new CharacterRack(meta.cast,d=>{
    if(d.id!=='boxing')return files[d.id]
    reads++
    return never
  })
  t.after(()=>rack.dispose())
  assert(await rack.select('original'))
  const old=rack.current
  assert(await rack.select('songfeng'))
  const front=rack.current,abandoned=rack.select('boxing')
  await drain()
  rack.pressure()
  assert.equal(await settle(abandoned),false)
  assert.equal(rack.current,front)
  assert.deepEqual([...rack.cache.keys()],['songfeng'])
  assert.throws(()=>old.frame(null,null),/Disposed/)
  let candidate
  assert.equal(await rack.select('original',actor=>{candidate=actor;rack.cancel()}),false)
  assert.throws(()=>candidate.frame(null,null),/Disposed/)
  const last=rack.select('boxing')
  await drain()
  rack.dispose()
  assert.equal(await settle(last),false)
  assert.equal(reads,2)
  assert.throws(()=>front.frame(null,null),/Disposed/)
  assert.deepEqual([rack.current,rack.load,rack.cache.size,rack.pending.size,rack.entries.size],[null,null,0,0,0])
  await assert.rejects(rack.select('boxing'),/Disposed/)
})

test('cancel during Wasm instantiation settles the selection before instantiation finishes',{timeout:5000},async t=>{
  const entered=Promise.withResolvers(),resume=Promise.withResolvers()
  const instantiate=WebAssembly.instantiate
  t.mock.method(WebAssembly,'instantiate',async (...args)=>{
    entered.resolve()
    await resume.promise
    return instantiate(...args)
  })
  const rack=new CharacterRack(meta.cast,d=>files[d.id])
  t.after(()=>rack.dispose())
  const stale=rack.select('boxing')
  await entered.promise
  const job=rack.pending.get('boxing')
  rack.cancel()
  assert.equal(await settle(stale),false)
  assert.equal(await job.ready,null)
  resume.resolve()
  assert(await rack.select('original'))
  assert.deepEqual([...rack.cache.keys()],['original'])
})

test('Stage drops the loading library before a new show for the same actor',{timeout:5000},async t=>{
  const source=stall('boxing'),host=new Clock()
  const scene={layers:[{asset:'boxing',clip:'boxing'}]}
  const stage=createStage(plane(),{scene,meta,host,read:source.read})
  t.after(()=>stage.dispose())
  const stale=stage.show()
  await source.entered
  await stage.hide()
  assert.equal(await stale,false)
  assert(await stage.show())
  assert.equal(source.count(),2)
  assert.equal(stage.stats().actors,1)
  assert(!stage.stats().loading)
  await stage.dispose()
  assert(!host.raf&&!host.timer)
})
