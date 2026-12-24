// Localhost transport only. Count encoded bodies on the server and decoded
// bytes at the loader separately. Exclude HTTP headers, setup and rendering.
import assert from 'node:assert/strict'
import {AssetLoader} from '../../lib/assets.js'
import {memoryStore,webReader} from '../../lib/asset-io.js'
import {misaPack,version} from './misa.mjs'
import {serve} from './server.mjs'

const pack=misaPack(),damaged=pack.manifest.assets[1].chunks[3]
let blocked=[]
const server=await serve(pack,{respond:reply=>blocked.includes(reply.encoding)&&reply.hash===damaged.sha256?
  {...reply,status:503,body:Buffer.alloc(0)}:reply})
const samples=[]
const read=webReader(server.url+'/chunks')
let store
async function run(stage,id,encoding='identity',offline=false,builtin={}){
  const formats=['br','gzip','identity']
  const encodings=formats.slice(formats.indexOf(encoding))
  const client=new AssetLoader(pack.manifest,{version,read,store,builtin,encodings,concurrency:2,retries:0})
  const first=server.requests.length
  const start=performance.now()
  const load=client.load(id,{offline})
  if(blocked.includes('identity'))await assert.rejects(load,/503/)
  else await load
  const elapsedMs=+(performance.now()-start).toFixed(2)
  const sent=server.requests.slice(first)
  const wireBodyBytes=sent.reduce((n,r)=>n+r.bytes,0)
  const {requests,receivedBytes,hits,writes,invalid,peakActive,peakBytes}=client.stats
  assert.equal(requests,sent.length)
  if(blocked.length){
    assert(sent.every(r=>r.hash===damaged.sha256))
    assert.deepEqual(sent.map(r=>r.encoding),encodings.slice(0,blocked.length+1))
  }else assert(sent.every(r=>r.encoding===encoding))
  samples.push({stage,id,encoding,requests,wireBodyBytes,receivedBytes,elapsedMs,builtin:client.stats.builtin,hits,writes,invalid,
    ...(blocked.length?{attempts:sent.map(({encoding,status,bytes})=>({encoding,status,bytes}))}:{}),
    peakActive,peakBytes,cacheBytes:await store.usage()})
  return requests
}
try{
  for(const mode of ['br','gzip','identity']){
    store=memoryStore({maxBytes:512*1024})
    assert.equal(await run('cold','March',mode),5)
    assert.equal(await run('shared mesh','Jog',mode),2)
    assert.equal(await run('reopen offline','MarchJog',mode,true),0)
  }
  await store.put(damaged.sha256,new Uint8Array(damaged.bytes))
  assert.equal(await run('repair same size','March','br'),1)
  await store.remove(damaged.sha256)
  blocked=['identity']
  assert.equal(await run('missing and unavailable','March'),1)
  blocked=[]
  assert.equal(await run('retry missing','March'),1)
  for(const failed of [['br'],['br','gzip']]){
    await store.remove(damaged.sha256)
    blocked=failed
    assert.equal(await run('fallback after '+failed.join('+'),'March','br'),failed.length+1)
  }
  blocked=[]
  assert.equal(await run('reopen offline','MarchJog','identity',true),0)
  store=memoryStore({maxBytes:512*1024})
  const builtin={Hello:pack.builtin}
  assert.equal(await run('bundled mesh','March','br',false,builtin),2)
  assert.equal(await run('bundled mesh','Jog','br',false,builtin),2)
  assert.equal(await run('bundled offline','MarchJog','br',true,builtin),0)
  console.log(JSON.stringify({node:process.version,platform:process.platform,arch:process.arch,
    maxCacheBytes:store.maxBytes,chunkCount:pack.chunks.size,samples},null,2))
}finally{await server.close()}
