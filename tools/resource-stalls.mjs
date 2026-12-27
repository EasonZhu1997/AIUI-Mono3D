// Run alone with node --expose-gc tools/resource-stalls.mjs. The host keeps
// unresolved operations alive, but never receives an instruction to settle
// until after the first collection. This probes JS reachability, not RSS.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {setImmediate as tick} from 'node:timers/promises'
import {runInNewContext} from 'node:vm'
import {bundleModules} from './bundle.mjs'
import {planFor} from './aix-layers/catalog.mjs'

if(!globalThis.gc)throw Error('Use --expose-gc for the isolated resource probe')

const {pack}=planFor('Misa-eye-v3-timed')
const part=pack.manifest.assets[0].chunks[0]
const raw=pack.chunks.get(part.sha256)
const digest=data=>createHash('sha256').update(data).digest('hex')
assert.equal(digest(raw),part.sha256)
const manifest={format:1,version:'probe',assets:[{id:'a',...part,chunks:[part]}]}
const held=[],callbacks=[],tracked=[]
function watch(name,value){
  tracked.push([name,new WeakRef(value)])
  return value
}
// Observe only the two modules in this private realm. No production global
// or shared typed-array prototype is patched.
let phase
const bytes=new Proxy(Uint8Array,{construct(target,args){
  const value=Reflect.construct(target,args)
  if(phase&&args[0]===part.bytes)watch(phase+' output',value)
  return value
}})
const code=bundleModules(['lib/asset-io.js','lib/assets.js'])
const {AssetLoader,AssetSlot,webReader,inkReader}=runInNewContext(
  code+'\n;({AssetLoader,AssetSlot,webReader,inkReader})',
  {Uint8Array:bytes,ArrayBuffer,AbortController,setTimeout,clearTimeout,crypto:{subtle:{digest:stall}}})

function stall(){
  const gate=Promise.withResolvers()
  held.push(gate)
  return gate.promise
}
function stream(){
  let first=true
  return {status:200,body:{getReader:()=>({
    read(){if(!first)return stall();first=false;return {done:false,value:raw}},
    cancel(){},releaseLock(){}
  })}}
}
function retry(){
  let first=true
  return ()=>{
    if(!first)return stall()
    first=false
    const detail=watch('failure bytes',new Uint8Array(raw))
    throw watch('first failure',Object.assign(Error('temporary'),{detail}))
  }
}
function finalDigest(){
  let first=true
  return data=>{if(!first)return stall();first=false;return digest(data)}
}
function writer(when){
  let gets=0
  return {
    get:()=>when==='readback'&&++gets===2?stall():null,
    put:()=>when==='put'?stall():true
  }
}
function options(when){
  switch(when){
    case 'stream':return {read:webReader('fixture',{fetch:stream,requireStream:true})}
    case 'buffer':return {read:webReader('fixture',{fetch:()=>({status:200,arrayBuffer:stall})})}
    case 'transport-digest':return {read:webReader('fixture',{digest:stall,fetch:()=>({
      status:200,arrayBuffer:()=>watch('transport input',new Uint8Array(raw).buffer)
    })})}
    case 'webcrypto':return {read:()=>watch('webcrypto bytes',new Uint8Array(raw))}
    case 'native':return {read:inkReader('fixture',{request({success,fail}){callbacks.push({success,fail});return {abort(){}}}})}
    case 'get':return {store:{get:stall,put:assert.fail},read:assert.fail}
    case 'read':return {read:stall}
    case 'retry':return {read:retry(),retries:1}
    case 'put':
    case 'readback':return {store:writer(when),read:()=>watch(when+' bytes',new Uint8Array(raw)),digest}
    case 'digest':return {read:()=>raw,digest:finalDigest()}
    case 'prepare':return {read:()=>raw,digest}
  }
}

async function exercise(when){
  const controller=watch(when+' controller',new AbortController())
  const loader=watch(when+' loader',new AssetLoader(manifest,{
    version:'probe',store:null,retries:0,...options(when)
  }))
  const slot=when==='prepare'?watch('slot',new AssetSlot(null)):null
  phase=when
  const num=held.length+callbacks.length
  const {signal}=controller
  const pending=slot?slot.select(loader,'a',{signal,prepare:stall}):loader.load('a',{signal})
  const rejected=assert.rejects(pending,{name:'AbortError'})
  await tick()
  assert.equal(held.length+callbacks.length,num+1,when)
  controller.abort()
  await rejected
  slot?.dispose()
  await loader.dispose()
  for(const k of ['loads','bytes','active','jobs','queued'])assert.equal(loader.resourceStats()[k],0)
  phase=null
}
async function collect(label){
  for(let n=0;n<3;n++){await tick();globalThis.gc()}
  const live=tracked.filter(([,ref])=>ref.deref()).map(([name])=>name)
  console.log(JSON.stringify({label,held:held.length+callbacks.length,tracked:tracked.length,live,
    arrayBuffers:process.memoryUsage().arrayBuffers}))
  return live
}
const modes=['stream','buffer','transport-digest','native','webcrypto','get','read','retry','put','readback','digest','prepare']
await collect('baseline')
for(const name of modes)await exercise(name)
const survivors=await collect('cancelled with host still pending')
function settle(){
  for(const gate of held.splice(0))gate.reject(Error('late'))
  for(const cb of callbacks.splice(0))cb.fail()
}
settle()
assert.deepEqual(await collect('late results drained'),[])
assert.deepEqual(survivors,[])
