import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,writeFileSync,rmSync,readdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {brotliDecompressSync,gunzipSync} from 'node:zlib'
import {setTimeout as sleep} from 'node:timers/promises'
import {buildAssets} from './assets.mjs'
import {AssetLoader,AssetSlot} from '../lib/assets.js'
import {memoryStore,opfsStore,inkReader,webReader,sha256} from '../lib/asset-io.js'

const version='r1',bytes=(...args)=>Uint8Array.of(...args)
function setup(assets,options={}){
  const {manifest,chunks}=buildAssets({version,assets,chunkBytes:3})
  const read=({sha256})=>chunks.get(sha256)
  const loader=new AssetLoader(manifest,{version,read,...options})
  return {loader,manifest,chunks,read}
}
const cancelled={name:'AbortError'}

test('offline CLI preserves source boundaries, writes one object per SHA and never overwrites',t=>{
  const dir=mkdtempSync(join(tmpdir(),'mono3d-assets-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const spec=join(dir,'input.json'),out=join(dir,'pack')
  writeFileSync(join(dir,'mesh'),bytes(1,2))
  writeFileSync(join(dir,'run'),bytes(3,4,5,6))
  writeFileSync(spec,JSON.stringify({version,chunkBytes:3,assets:{run:['mesh','run'],other:'run'}}))
  const run=()=>execFileSync(process.execPath,[fileURLToPath(new URL('./assets.mjs',import.meta.url)),
    spec,out,'--http'],{stdio:'pipe'})
  assert.deepEqual(JSON.parse(run()),{version,assets:2,chunks:3,rawBytes:6})
  const json=readFileSync(join(out,'manifest.json'),'utf8')
  assert(!json.includes(dir))
  assert.equal(readdirSync(out).length,10)
  const [a,b]=JSON.parse(json).assets
  assert.deepEqual(a.chunks.slice(1),b.chunks)
  for(const chunk of a.chunks){
    const path=join(out,chunk.sha256+'.bin'),raw=readFileSync(path)
    assert.equal(raw.length,chunk.bytes)
    assert.deepEqual(brotliDecompressSync(readFileSync(path+'.br')),raw)
    assert.deepEqual(gunzipSync(readFileSync(path+'.gz')),raw)
  }
  assert.throws(run,/EEXIST/)
  assert.equal(readFileSync(join(out,'manifest.json'),'utf8'),json)
})

test('validate versions, descriptors, bounds, byte budget and ordered whole digest before publishing',async()=>{
  const {manifest,read}=setup({a:bytes(1,2,3,4)})
  let requests=0
  const make=(opts={})=>new AssetLoader(manifest,{version,read:p=>{requests++;return read(p)},...opts})
  for(const o of [{version:undefined},{version:'r2'},{maxChunkBytes:2},{maxBytes:0},
    {concurrency:0},{retries:-1},{encodings:['br']},{encodings:['zstd','identity']}])
    assert.throws(()=>make(o))
  for(const mutate of [a=>a.push(a[0]),a=>a[0].bytes++,a=>a[0].chunks[0].sha256='../path',
    a=>a[0].chunks[1].sha256=a[0].chunks[0].sha256,a=>a[0].chunks=[]]){
    const copy=structuredClone(manifest)
    mutate(copy.assets)
    assert.throws(()=>new AssetLoader(copy,{version}))
  }
  const loader=make({maxBytes:3})
  for(const opts of [{},{offset:4},{length:0},{length:1.25},{offset:-1},{version:'r2'}])
    await assert.rejects(loader.load('a',opts))
  await assert.rejects(loader.load('missing'))
  assert.equal(requests,0)
  manifest.assets[0].chunks.reverse()
  assert.deepEqual(await loader.load('a',{length:3}),bytes(1,2,3))
  const slot=new AssetSlot('builtin')
  await assert.rejects(slot.select(make(),'a'),/SHA-256/)
  assert.equal(slot.current,'builtin')
  assert.throws(()=>buildAssets({version,assets:{a:bytes(1)},chunkBytes:0}))
})

test('sparse reads of long sequences verify only touched chunks and reuse repeated data',async()=>{
  const part=bytes(1,2,3)
  const {loader}=setup({long:[part,bytes(4,5,6),part,...Array(1000).fill(bytes(7,8,9))]},
    {maxBytes:7,store:null})
  const progress=[]
  const data=await loader.load('long',{offset:1,length:7,onProgress:p=>progress.push(p.loaded)})
  assert.deepEqual(data,bytes(2,3,4,5,6,1,2))
  assert.equal(loader.stats.requests,2)
  assert.equal(progress.at(-1),7)
  assert.deepEqual(await loader.load('long',{offset:3006}),bytes(7,8,9))
  assert.equal(loader.stats.requests,3)
})

test('bound global parallelism, share flights across actors and isolate output mutations',async()=>{
  const mesh=bytes(1,2,3,4,5,6),motion=bytes(7,8,9)
  let active=0,peak=0
  const {loader,read}=setup({one:[mesh,motion],two:[mesh,bytes(1),motion],three:[bytes(55),bytes(56)]},{
    concurrency:2,read:async p=>{
      peak=Math.max(peak,++active)
      await sleep(5)
      active--
      return read(p)
    }})
  const [a,b]=await Promise.all(['one','two','three','one'].map(id=>loader.load(id)))
  assert.equal(peak,2)
  assert.equal(loader.stats.requests,6)
  assert(loader.stats.shared>=2)
  a[0]=0
  assert.equal(b[0],1)
  assert.equal((await loader.load('one',{offline:true}))[0],1)
  assert.equal(loader.reserved,0)
  assert.equal(loader.jobs.size,0)
})

test('abort one subscriber without cancelling its peers, then cancel pending and queued I/O',async()=>{
  const hold=Promise.withResolvers(),started=Promise.withResolvers()
  const {loader,read}=setup({a:bytes(1),b:bytes(2)},{concurrency:1,maxBytes:3,
    read:async p=>{started.resolve(p.signal);await hold.promise;return read(p)}})
  const first=new AbortController(),queued=new AbortController()
  const one=loader.load('a',{signal:first.signal}),two=loader.load('a')
  const three=loader.load('b',{signal:queued.signal}),sharedSignal=await started.promise
  await assert.rejects(loader.load('b'),/budget/)
  first.abort()
  queued.abort()
  await assert.rejects(one,cancelled)
  await assert.rejects(three,cancelled)
  assert.equal(sharedSignal.aborted,false)
  assert.equal(loader.queue.length,0)
  assert.equal(loader.jobs.size,1)
  hold.resolve()
  assert.deepEqual(await two,bytes(1))
  assert.equal(loader.stats.requests,1)
  await assert.rejects(loader.load('b',{signal:first.signal}),cancelled)
  assert.deepEqual(await loader.load('b'),bytes(2))
})

test('rapid selection releases a single-asset budget and ignores failures from old decoders',async()=>{
  const {loader}=setup({a:bytes(1),b:bytes(2)},{maxBytes:1})
  const slot=new AssetSlot('builtin')
  const first=slot.select(loader,'a'),second=slot.select(loader,'b'),third=slot.select(loader,'a')
  await Promise.all([assert.rejects(first,cancelled),assert.rejects(second,cancelled)])
  assert.deepEqual(await third,bytes(1))
  assert.equal(loader.stats.peakBytes,1)
  const started=Promise.withResolvers(),gate=Promise.withResolvers()
  const old=slot.select(loader,'b',{prepare:()=>{started.resolve();return gate.promise}})
  await started.promise
  await slot.select(loader,'a')
  gate.reject(Error('obsolete decoder failed'))
  await assert.rejects(old,cancelled)
  assert.deepEqual(slot.current,bytes(1))
})

test('late network, late preparation, wrong versions and rejected candidates retain the visible actor',async()=>{
  const slot=new AssetSlot('builtin'),gate=Promise.withResolvers(),start=Promise.withResolvers()
  const {loader,read}=setup({a:bytes(1),b:bytes(2)},{read:async p=>{
    if(read(p)[0]===1){start.resolve(p.signal);await gate.promise}
    return read(p)
  }})
  const old=slot.select(loader,'a')
  const signal=await start.promise
  const selected=slot.select(loader,'b',{prepare:()=>42})
  await assert.rejects(old,cancelled)
  assert(signal.aborted)
  assert.equal(await selected,42)
  gate.resolve()
  await assert.rejects(slot.select(loader,'a',{version:'r2'}),/version/)
  await assert.rejects(slot.select(loader,'b',{prepare(){throw Error('bad model')}}),/bad model/)
  assert.equal(slot.current,42)
  const preparing=Promise.withResolvers(),finish=Promise.withResolvers()
  const late=slot.select(loader,'a',{prepare(){preparing.resolve();return finish.promise}})
  await preparing.promise
  await slot.select(loader,'b',{prepare:()=>43})
  finish.resolve(0)
  await assert.rejects(late,cancelled)
  assert.equal(slot.current,43)
  const cancel=new AbortController()
  const pending=slot.select(loader,'a',{signal:cancel.signal})
  cancel.abort()
  await assert.rejects(pending,cancelled)
  slot.reset()
  assert.equal(slot.current,'builtin')
})

test('retries stop at the configured count, failures preserve independent verified parts',async()=>{
  let available=false
  const {loader,read}=setup({a:bytes(1,2,3,4,5,6,7)},{retries:1,read:p=>{
    if(read(p)[0]===4&&!available)throw Error('network')
    return read(p)
  }})
  await assert.rejects(loader.load('a'),/network/)
  assert.equal(loader.stats.requests,4)
  await assert.rejects(loader.load('a',{offline:true}),/offline/)
  assert.equal(loader.stats.requests,4)
  available=true
  assert.deepEqual(await loader.load('a'),bytes(1,2,3,4,5,6,7))
  assert.equal(loader.stats.requests,5)
  assert.equal(loader.stats.writes,3)
})

test('storage failure, insufficient capacity and corrupted readback never masquerade as a durable copy',async()=>{
  const limited=memoryStore({maxBytes:3})
  const {loader}=setup({a:bytes(1,2,3,4,5,6)},{store:limited})
  assert.deepEqual(await loader.load('a'),bytes(1,2,3,4,5,6))
  assert.equal(await limited.usage(),3)
  assert.equal(loader.stats.skipped,1)
  await assert.rejects(loader.load('a',{offline:true}),/offline/)
  for(const store of [opfsStore(null),{get:()=>null,put:()=>{throw Error('storage full')}},
    {get:()=>bytes(8),put:()=>true}]){
    const {loader}=setup({a:bytes(1)},{store})
    assert.deepEqual(await loader.load('a'),bytes(1))
    assert.equal(loader.stats.writes,0)
    assert(loader.stats.storageErrors>0)
    await assert.rejects(loader.load('a',{offline:true}),/offline/)
  }
  assert.equal(await sha256(bytes(97,98,99)),'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  const bad=setup({a:bytes(1)},{digest:()=>'',retries:0})
  await assert.rejects(bad.loader.load('a'),/SHA-256/)
  assert.equal(await bad.loader.store.usage(),0)
})

test('OPFS accounts for previously stored files and accepts both Ink and Web iterators',async()=>{
  const data=new Map()
  const storage={getDirectory:()=>({getDirectoryHandle:()=>dir})}
  const dir={
    keys:()=>data.keys(),
    removeEntry(name,options){assert.equal(options.recursive,false);data.delete(name)},
    getFileHandle(name,{create}){
      if(!data.has(name)&&!create)throw Object.assign(Error(),{name:'NotFoundError'})
      let pending
      return {
        getFile:()=>({size:data.get(name).length,arrayBuffer:()=>data.get(name).buffer}),
        createWritable:()=>({write(v){pending=new Uint8Array(v)},close(){data.set(name,pending)}})
      }
    }
  }
  const first=opfsStore(storage,{maxBytes:4}),hash=await sha256(bytes(1,2,3))
  await first.put(hash,bytes(1,2,3))
  dir.keys=async function*(){yield* data.keys()}
  const second=opfsStore(storage,{maxBytes:4})
  assert.equal(await second.usage(),3)
  assert.equal(await second.put(await sha256(bytes(4,5)),bytes(4,5)),false)
  assert.deepEqual(await second.get(hash,3),bytes(1,2,3))
  await second.remove(hash)
  assert.equal(await second.usage(),0)
  assert.throws(()=>second.get('../file',4))
})

test('Ink request abort and timeout stop native work, late callbacks have no effect',async()=>{
  let aborts=0,late
  const wx={request(opts){
    assert.equal(opts.responseType,'arraybuffer')
    late=opts.success
    return {abort(){aborts++;opts.fail({})}}
  }}
  const controller=new AbortController()
  const part={sha256:await sha256(bytes(1)),bytes:1,encoding:'identity',signal:controller.signal}
  const read=inkReader('local',wx,{timeout:20})
  await assert.rejects(read(part),/timed out/)
  const request=read(part)
  controller.abort()
  await assert.rejects(request,/aborted/)
  late({statusCode:200,data:bytes(1).buffer})
  assert.equal(aborts,2)
  const wait=(_,opts)=>new Promise((_,reject)=>opts.signal.addEventListener('abort',()=>reject(Error('timeout'))))
  await assert.rejects(webReader('local',{fetch:wait,timeout:10})({...part,signal:new AbortController().signal}),/timeout/)
})
