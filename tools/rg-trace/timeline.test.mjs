import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'
import {fileURLToPath} from 'node:url'
import {createContext,runInContext} from 'node:vm'
import {PlaybackMetrics} from '../../lib/playback-metrics.js'
import {Clock} from '../playback-fixtures.mjs'
import {gymOffline} from '../../examples/characters/misa-gym/generate.mjs'
import {gymAssets} from '../../examples/characters/misa-gym/source.mjs'
import {writeAssets} from '../assets.mjs'
import {inspectAssets} from '../inspect/assets.mjs'
import {instrumentGym} from './gym-capture.mjs'
import {gymProbe} from './gym-probe.mjs'
import {readTimeline,timeline} from './timeline.mjs'
import {decode} from './analyze.mjs'

const file=name=>new URL('data/'+name+'.json.gz',import.meta.url)
function temp(t){
  const dir=mkdtempSync(join(tmpdir(),'mono3d-trace-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return name=>join(dir,name)
}

test('RG .91 keeps 74 steps, two clocks, carried hits and the exact worst window',()=>{
  const r=readTimeline(file('continuous-91'))
  const {totals:a,segments,bins,worstWindow:w}=r
  assert.equal(segments.length,74)
  assert.deepEqual([a.requests,a.draws,a.writes,a.layer,a.missed],[null,null,null,null,null])
  assert.deepEqual([a.submitted,a.returns,r.archive.selectedChanges,a.changes,a.late,r.archive.lateUs],
    [42415,42414,42355,42354,1,4138])
  assert.deepEqual([a.hits,a.misses,a.carried,a.held,a.partial],[28194,11160,1266,39,3022])
  assert.equal(a.hitRate,28194/39354)
  assert.deepEqual(r.archive.below30,{total:157,longest:12,first:631})
  assert.deepEqual([a.p95GapUs,a.costs.work.p95Us,a.costs.lag.p95Us],[61381,31852,31510])
  assert.deepEqual([w.fromUs,w.toUs,w.changes],[453590253,454590253,13])
  assert.notEqual(bins[453].changes,w.changes)
  for(const key of ['submitted','returns','changes','workUs','lagUs','hits','late'])
    for(const rows of [bins,segments])assert.equal(rows.reduce((sum,b)=>sum+b[key],0),a[key])
  for(const b of [a,...segments,...bins,w])for(const key of ['load','schedule','draw','copy','write','hook','late'])
    assert.equal(b.costs[key],null,key)
})

test('carry-in return and tail escape do not create a submission or pose at a section boundary',()=>{
  const trace=decode({durationUs:2e6,targetHz:4,rows:8,blockSize:8,sources:[[2e6,4]],firstUs:100000,
    blocks:[[0,[0,0,1,2,2,3,4,5].map((key,i)=>{
      const lag=i===3?190000:i===7?155000:10000
      return [i===0?100000:250000,lag,lag+5000,1,key,4,i%2,i===0||i===4?1:0]
    })]]})
  const r=timeline(trace)
  // Changed returns at .11, .61, 1.04, 1.36, 1.61 and 2.005 s.
  assert.deepEqual(r.bins.map(b=>[b.submitted,b.returns,b.changes,b.late]),[[4,3,2,0],[4,4,3,1]])
  assert.deepEqual(r.segments.map(b=>[b.fromUs,b.changes,b.p95GapUs]),[[0,3,500000],[1100000,2,320000]])
  assert.equal(r.segments[1].worst1s,null)
  assert.equal(r.totals.changes,5)
  assert.equal(r.archive.selectedChanges,6)
  assert.equal(r.archive.lateUs,5000)
  assert.equal(r.totals.layer,null)
})

test('independent seek windows never acquire a synthetic cross-seek gap',()=>{
  const {windows}=readTimeline(file('seek30-92'))
  assert.deepEqual(windows.map(w=>w.submitted),[640,840,1200,1274])
  assert.deepEqual(windows.map(w=>w.changes),[637,838,1198,1273])
  assert.deepEqual(windows.map(w=>w.late),[0,0,0,1])
  assert.equal(windows.at(-1).archive.lateUs,4825)
})

// Synthetic clock with known nested durations, one failed write and one
// unchanged draw. The first pose seeds PlaybackMetrics, unlike historical RG.
function example({layer=false,unknown=false,borrowed=false,capacity}={}){
  const metrics=new PlaybackMetrics(3)
  let at=0,fail=false
  const probe=gymProbe(metrics,()=>at,capacity)
  const surface=probe.surface({
    createImageData:()=>({data:{set(){at+=2}}}),
    putImageData(){at+=3;if(fail)throw Error('write')},
    flush(){at++}
  })
  const image=surface.createImageData()
  probe.select(0)
  probe.time('read',()=>{at+=6})
  probe.character(false)
  probe.raster(()=>{at+=4})
  probe.loaded(0)
  metrics.input(0)
  function frame(t,pose,hit,mode,due=t){
    at=t
    probe.sample(at,due,30,()=>{at++})
    if(mode==='skip')return
    try{
      probe.draw(()=>{
        if(mode==='unchanged')return {unchanged:true}
        const pixels=probe.raster(()=>{at+=5})
        if(!borrowed)image.data.set(pixels)
        fail=mode==='fail'
        surface.putImageData(image,0,0)
        surface.flush()
      })
    }catch(e){
      assert.match(e.message,/write/)
      probe.error()
      return
    }
    if(mode==='unchanged')return
    metrics.submit(at,pose,{hit,costMs:at-t})
    probe.time('callback',()=>{at+=2})
    probe.time('schedule',()=>{at++})
  }
  frame(100,1,false,'ok',98)
  frame(200,1,true)
  frame(300,2,false,'skip')
  frame(400,2,false,'fail')
  frame(500,1,false,'unchanged')
  frame(990,unknown?null:2,true)
  if(layer){metrics.present(1100);metrics.present(1100)}
  frame(1500,3,false)
  at=2300
  return probe.stop({profile:{hz:30},draws:6,submissions:4,errors:1,skipped:1,unchanged:1})
}

test('known timings keep failed work, unknown evidence, actual zero and independent layer counts distinct',()=>{
  const r=timeline(example())
  const {totals:a,playback,bins}=r,c=a.costs
  assert.deepEqual([a.requests,a.draws,a.writes,a.submitted,a.changes,a.unchanged,a.errors,r.skipped,a.layer],
    [7,6,4,4,2,1,1,1,null])
  assert.deepEqual([a.missed,a.deadlines,c.late.totalUs],[1,7,2000])
  assert.deepEqual([a.hits,a.misses,a.hitRate,a.characterHits,a.characterLookups],[2,2,.5,0,1])
  assert.deepEqual([c.load.p95Us,c.read.p95Us,c.prepare.p95Us],[10000,6000,4000])
  assert.deepEqual([c.sample.totalUs,c.schedule.totalUs,c.raster.totalUs,c.copy.totalUs,c.write.totalUs,
    c.hook.totalUs,c.draw.totalUs,c.work.totalUs,c.callback.totalUs],[7000,4000,25000,10000,15000,4000,54000,48000,8000])
  assert.deepEqual([c.draw.failed,c.write.failed,c.write.n],[1,1,5])
  assert.equal(c.lag,null)
  assert.equal(bins[2].costs.draw,null)
  assert.equal(bins[2].worst1s,null)
  assert.equal(a.p95GapUs,510000)
  assert.deepEqual(bins.map(b=>[b.requests,b.writes,b.returns,b.changes]),[[6,3,2,0],[1,1,2,2],[0,0,0,0]])
  assert.equal(playback.overflow,true)
  assert.equal(playback.submit.worst1s,null)
  assert.equal(playback.pose.count,2)
  assert.equal(playback.layer,null)
  assert.equal(timeline(example({layer:true})).totals.layer,1)
  const shared=timeline(example({borrowed:true})).totals
  assert.equal(shared.writes,4)
  assert.equal(shared.costs.copy,null)
  const missing=timeline(example({unknown:true}))
  assert.deepEqual([missing.changes,missing.worst1s,missing.p95GapUs,missing.worstWindow],[null,null,null,null])
})

test('bad clocks, missing events, impossible counters and truncated recordings fail closed',()=>{
  for(const damage of [
    t=>t.events.find(e=>e.kind==='write').durationUs=-1,
    t=>t.events.find(e=>e.kind==='sample').lateUs=NaN,
    t=>t.events.find(e=>e.kind==='submit').changed=true,
    t=>t.events.splice(t.events.findIndex(e=>e.kind==='draw'),1),
    t=>t.counts.errors=0,
    t=>t.playback.layer={count:4},
    t=>t.events.push({kind:'callback',atUs:t.durationUs})
  ]){
    const data=example()
    damage(data)
    assert.throws(()=>timeline(data),/Invalid Gym trace/)
  }
  assert.throws(()=>timeline(example({capacity:3})),/overflow/)
})

test('shorter than one second and a silent full second have different outcomes',()=>{
  const e=example()
  const idle={schema:e.schema,targetHz:e.targetHz,durationUs:999999,events:[],overflow:false,
    counts:{submissions:0,errors:0,draws:0,skipped:0,unchanged:0}}
  const short=timeline(idle)
  assert.deepEqual([short.worst1s,short.totals.layer,short.p95GapUs],[null,null,null])
  assert.deepEqual(timeline({...idle,durationUs:1e6}).worst1s,{fromUs:0,count:0})
})

test('aggregate JSON and offline HTML have matching digests and cannot overwrite inputs or echo foreign fields',t=>{
  const path=temp(t),input=path('private-capture.json'),html=path('trace.html'),json=path('trace.json')
  const payload=example()
  payload.private='secret-path'
  payload.events[0].memo='secret-path'
  payload.playback.pose.private='secret-path'
  writeFileSync(input,JSON.stringify(payload))
  const run=(...args)=>execFileSync(process.execPath,[fileURLToPath(new URL('timeline.mjs',import.meta.url)),
    input,...args],{stdio:'pipe'})
  const summary=JSON.parse(run(html,json))
  const aggregate=JSON.parse(readFileSync(json))
  assert.equal(summary.sha256,createHash('sha256').update(readFileSync(input)).digest('hex'))
  assert.equal(summary.sha256,aggregate.sha256)
  assert.equal(summary.changes,aggregate.totals.changes)
  assert.equal(aggregate.schema,'mono3d-timeline/2')
  for(const name of [html,json])assert.doesNotMatch(readFileSync(name,'utf8'),/secret-path|private-capture|fetch\(|https?:\/\/(?!www.w3.org)/)
  assert.throws(()=>run(input,json))
  assert.throws(()=>run(html))
  assert.throws(()=>run(path('new.html'),json))
  assert.equal(readFileSync(input,'utf8'),JSON.stringify(payload))
})

test('diagnostic build preserves the public Gym, Wasm pixels, schedule and pose count',async()=>{
  const page=gymOffline(),measured=instrumentGym(page)
  assert.ok(!page.includes('stopGymCapture'))
  assert.throws(()=>instrumentGym(measured),/measurement boundary/)
  assert.throws(()=>instrumentGym(page.replace('result=draw(frame)','result=draw (frame)')),/measurement boundary/)
  assert.throws(()=>instrumentGym(page.replace('const inputAt=now()','const inputAt=now ()')),/measurement boundary/)
  assert.throws(()=>instrumentGym(page.replace('active=next','active = next')),/measurement boundary/)
  assert.equal(measured.split('recording.select(inputAt)').length,2)
  assert.equal(measured.split('recording.loaded(inputAt)').length,2)
  async function play(html,capture,hash=''){
    const held=!!hash
    const clock=new Clock(),nodes=new Map(),frames=[]
    const button=()=>({lastElementChild:{},setAttribute(){}})
    const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
    let screen,depth
    const layers=[]
    const ctx={createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
      putImageData(p){
        frames.push(digest(p.data))
        if(held){screen=Buffer.from(p.data);layers.push(depth)}
      }}
    function element(id){
      if(!nodes.has(id))nodes.set(id,{...button(),value:'',options:Array.from({length:6},button),
        children:Array.from({length:id==='sports'?4:id==='models'?3:0},button),getContext:()=>ctx})
      return nodes.get(id)
    }
    const env=createContext({performance:{now:()=>clock.now()},window:{},navigator:{language:'en'},
      location:{hash},atob,AbortController,TextEncoder,TextDecoder,crypto:globalThis.crypto,
      document:{documentElement:{},hidden:false,getElementById:element,querySelector:element},
      ...Object.fromEntries(['setTimeout','clearTimeout','requestAnimationFrame','cancelAnimationFrame']
        .map(k=>[k,clock[k].bind(clock)]))})
    if(held){
      env.ImageData=class {constructor(data,width,height){Object.assign(this,{data,width,height})}}
      // Read the independent Gym HD depth plane only in this VM. The
      // recorder never hashes pixels or interprets a camera turn as a pose.
      env.WebAssembly={async instantiate(bytes,imports){
        const result=await WebAssembly.instantiate(bytes,imports)
        const w=result.instance.exports
        if(!w.render)return result
        return {instance:{exports:{...w,render(...args){
          const offset=w.render(...args)
          depth=digest(Buffer.from(w.memory.buffer,280000,960*704*4))
          return offset
        }}}}
      }}
    }
    await runInContext(html.match(/<script>([\s\S]+)<\/script>/)[1],env)
    const gym=runInContext('gym',env)
    if(held){
      const retained=hash==='#mono3d-performance'
      const panel=()=>assert.ok(element('stats').textContent.includes(' '+frames.length+' submits '))
      gym.pause(true)
      gym.rotate(0)
      gym.pulse()
      panel()
      assert.equal(frames.length,retained?1:3)
      const before=frames.length
      screen.fill(0)
      if(retained)gym.invalidate()
      else gym.rotate(0)
      panel()
      assert.equal(frames.length,before+1)
      assert.equal(digest(screen),frames[0])
      gym.view('simulate')
      const previous=frames.length
      for(const a of [1.0001e-6,1.0002e-6]){
        gym.simulate([a/2,-a,a/3,1])
        panel()
      }
      assert.equal(frames.length,previous+2)
      assert.equal(frames.at(-1),frames.at(-2))
      assert.notEqual(layers.at(-1),layers.at(-2))
      const {totals:b}=timeline(env.window.stopGymCapture())
      assert.equal(b.unchanged,retained?3:0)
      assert.equal(b.reused,retained?4:null)
      assert.equal(b.requests,frames.length+b.unchanged)
      assert.equal(b.submitted,frames.length)
      assert.equal(b.writes,frames.length)
      assert.equal(b.changes,0)
      assert.equal(b.layer,null)
      if(retained)assert.equal(b.costs.copy,null)
      else assert.equal(b.costs.copy.n,frames.length)
      gym.dispose()
      return
    }
    clock.advance(110)
    assert.equal(await element('sports').children[1].onclick(),true)
    clock.advance(310)
    const result={frames,row:gym.status().frame,due:clock.timer.at,changes:gym.report().playback.pose.count}
    if(capture){
      const data=timeline(env.window.stopGymCapture())
      assert.equal(data.changes,result.changes)
      assert.equal(data.segments.length,2)
      assert.equal(data.totals.costs.load.n,2)
      assert.equal(data.totals.writes,frames.length)
      assert.equal(data.totals.costs.write.p95Us,0)
      assert.equal(data.totals.layer,null)
      assert.equal(data.totals.hits,null)
      assert.equal(data.totals.errors,0)
    }
    gym.dispose()
    assert.equal(clock.timer,null)
    return result
  }
  const normal=await play(page,false)
  assert.ok(normal.frames.length>5&&normal.changes>0)
  assert.deepEqual(await play(measured,true),normal)
  await play(measured,true,'#mono3d-stats')
  await play(measured,true,'#mono3d-performance')
})

test('inspect verifies the public Gym motion manifest, chunks and compressed sidecars',t=>{
  const output=temp(t)('pack')
  const {meta,pack}=gymAssets()
  writeAssets(output,pack,{http:true})
  const result=inspectAssets(output,meta.version,{http:true})
  assert.equal(result.assets,3)
  assert.equal(result.rawBytes,1344*(72+150+30))
  assert.ok(result.gzipBytes>0&&result.brBytes>0)
  assert.throws(()=>inspectAssets(output,meta.version+'-wrong'),/version/)
  writeFileSync(join(output,pack.manifest.assets[0].chunks[0].sha256+'.bin'),Buffer.of(0))
  assert.throws(()=>inspectAssets(output,meta.version),/length/)
})
