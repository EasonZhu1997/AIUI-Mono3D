import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {AssetLoader,AssetSlot} from '../../lib/assets.js'
import {memoryStore} from '../../lib/asset-io.js'
import {createPlayback} from '../../lib/playback.js'
import {PlaybackMetrics} from '../../lib/playback-metrics.js'
import {Clock} from '../playback-fixtures.mjs'
import {buildAssets} from '../assets.mjs'

test('verified chunks survive a process exit, offline damage blocks publication, repair is selective',t=>{
  const dir=mkdtempSync(join(tmpdir(),'mono-cache-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const child=fileURLToPath(new URL('cache-process.mjs',import.meta.url))
  const run=mode=>JSON.parse(execFileSync(process.execPath,[child,dir,mode]))
  const bytes=Array.from({length:84},(_,i)=>i)
  assert.deepEqual(run('cold'),{rejected:false,requests:84,hits:0,invalid:0,bytes})
  const cached={rejected:false,requests:0,hits:84,invalid:0,bytes}
  assert.deepEqual(run('offline'),cached)
  const [one,two]=readdirSync(dir).map(name=>join(dir,name))
  rmSync(one)
  assert.deepEqual(run('offline'),{rejected:true,requests:0,hits:83,invalid:0,bytes:null})
  writeFileSync(two,Uint8Array.of(readFileSync(two)[0]^1))
  assert.deepEqual(run('offline'),{rejected:true,requests:0,hits:82,invalid:1,bytes:null})
  assert.deepEqual(run('repair'),{rejected:false,requests:2,hits:82,invalid:1,bytes})
  assert.deepEqual(run('offline'),cached)
})

const version='demo',demo=Uint8Array.of(8,5,3,6)
const {manifest,chunks}=buildAssets({version,assets:{demo},chunkBytes:1})

test('cancel after a verified chunk, fail both retry attempts, resume only the unresolved chunk',async()=>{
  const store=memoryStore(),slot=new AssetSlot('fallback')
  const failure=manifest.assets[0].chunks[2].sha256
  const calls=[]
  let failing=true
  const loader=new AssetLoader(manifest,{version,store,concurrency:1,retries:1,read:({sha256})=>{
    calls.push(sha256)
    if(failing&&sha256===failure)throw Error('interrupted')
    return chunks.get(sha256)
  }})
  await assert.rejects(slot.select(loader,'demo',{onProgress:()=>slot.cancel()}),{name:'AbortError'})
  assert.equal(slot.current,'fallback')
  assert.equal(calls.length,1)
  await assert.rejects(slot.select(loader,'demo'),/interrupted/)
  assert.equal(slot.current,'fallback')
  assert.equal(loader.reserved,0)
  assert.equal(calls.filter(x=>x===failure).length,2)
  assert.equal(await store.usage(),3)
  failing=false
  calls.length=0
  assert.deepEqual(await slot.select(loader,'demo'),demo)
  assert.deepEqual(calls,[failure])
  assert.deepEqual(await slot.select(loader,'demo',{offline:true}),demo)
  assert.deepEqual(calls,[failure])
})

function guard(host,expiry){
  let permitted=false
  host.setTimeout(()=>{permitted=true},350)
  host.advance(host.now()+349)
  assert.equal(permitted,false)
  assert(expiry>=host.timer.at)
  host.wake(expiry)
  assert(permitted)
}

test('two earlier cold page trials stop at the gate without issuing a confirmation',()=>{
  const trials=[
    [[7489,7839],[7489,7839],[7482,7833]],
    [[6261,6611],[6293,6643],[6268,6619]]
  ]
  const medians=trials.map(trial=>{
    const observed=trial.map(([verified,expiry])=>{
      const host=new Clock()
      host.advance(verified)
      guard(host,expiry)
      assert(!host.timer&&!host.raf)
      return host.now()
    })
    return observed.sort((a,b)=>a-b)[1]
  })
  assert.deepEqual(medians,[7839,6619])
  assert.throws(()=>guard(new Clock(),349))
})

test('cold verification, guard expiry and confirm-to-first-submit use separate clock origins',async()=>{
  // Measured relative event times in ms, all measured from selection.
  // Delivery below simulates the timing envelope with four synthetic bytes.
  const trials=[[6203,6553,8081,8116],[6213,6564,8087,8117],[6213,6564,8175,8208]]
  const results=[]
  for(const [verified,gate,confirm,first] of trials){
    const host=new Clock(),metrics=new PlaybackMetrics()
    const slot=new AssetSlot(null)
    const loader=new AssetLoader(manifest,{version,concurrency:1,read:({sha256})=>{
      host.nowMs+=verified/chunks.size
      return chunks.get(sha256)
    }})
    await slot.select(loader,'demo',{prepare:async bytes=>{
      assert.equal(host.now(),verified)
      assert.equal(slot.current,null)
      guard(host,gate)
      return bytes
    }})
    assert.equal(loader.stats.hits,0)
    assert.equal(metrics.report(host.now()).submit.count,0)
    host.advance(confirm)
    const p=createPlayback({host,metrics,draw:()=>{host.nowMs=first}})
    p.play({count:slot.current.length,fps:30,poseKey:i=>slot.current[i]})
    const report=metrics.report(host.now())
    results.push([gate-verified,report.inputToFirstMs])
    assert.equal(report.layer,null)
    p.dispose()
  }
  assert.deepEqual(results,[[350,35],[351,30],[351,33]])
})
