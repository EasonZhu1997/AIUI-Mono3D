// Offline only. Use an independent, trusted export of the baseline.
// Keep bench.mjs' views, clocks, original poses, warm-up and nearest ranks.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {loadavg} from 'node:os'
import {createHash} from 'node:crypto'
import {report,median} from '../bench-report.mjs'
import {RasterCache} from '../../lib/raster-cache.js'
import {preparePasture} from '../../examples/horse.js'
import {createDepthStudy,depthEffects} from '../../examples/shading-lab/depth-scene.js'
import {effects,views} from '../../examples/shading-lab/scene.js'
import {camera,horse} from './horse.mjs'
import {kernel,samples} from './fixture.mjs'
import {reference} from './reference.mjs'

const [baseDir,mode]=process.argv.slice(2)
const paths={
  defaults:['oldDefault','newDefault'],
  motion:['oldEffects','newEffects','withTube'],
  features:['lights','outline','line','tube'],
  cache:['oldHit','newHit'],
  reuse:['live','cold','hit'],
  oracle:['full']
}[mode]
if(!baseDir||!paths)throw Error('depth-bench.mjs <baseline-directory> defaults|motion|features|cache|reuse|oracle')
const base=pathToFileURL(resolve(baseDir)+'/')
const previous=await import(new URL('examples/horse.js',base))
const {createStudy}=await import(new URL('examples/shading-lab/scene.js',base))
const {renderSamplePose2x}=await import(new URL('lib/lighting-cache.js',base))
const {RasterCache:OldCache}=await import(new URL('lib/raster-cache.js',base))
const oldKernel=readFileSync(new URL('assets/mono3d.wasm',base))
assert.equal(Buffer.compare(kernel,oldKernel),0)
assert.deepEqual(previous.stations,views.slice(0,3))
const oldHorse=readFileSync(new URL('demo.html',base),'utf8').match(/const scene=.*?bytes\('([A-Za-z0-9+/=]+)'\)/)
assert.equal(Buffer.compare(Buffer.from(oldHorse[1],'base64'),horse),0)
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const labels=['body','shoulder','head','hoof'],warm=12,frames=72
const options={newEffects:effects,newHit:effects,lights:{key:true,fill:true},line:{line:true},tube:{tube:true},outline:{outline:true}}
const usesCache=mode==='reuse'||mode==='cache'
const hot=name=>name==='hit'||name.endsWith('Hit')
const memory=()=>{
  global.gc?.()
  const {rss,arrayBuffers,heapUsed,external}=process.memoryUsage()
  return {rss,arrayBuffers,heapUsed,external}
}
const before=memory()
async function actor(name){
  const scene=(await WebAssembly.instantiate(horse,{})).instance.exports
  const old=name.startsWith('old')
  const room=await (old?previous.preparePasture:preparePasture)(scene,old?oldKernel:kernel)
  const study=old?createStudy(scene,room):createDepthStudy(scene,room)
  const {renderer:r}=room
  const Owner=old?OldCache:RasterCache
  const cache=hot(name)||name==='cold'?new Owner({limit:4*1024*1024}):null
  const still={serial:0,poseKey:new Float64Array(4)}
  const state={camera:null,geometry:1,material:1,lighting:1,depthState:1,generation:1}
  function draw(c,v,t,s){
    if(name.endsWith('Default'))return room.frame(c,views[v],t,s)
    if(name==='oldHit'){
      state.camera=previous.horseView(c,views[v])
      still.poseKey.set([t,v,0,1])
      const paint=()=>study.draw(c,v,t,effects,true)
      return s===2?renderSamplePose2x(r,cache,still,state,paint):r.renderPose(cache,still,state,paint)
    }
    if(old)return study.frame(c,v,t,s,effects)
    return study.frame(c,v,t,s,options[name]??depthEffects,cache)
  }
  return {scene,room,r,cache,draw,study}
}
const actors=Object.fromEntries(await Promise.all(paths.map(async name=>[name,await actor(name)])))
const oracle=mode==='oracle'?await actor('oldReference'):null
const current=actors[paths.at(-1)],{count:vertices,length}=current.room.mesh
const after=memory()
function depth(r,scale){return new Uint8Array(r.memory.buffer,r.scratch,480*352*scale*scale*4)}
function countLit(pixels){
  let n=0
  for(let i=3;i<pixels.length;i+=4)if(pixels[i])n++
  return n
}
let checked=0
function compare(r,a,b,c,s){
  assert.equal(Buffer.compare(r.pixels,a),0,'RGBA')
  assert.equal(Buffer.compare(depth(r,s),b),0,'inverse depth')
  if(c)assert.equal(Buffer.compare(samples(r,s).green,c),0,'intensity')
  checked++
}
function pair(first,second,s){
  const a=actors[first].r,b=actors[second].r
  compare(a,b.pixels,depth(b,s),s===2?samples(b,s).green:null,s)
}
const timing=[],checks=[],coldBytes=[],orders=[[0,1,2],[1,2,0],[2,0,1],[2,1,0],[1,0,2],[0,2,1]]
function order(i){
  if(paths.length===3)return orders[i%6].map(n=>paths[n])
  return paths.map((_,j)=>paths[(i+j)%paths.length])
}
function cycle(round,v){
  const view=labels[v],delta={abs:0,both:0,either:0},seen=[0,0]
  let prior
  const load=loadavg()
  const scales=usesCache?[[1],[2]]:[[1,2]]
  for(const group of scales)for(let i=-warm;i<frames;i++){
    const t=usesCache ? .8 : (i+warm)/15,c=camera(v,t)
    for(const s of (i%2===0?group:group.slice().reverse())){
      const data={round,view,scale:s,i,t}
      const runs=order(i+warm+round)
      const result={}
      if(usesCache){
        actors.cold?.cache.clear()
        if(i===-warm)for(const name of paths.filter(hot)){
          const hit=actors[name]
          hit.cache.clear()
          assert.equal(hit.draw(c,v,t,s).hit,false)
          coldBytes.push({round,view,scale:s,name,bytes:hit.cache.bytes})
        }
      }
      for(const name of runs){
        const actor=actors[name]
        const cpu=process.threadCpuUsage?.(),start=performance.now()
        const ret=actor.draw(c,v,t,s)
        const wall=performance.now()-start,used=cpu&&process.threadCpuUsage(cpu)
        if(typeof ret==='number')assert(ret>2500)
        else assert.equal(ret.hit,hot(name))
        result[name]={wall,cpu:used?(used.system+used.user)/1000:null}
      }
      if(i>=0)timing.push({...data,result})
      // All comparisons and counts are outside the timed interval.
      if(mode==='defaults'||mode==='motion'||mode==='cache')pair(paths[0],paths[1],s)
      if(mode==='reuse'){pair('live','hit',s);pair('live','cold',s)}
      const {r}=current
      assert(countLit(r.pixels)>2500)
      if(mode==='oracle'){
        const expected=reference(oracle,c,v,t,s,0,depthEffects)
        const z=expected.depth
        compare(r,expected.pixels,new Uint8Array(z.buffer,z.byteOffset,z.byteLength),expected.intensity,s)
        assert.equal(countLit(r.pixels),expected.lit)
        seen[s-1]++
        if(s===group[i%2===0?0:1])prior=r.pixels.slice()
        else for(let k=1;k<r.pixels.length;k+=4){
          delta.abs+=Math.abs(prior[k]-r.pixels[k])
          if(prior[k+2]||r.pixels[k+2])delta.either++
          if(prior[k+2]&&r.pixels[k+2])delta.both++
        }
      }
    }
  }
  checks.push({round,view,load,...(mode==='oracle'?{seen,greenMAE:delta.abs/(seen[0]*480*352),
    alphaIoU:delta.both/delta.either}:{})})
}

const rounds=mode==='oracle'?1:3
for(let round=0;round<rounds;round++)for(let v=0;v<4;v++)cycle(round,v)
function stats(seq){
  const values=seq.slice().sort((a,b)=>a-b)
  const q=p=>+values[Math.ceil(values.length*p)-1].toFixed(4)
  return {p50:q(.5),p95:q(.95),max:q(1)}
}
const rows=[]
for(const view of labels)for(const scale of [1,2])for(const name of paths){
  const seq=timing.filter(d=>d.view===view&&d.scale===scale)
  const byRound=Array.from({length:rounds},(_,j)=>{
    const framesAt=seq.filter(d=>d.round===j)
    assert.equal(framesAt.length,frames)
    const durations=framesAt.map(d=>d.result[name].wall)
    return {...stats(durations),cpu95:framesAt[0].result[name].cpu==null?null:
      stats(framesAt.map(d=>d.result[name].cpu)).p95,
      overSix:durations.filter(x=>x>=6).length}
  })
  const total=stats(seq.map(d=>d.result[name].wall))
  const paired=stats(seq.map(d=>d.result[name].wall-d.result[paths[0]].wall))
  rows.push({view,scale,name,p50:median(byRound.map(x=>x.p50)),p95:median(byRound.map(x=>x.p95)),
    paired,total,byRound})
}
const caches=paths.filter(k=>actors[k].cache).map(name=>{
  const {cache}=actors[name],stats=cache.stats()
  cache.dispose()
  assert.equal(cache.bytes,0)
  return {name,stats,afterDispose:cache.bytes}
})
const normalBytes=current.study.stats().normalBytes
const elapsed=memory()
for(const {study} of Object.values(actors))study.dispose?.()
console.log(JSON.stringify(report('depth-'+mode,{baseline:process.env.BASELINE_SHA??null,
  kernel:digest(kernel),horse:digest(horse),vertices,triangles:length/3,width:480,height:352,
  warm,frames,rounds,units:'ms',checked,checks,normalBytes,wasmPerActor:current.scene.memory.buffer.byteLength,
  gc:!!global.gc,memory:{before,after,elapsed,end:memory()},caches,coldBytes,rows,timing})))
