import assert from 'node:assert/strict'
import test from 'node:test'
import {setImmediate as tick} from 'node:timers/promises'
import {actionBank} from './runtime.js'
import {actionSource} from './source.js'
import {actionControls} from './controls.js'
import {clientPins,planFor} from './catalog.mjs'

const plan=planFor('Misa-eye-v3-timed')
const pins=clientPins({...plan.pack.manifest,kind:plan.kind,clips:plan.clips})
function create(){
  const wasm=new WebAssembly.Instance(new WebAssembly.Module(plan.core[plan.name])).exports
  wasm.init()
  return wasm
}

test('reentrant page disposal can subscribe to the same closing bank before abort returns',async()=>{
  const entered=Promise.withResolvers(),late=Promise.withResolvers(),calls=[]
  let current,inside,thrown
  const wasm=create()
  const ui=actionControls({setData:x=>calls.push(x)},wasm,pins,{storage:null,read(part){
    if(!current){
      current=true
      part.signal.addEventListener('abort',()=>{
        try{ui.dispose();inside=true}catch(error){thrown=error}
      },{once:true})
      entered.resolve()
    }
    return late.promise
  }},assert.fail,{hint:'ok',loading:'wait',error:'bad'},()=>({actionBank}))
  assert(ui.key({code:'ArrowDown'}))
  await entered.promise
  ui.dispose()
  late.reject(Error('late transport'))
  await tick()
  assert.ifError(thrown)
  assert(inside)
  assert.deepEqual(calls,[{hint:'wait'}])
  assert(!ui.key({code:'ArrowDown'}))
})

test('a synchronous host close failure rejects all observers and never reopens the bank',async()=>{
  const fault=Error('native close'),entered=Promise.withResolvers()
  let nested,closes=0,writesClosed=0
  const bank=actionBank(create(),pins,{read:assert.fail,hostCache:{
    store:{stats:()=>({bytes:0,peak:0}),get(){entered.resolve();return new Promise(()=>{})},
      dispose(){writesClosed++}},
    dispose(){closes++;nested=bank.dispose();throw fault}
  }})
  const cancelled=assert.rejects(bank.select(1),{name:'AbortError'})
  await entered.promise
  const done=bank.dispose()
  await assert.rejects(done,e=>e===fault)
  assert.equal(nested,done)
  assert.equal(bank.dispose(),done)
  await cancelled
  await tick()
  const s=bank.stats()
  assert(s.closed&&s.disposed)
  for(const k of ['jobs','active','queued','loads','bytes'])assert.equal(s[k],0,k)
  assert.equal(closes,1)
  assert.equal(writesClosed,1)
  await assert.rejects(bank.select(1),/closed/)
})

test('a bridge returning the reentrant close does not consume its own completion',async()=>{
  let nested,stores=0
  const source=actionSource({hostCache:{
    store:{get:()=>null,dispose(){stores++}},
    dispose(){return nested=source.dispose()}
  }})
  const {bytes,sha256}=pins.assets[0].chunks[0]
  await source.assets.store.get(sha256,bytes)
  const done=source.dispose()
  assert.equal(nested,done)
  await done
  assert.equal(stores,1)
  await assert.rejects(source.assets.store.get(sha256,bytes),/closed/)
})

for(const reenter of ['bridge','store']){
  test('a '+reenter+' returning the enclosing bank close cannot wait on itself',{timeout:2000},async()=>{
    const calls=[]
    let nested
    function close(part){
      calls.push(part)
      if(part===reenter)return nested=bank.dispose()
    }
    const bank=actionBank(create(),pins,{hostCache:{
      store:{get:key=>plan.pack.chunks.get(key),dispose:()=>close('store')},
      dispose:()=>close('bridge')
    }})
    assert(await bank.select(1))
    const done=bank.dispose()
    assert.equal(bank.dispose(),done)
    await done
    assert.equal(nested,done)
    assert.deepEqual(calls,['bridge','store'])
    assert.equal(bank.dispose(),done)
  })
}

for(const failed of [null,'bridge','store']){
  test('a concurrent close still awaits independent host work, failure at '+failed,{timeout:2000},async()=>{
    const bridge=Promise.withResolvers(),store=Promise.withResolvers()
    const fault=Error('asynchronous close')
    let nested,settled=false,closes=0
    const bank=actionBank(create(),pins,{hostCache:{
      store:{get:key=>plan.pack.chunks.get(key),dispose(){closes++;return store.promise}},
      dispose(){nested=bank.dispose();return bridge.promise}
    }})
    assert(await bank.select(1))
    const done=bank.dispose()
    const result=failed?assert.rejects(done,error=>error===fault):done
    done.then(()=>{settled=true},()=>{settled=true})
    assert.equal(nested,done)
    await tick()
    assert(!settled)
    assert.equal(closes,0)
    if(failed==='bridge')bridge.reject(fault)
    else bridge.resolve()
    await tick()
    assert(!settled)
    assert.equal(closes,1)
    assert.equal(bank.dispose(),done)
    if(failed==='store')store.reject(fault)
    else store.resolve()
    await result
    assert(settled)
    assert.equal(closes,1)
    assert.equal(bank.dispose(),done)
  })
}
