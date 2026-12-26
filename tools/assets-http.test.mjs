import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {AssetLoader,AssetSlot} from '../lib/assets.js'
import {webReader,memoryStore} from '../lib/asset-io.js'
import {actor,meshBytes,poseBytes} from '../examples/assets/actor.js'
import {misaPack,kernel,version} from '../examples/assets/misa.mjs'
import {serve} from '../examples/assets/server.mjs'
import {misa} from '../examples/characters/misa-4062/render.mjs'

const pack=misaPack(),{manifest,chunks}=pack
const source=readFileSync(new URL('../examples/characters/misa-4062/poses.bin',import.meta.url))
const march=Buffer.concat([source.subarray(0,meshBytes),source.subarray(meshBytes+150*poseBytes,meshBytes+300*poseBytes)])
async function local(t,respond){
  const server=await serve(pack,{respond})
  t.after(()=>server.close())
  const loader=opts=>new AssetLoader(manifest,{version,retries:0,read:webReader(server.url+'/chunks'),...opts})
  return {loader,requests:server.requests}
}

test('HTTP br, gzip and identity deliver identical raw chunks and an offline reopen transfers nothing',async t=>{
  const {loader,requests}=await local(t)
  for(const encoding of ['br','gzip','identity']){
    requests.length=0
    const store=memoryStore(),encodings=encoding==='identity'?[encoding]:[encoding,'identity']
    const active=loader({store,encodings})
    assert.deepEqual(Buffer.from(await active.load('March')),march)
    assert.equal(requests.length,5)
    assert(requests.every(r=>r.encoding===encoding))
    const wire=requests.reduce((n,r)=>n+r.bytes,0)
    if(encoding==='identity')assert.equal(wire,march.length)
    else assert(wire<march.length)
    assert.equal(active.stats.receivedBytes,march.length)
    for(const {hash} of requests){
      const original=chunks.get(hash)
      assert.deepEqual(Buffer.from(await store.get(hash,original.length)),original)
    }
    await active.load('Jog')
    assert.equal(requests.length,7)
    assert.equal(active.stats.hits,3)
    const reopened=loader({store})
    const combined=await reopened.load('MarchJog',{offline:true})
    assert.equal(combined.length,meshBytes+300*poseBytes)
    assert.equal(requests.length,7)
    assert.equal(reopened.stats.hits,7)
    assert.equal(reopened.stats.requests,0)
    assert.equal(await store.usage(),combined.length)
  }
})

test('a bundled movement serves its own mesh to other clips and only damaged slices need replacement',async t=>{
  const {loader,requests}=await local(t)
  const builtin={Hello:new Uint8Array(pack.builtin)}
  const client=loader({builtin})
  await client.load('Hello',{offline:true})
  assert.equal(requests.length,0)
  assert.deepEqual(Buffer.from(await client.load('March')),march)
  assert.equal(requests.length,2)
  assert.equal(await client.store.usage(),150*poseBytes)
  builtin.Hello[4]^=1
  assert.deepEqual(Buffer.from(await client.load('March')),march)
  assert.equal(requests.length,3)
  assert.equal(client.stats.invalid,1)
  assert.deepEqual(Buffer.from(await client.load('Hello',{offline:true})),pack.builtin)
  assert.throws(()=>loader({builtin:{Hello:Uint8Array.of(1)}}),/built-in/)
})

test('missing Content-Encoding, wrong status, oversized, short and equal-length corruption fall back per object',async t=>{
  const {loader,requests}=await local(t,reply=>{
    if(reply.encoding==='br')return {...reply,encoding:'identity'} // unlabelled compressed file
    if(reply.encoding==='gzip'){
      const data=chunks.get(reply.hash)
      const i=manifest.assets[1].chunks.findIndex(p=>p.sha256===reply.hash)
      if(i===0)return {...reply,status:503}
      if(i===1)return {...reply,encoding:'identity',body:Buffer.concat([data,Buffer.from([0])])}
      if(i===2)return {...reply,encoding:'identity',body:data.subarray(0,-1)}
      if(i===3)return {...reply,encoding:'identity',body:Buffer.alloc(data.length)}
    }
    return reply
  })
  const client=loader({encodings:['br','gzip','identity']})
  assert.deepEqual(Buffer.from(await client.load('March')),march)
  assert.equal(requests.length,14)
  assert.equal(client.stats.invalid,1)
  assert.equal(client.stats.writes,5)
  assert.deepEqual(Buffer.from(await client.load('March',{offline:true})),march)
  assert.equal(requests.length,14)
})

test('disconnect, reconnect, missing file and same-size corruption each request only the affected object',async t=>{
  const damaged=manifest.assets[1].chunks[3]
  let disconnected=true
  const {loader,requests}=await local(t,reply=>disconnected&&reply.hash===damaged.sha256?
    {...reply,body:Buffer.alloc(0),status:503}:reply)
  const store=memoryStore(),slot=new AssetSlot(pack.builtin)
  await assert.rejects(slot.select(loader({store}),'March'),/503/)
  assert.equal(requests.length,5)
  assert.equal(slot.current,pack.builtin)
  disconnected=false
  const ensure=async()=>{
    requests.length=0
    await assert.rejects(slot.select(loader({store}),'March',{offline:true}),/offline/)
    assert.equal(requests.length,0)
    assert.deepEqual(Buffer.from(await slot.select(loader({store}),'March')),march)
    assert.deepEqual(requests.map(r=>r.hash),[damaged.sha256])
  }
  await ensure()
  await store.put(damaged.sha256,new Uint8Array(damaged.bytes))
  await ensure()
  await store.remove(damaged.sha256)
  await ensure()
  await store.put(damaged.sha256,new Uint8Array(1))
  await ensure()
  assert.equal(await store.usage(),march.length)
})

test('reassembled bytes render all 1350 real poses identically to the original crop renderer',async()=>{
  const reference=await misa()
  const client=new AssetLoader(manifest,{version,read:part=>chunks.get(part.sha256)})
  let frames=0
  for(const clip of reference.clips){
    const loaded=await actor(kernel,await client.load(clip.id))
    assert.equal(loaded.count,clip.count)
    for(let i=0;i<clip.count;i++){
      const rgba=loaded.frame(i),crop=clip.draw(i)
      for(let y=0,pos=0;y<clip.height;y++){
        let k=4*((clip.y+y)*480+clip.x)+1
        for(let x=0;x<clip.width;x++,k+=4){
          if(crop[pos++]!==rgba[k])assert.fail(clip.id+' frame '+i+' pixel '+x+','+y)
        }
      }
      frames++
    }
  }
  assert.equal(frames,1350)
  assert.equal(client.stats.requests,21)
  assert.equal(await client.store.usage(),source.length)
})
