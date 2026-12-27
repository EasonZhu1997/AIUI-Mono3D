import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {get} from 'node:http'
import {once} from 'node:events'
import {gzipSync} from 'node:zlib'
import {buildAssets,writeAssets} from '../assets.mjs'
import {sha} from './catalog.mjs'
import {motionReader} from './source.js'
import {actionServer,coding} from './server.mjs'

const raw=Buffer.from('mono3d'.repeat(3000))
const part={sha256:sha(raw),bytes:raw.length,encoding:'identity'}
const file=part.sha256+'.bin'
const asBuffer=data=>Uint8Array.from(data).buffer

test('local HTTP sidecars respect actual encoding, client weights and opt-out',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'mono3d-http-')),path=join(dir,'actions')
  const pack=buildAssets({version:'v',assets:{one:raw}})
  writeAssets(path,pack,{http:true})
  const records=[],server=actionServer(path,e=>records.push(e))
  t.after(()=>{server.close();rmSync(dir,{recursive:true,force:true})})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const base='http://127.0.0.1:'+server.address().port+'/actions'
  assert.deepEqual(Buffer.from(await motionReader(base)(part)),raw)
  assert.deepEqual(Buffer.from(await motionReader(base,{identity:true})(part)),raw)
  assert.equal(records[0].encoding,coding(records[0].accept))
  assert.equal(records[1].encoding,'identity')
  // Direct HTTP client for protocol tests only. Neither runtime reader
  // manufactures an Accept-Encoding header.
  async function inspect(path,accept){
    return new Promise((resolve,reject)=>get(base+'/'+path,{headers:{'Accept-Encoding':accept}},res=>{
      const buffers=[]
      res.on('data',b=>buffers.push(b)).on('error',reject)
        .on('end',()=>resolve({code:res.statusCode,headers:res.headers,data:Buffer.concat(buffers)}))
    }).on('error',reject))
  }
  for(const [accept,encoding,suffix] of [
    ['gzip, deflate, br','br','.br'],['br;q=0,gzip','gzip','.gz'],
    ['GZIP;q=0.9, br;q=0.3, identity;q=0.2','gzip','.gz'],['*;q=0, identity','identity','']
  ]){
    const {code,headers,data}=await inspect(file,accept)
    assert.equal(code,200)
    assert.match(headers.vary,/Accept-Encoding/)
    assert.equal(headers['content-encoding']??'identity',encoding)
    assert.deepEqual(data,readFileSync(join(path,file+suffix)))
  }
  assert.equal((await inspect(file,'*;q=0')).code,406)
  assert.equal((await inspect('identity/'+file,'gzip, identity;q=0')).code,406)
  assert.equal((await inspect('unknown.bin','gzip')).code,404)
})

for(const transport of ['Ink','buffered','stream']){
  test(transport+' verifies decoded length and digest, with one bounded identity fallback',async()=>{
    for(const bad of [gzipSync(raw),raw.subarray(1),Buffer.alloc(raw.length),Buffer.concat([raw,Buffer.of(1)])]){
      const calls=[]
      let validFallback=true
      function bytes(url){
        calls.push(url)
        return validFallback&&url.includes('/identity/')?raw:bad
      }
      const options=transport==='Ink'?{wx:{
        request({url,success}){success({statusCode:200,data:asBuffer(bytes(url))})}
      }}:{fetch:async url=>{
        const data=bytes(url)
        return transport==='stream'?new Response(data):{status:200,arrayBuffer:()=>asBuffer(data)}
      }}
      const read=motionReader('local',options)
      assert.deepEqual(Buffer.from(await read(part)),raw)
      assert.deepEqual(calls,['local/'+file,'local/identity/'+file])
      validFallback=false
      await assert.rejects(read(part),/short|oversized|SHA-256/)
      assert.equal(calls.length,4)
    }
  })
}

test('HTTP refusal, abort and deadline never start an identity retry',async()=>{
  let requests=0,aborted=0
  const wx={request(){requests++;return {abort(){aborted++}}}}
  const signal=new AbortController()
  const cancelled=motionReader('local',{wx})({...part,signal:signal.signal})
  signal.abort()
  await assert.rejects(cancelled,{name:'AbortError'})
  await assert.rejects(motionReader('local',{wx,timeout:10})(part),{name:'TimeoutError'})
  assert.equal(requests,2)
  assert.equal(aborted,2)
  const refused=motionReader('local',{fetch:async()=>{requests++;return {status:404}}})
  await assert.rejects(refused(part),/HTTP 404/)
  assert.equal(requests,3)
})
