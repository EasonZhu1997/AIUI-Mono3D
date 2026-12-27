import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as tick} from 'node:timers/promises'
import {actionBank} from './runtime.js'
import {actionSource} from './source.js'
import {inkCache,cacheChannel} from './ink-cache.js'
import {planFor,clientPins} from './catalog.mjs'

const plan=planFor('Misa-eye-v3-timed')
const pins=clientPins({...plan.pack.manifest,clips:plan.clips,kind:plan.kind})
const module=new WebAssembly.Module(plan.core[plan.name])
const read=part=>plan.pack.chunks.get(part.sha256)
function mount(t,options){
  const wasm=new WebAssembly.Instance(module).exports
  wasm.init()
  const bank=actionBank(wasm,pins,{storage:null,read,...options})
  t.after(()=>bank.dispose())
  return bank
}
function unanswered(){
  const hostCache=inkCache(),sent=[]
  hostCache.receive({postMessage:m=>sent.push(m)},{origin:cacheChannel,data:{op:'bind',session:'test'}})
  return {hostCache,sent}
}
function idle(bank){
  const s=bank.stats()
  for(const key of ['waiting','loads','active','jobs','queued','bytes','storageErrors'])assert.equal(s[key],0,key)
  assert(!s.slot.pending&&!s.slot.loading)
}

test('pressure before the lazy cache read never posts abandoned requests',async t=>{
  const {hostCache,sent}=unanswered()
  const bank=mount(t,{hostCache})
  const stale=assert.rejects(bank.select(1,assert.fail),{name:'AbortError'})
  await bank.pressure()
  await stale
  assert.deepEqual(sent.map(m=>m.op),[])
  idle(bank)
  const next=assert.rejects(bank.select(1,assert.fail),{name:'AbortError'})
  await tick()
  assert.deepEqual(sent.map(m=>m.op),['get','get'])
  assert.equal(bank.stats().waiting,2)
  await bank.pressure()
  await next
  assert.equal(bank.stats().waiting,0)
})

test('usage cannot create a new host waiter after pressure',async t=>{
  const {hostCache,sent}=unanswered()
  const source=actionSource({hostCache})
  t.after(()=>source.dispose())
  const part=pins.assets[0].chunks[0]
  const get=source.assets.store.get(part.sha256,part.bytes)
  const usage=source.usage()
  // Keep a failing baseline from leaking fixture cleanup into the next test.
  get.catch(()=>{})
  usage.catch(()=>{})
  await source.pressure()
  await tick()
  assert.equal(source.stats().waiting,0)
  assert.deepEqual(sent,[])
  assert.equal(await get,null)
  await assert.rejects(usage,{name:'AbortError'})
})

test('a synchronous cache error is reported after cancelling the old selection',async t=>{
  const fault=Error('cache pressure failed')
  const store={
    get:assert.fail,stats:()=>({bytes:0,peak:0}),dispose(){},
    pressure(){throw fault}
  }
  const bank=mount(t,{hostCache:{store,dispose(){}}})
  const stale=assert.rejects(bank.select(1,assert.fail),{name:'AbortError'})
  await assert.rejects(bank.pressure(),error=>error===fault)
  await stale
  idle(bank)
})

test('pressure leaves a replacement started in an abort handler intact',async t=>{
  const entered=Promise.withResolvers(),late=Promise.withResolvers(),published=[]
  let replacement
  const bank=mount(t,{read(part){
    if(!replacement&&!part.signal.aborted&&part.sha256===pins.assets[0].chunks[0].sha256){
      part.signal.addEventListener('abort',()=>{
        replacement=bank.select(1,i=>published.push(i))
        replacement.catch(()=>{})
      },{once:true})
      entered.resolve()
      return late.promise
    }
    return read(part)
  }})
  const old=assert.rejects(bank.select(1,assert.fail),{name:'AbortError'})
  await entered.promise
  await bank.pressure()
  await old
  assert.equal(await replacement,true)
  late.reject(Error('stale'))
  await tick()
  assert.deepEqual(published,[1])
  assert.equal(bank.stats().current,1)
  assert.equal(bank.stats().activeBytes,pins.assets[0].bytes)
  idle(bank)
})
