import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createQualityEye,qualityKernels} from '../lib/quality-eye.js'
import {qualityProfile} from '../lib/quality.js'
import {releaseQuality} from './quality-profiles.mjs'
import {Clock,plane,eyeKernel} from './playback-fixtures.mjs'
import {Misa360} from '../examples/characters/misa-360/misa.js'

const read=p=>readFileSync(new URL('../examples/characters/'+p,import.meta.url))
const profile={character:'eye-v3',kernel:'r2',cacheBytes:2*1024*1024,warm:true,hz:40}
function make(opts={}){
  const ctx=plane(),host=new Clock()
  const player=createQualityEye(ctx,{host,profile,ownsSurface:true,now:()=>0,...opts,
    read:opts.kernels?undefined:opts.read??read})
  return {ctx,player,host}
}

test('all eight existing names resolve without pretending to support buffered or Tai Chi',()=>{
  const profiles=JSON.parse(readFileSync(new URL('profiles.json',import.meta.url)))
  assert.equal(Object.keys(profiles).length,8)
  for(const [name,[id,path]] of Object.entries(profiles)){
    if(id==='buffered'||id==='taichi'){
      assert.throws(()=>releaseQuality(name),/dedicated/)
      continue
    }
    const {profile,asset}=releaseQuality(name)
    assert.equal(asset,path)
    if(id==='gym')assert.equal(profile.character,'gym')
    else{
      const store=qualityKernels(p=>{assert.equal(p,path);return read(p)})
      const w=store.open(profile)
      assert.equal(!!w.present,['b','r2'].includes(profile.kernel))
      store.dispose()
    }
  }
  assert.throws(()=>releaseQuality('Misa-eye-v3-B',{kernel:'r2'}),/identity/)
  assert.equal(releaseQuality('Misa-Gym',{scale:2}).asset,'misa-gym/gym-hd.wasm')
  assert.throws(()=>make({ownsSurface:false}),/exclusive/)
  assert.throws(()=>make({profile:qualityProfile()}),/eye profile/)
})

test('the R2 release pins the full-row turn kernel independently of zoom, timed and manual R2',()=>{
  const fast=releaseQuality('Misa-eye-v3-R2').profile
  const zoom=releaseQuality('Misa-eye-v3-R2-zoom').profile
  const timed=releaseQuality('Misa-eye-v3-timed').profile
  const paths=[]
  const cache=qualityKernels(path=>{paths.push(path);return read(path)})
  const {player,ctx}=make({kernels:cache,profile:fast})
  player.play(6)
  assert(ctx.flushes>0)
  for(const p of [zoom,timed,profile,fast])cache.open(p)
  assert.deepEqual(paths,['misa-eye-v3/r2-turn.wasm','misa-eye-v3/r2.wasm'])
  assert.equal(cache.stats().hits,3)
  for(const [config,wrong] of [[fast,paths[1]],[zoom,paths[0]]])
    assert.throws(()=>qualityKernels(()=>read(wrong)).open(config),/mismatch/)
  const corrupt=read(paths[0])
  corrupt[corrupt.length-1]^=1
  assert.throws(()=>qualityKernels(()=>corrupt).open(fast),/mismatch/)
  assert.throws(()=>releaseQuality('Misa-eye-v3-R2',{fastR2:false}),/identity/)
  assert.throws(()=>qualityProfile({...profile,fastR2:1}),RangeError)
  assert.throws(()=>qualityProfile({...profile,kernel:'b',fastR2:true}),RangeError)
  player.dispose();cache.dispose()
})

test('immutable code is bounded and reused, all memory is fresh even for the exact same kernel',()=>{
  const cache=qualityKernels(read,{capacity:2})
  const a=cache.open(profile)
  new Uint8Array(a.memory.buffer).fill(63,960000,960040)
  const b=cache.open({...profile,hz:30})
  assert.notEqual(a.memory,b.memory)
  assert(new Uint8Array(b.memory.buffer,960000,40).every(v=>!v))
  cache.open({...profile,kernel:'b'})
  cache.open(profile)
  cache.open({...profile,kernel:'stock'})
  assert.deepEqual(cache.stats(),{capacity:2,entries:2,hits:2,misses:3,evictions:1})
  cache.open({...profile,kernel:'b'})
  assert.equal(cache.stats().evictions,2)
  cache.pressure()
  assert.equal(cache.stats().entries,0)
  cache.dispose()
  assert.throws(()=>cache.open(profile),/Disposed/)
})

test('two owners and camera changes cannot see stale pixels, including after a lost surface or pressure',()=>{
  const kernels=qualityKernels(read),ref=new Misa360(eyeKernel('misa-eye-v3'))
  const a=make({kernels}),b=make({kernels,view:{yaw:1.2,zoom:1.025}})
  assert(a.player.prepare(0))
  assert(b.player.prepare(6))
  assert.equal(kernels.stats().hits,1)
  assert.equal(a.ctx.flushes+b.ctx.flushes,0)
  a.player.play(0)
  b.player.play(6)
  function compare({ctx},id,t,yaw,zoom){
    const expected=ref.frame(id,t,yaw,0,zoom)
    assert(Buffer.from(ctx.bytes.buffer).equals(Buffer.from(expected)),'different pixels at '+t)
  }
  compare(a,0,0,0,.95)
  compare(b,6,0,1.2,1.025)
  for(let i=1;i<=12;i++){
    b.host.wake(i*25)
    a.host.wake(i*25)
    compare(b,6,i/40,1.2,1.025)
    compare(a,0,i/40,0,.95)
  }
  assert(a.player.stats().quality.memory.cacheBytes>0)
  a.player.setView({yaw:-.7})
  compare(a,0,.3,-.7,.95)
  a.player.pressure()
  assert.equal(a.player.stats().quality.memory.cacheBytes,0)
  assert(a.player.resume())
  b.player.hide()
  assert.equal(kernels.stats().entries,0)
  assert.equal(b.player.stats().quality.memory.cacheBytes,0)
  b.ctx.bytes.fill(117)
  b.host.advance(7000)
  b.player.show()
  compare(b,6,.3,1.2,1.025)
  b.player.dispose()
  assert.equal(b.player.stats().quality.memory.wasmBytes,0)
  a.host.wake(325)
  compare(a,0,.325,-.7,.95)
  a.player.dispose()
  kernels.dispose()
})

for(const kernel of ['r2','b'])test(kernel+' keeps the configured byte limit across cuts, warm, power and pressure',()=>{
  const source=[0,1,0,2].map((id,i)=>({id,offsetMs:[110,0,45,0][i]*1000/60,durationMs:400}))
  for(const [warm,cacheBytes] of [[false,0],[false,4096],[false,16*1024*1024],[true,16*1024*1024]]){
    const {player,ctx,host}=make({profile:{...profile,kernel,warm,cacheBytes},view:{zoom:1.025}})
    assert.equal(player.prepare(0),warm)
    assert.equal(ctx.flushes,0)
    player.play(source)
    host.advance(4800)
    const s=player.stats(),q=s.quality
    assert.equal(s.errors,0,s.lastError?.message)
    assert.equal(q.targetHz,40)
    assert.equal(q.reuses,+warm)
    assert.equal(q.primed,warm?0:null)
    assert.equal(s.submissions,ctx.flushes)
    assert(q.memory.cacheBytes<=cacheBytes)
    assert((s.cache?.peak??0)<=cacheBytes)
    if(cacheBytes>4096)assert(q.hitRate>0)
    if(warm)assert(q.warmAttempts>0&&q.warmed>0)
    else assert.equal(q.warmAttempts,0)
    player.setLowPower(true)
    host.advance(5200)
    assert.equal(player.stats().quality.powerDowns,1)
    assert.equal(player.stats().quality.currentHz,15)
    player.pressure()
    host.advance(5300)
    assert.equal(player.stats().quality.memory.cacheBytes,0)
    player.dispose()
    assert(!host.timer&&!host.raf)
  }
})

test('wrong kernel, preparation failure and budget exhaustion cannot leak a speculative submit',()=>{
  let bad=true,time=0
  const errors=[]
  const {player,ctx}=make({now:()=>time+=50,read:p=>read(bad?'misa-eye-v3/b.wasm':p),
    onError:(e,d)=>errors.push([e.message,d.phase])})
  assert(!player.prepare())
  assert.deepEqual(errors,[['Quality kernel mismatch','prepare']])
  assert.equal(ctx.flushes,0)
  bad=false
  assert(player.prepare())
  assert.equal(player.stats().quality.primed,null)
  player.pressure()
  assert.equal(player.stats().quality.memory.wasmBytes,0)
  assert(!player.prepare())
  player.resume()
  player.play(0)
  assert.equal(ctx.flushes,1)
  assert.equal(player.stats().quality.budgetMisses,1)
  player.dispose()
})

test('preselect a paused source row before opening the first frame',()=>{
  const {player,host,ctx}=make()
  player.setPaused(true)
  assert.throws(()=>player.prepare(0,150),/Initial motion/)
  assert(player.prepare(0,110))
  player.play(0,{offsetMs:110*1000/60})
  assert.equal(ctx.flushes,1)
  assert.equal(player.stats().state,'paused')
  assert(!host.raf&&!host.timer)
  player.dispose()
})
