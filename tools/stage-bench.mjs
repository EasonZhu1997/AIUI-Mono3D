// Offline, single-process paired playback. Virtual time fixes pose identity.
// performance.now covers actual JS, Wasm, assembly and a copying upload sink.
import assert from 'node:assert/strict'
import {availableParallelism,loadavg} from 'node:os'
import {createStage} from '../lib/stage.js'
import {createGym} from '../examples/characters/misa-gym/gym.js'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'
import {Clock} from './playback-fixtures.mjs'
import {report,median} from './bench-report.mjs'

if(!global.gc)throw Error('Use node --expose-gc tools/stage-bench.mjs')
const {files,meta}=gymAssets(),width=480,height=352,bytes=width*height*4
const rounds=6,warm=20,frames=120,hz=40
const {cast}=meta
// An alias deliberately forces a second instance of the exact same kernel,
// palette and mesh without copying or rebuilding the original Wasm file.
const alias='original-copy',catalog={...meta,cast:[...cast,{...cast[0],id:alias}]}
const read=id=>files[id===alias?'original':id]
const center={asset:'original',clip:'jog'}
const half=(x,asset,clip)=>({asset,clip,transform:{x:x+120,y:176},crop:{x,y:0,width:240,height}})
const left=half(0,'original','jog'),right=half(240,'original','boxing')
const cases={
  gym:[center],center:[center],left:[left],
  separate:[left,{...right,asset:alias}],shared:[left,right],
  distinct:[left,{...right,asset:'boxing'}],
  twinsSeparate:[left,half(240,alias,'jog')],twinsShared:[left,half(240,'original','jog')]
}
const names=Object.keys(cases),load=[loadavg()]
const data=Object.fromEntries(names.map(n=>[n,{layers:cases[n],rounds:[],times:[]}]))
function summary(times){
  const a=[...times].sort((a,b)=>a-b)
  const q=p=>+a[Math.ceil(p*a.length)-1].toFixed(5)
  return {p50_ms:q(.5),p95_ms:q(.95),max_ms:q(1)}
}
async function open(name){
  const screen=Buffer.alloc(bytes),host=new Clock()
  let puts=0,flushes=0
  const ctx={
    createImageData:(w,h)=>({width:w,height:h,data:new Uint8ClampedArray(w*h*4)}),
    putImageData(image,x,y){
      if(x||y||image.data.length!==bytes)throw Error('Inconsistent canvas')
      screen.set(image.data)
      puts++
    },
    flush(){flushes++}
  }
  const player=name==='gym'?createGym(ctx,{host,meta,read,hz,layer:center,scene:null,metrics:null}):
    createStage(ctx,{host,meta:catalog,read,scene:{layers:cases[name]},playback:{hz}})
  assert(await player.show())
  assert.equal(puts,1)
  const stats=()=>({...player.stats(),puts,flushes})
  return {screen,stats,tick:i=>host.wake(i*1000/hz),async dispose(){
    await player.dispose()
    assert(!host.timer&&!host.raf)
  }}
}
function memory(){
  global.gc()
  global.gc()
  const {rss,heapUsed,external,arrayBuffers}=process.memoryUsage()
  return {rss,heapUsed,external,arrayBuffers}
}
// These deltas include the copying sink. external includes arrayBuffers.
// Observe one case at a time separately from the interleaved timings.
async function measureMemory(name){
  const before=memory(),one=await open(name)
  for(let i=1;i<=warm;i++)one.tick(i)
  const after=memory(),actors=one.stats().actors??1
  data[name].memory={before,after,delta:Object.fromEntries(
    Object.keys(before).map(k=>[k,after[k]-before[k]])),actors,
    characterWasmBytes:actors*25*65536,stageImageBytes:bytes,sinkBytes:bytes}
  await one.dispose()
}
for(const name of names){
  await measureMemory(name)
  await new Promise(setImmediate)
}
let compared=0
for(let r=0;r<rounds;r++){
  const players={},starts={}
  for(const name of names)players[name]=await open(name)
  global.gc()
  for(let i=1;i<=warm+frames;i++){
    const n=(r+i)%names.length,order=names.slice(n).concat(names.slice(0,n))
    if((r+Math.floor((i-1)/names.length))&1)order.reverse()
    for(const name of order){
      const start=performance.now()
      players[name].tick(i)
      const cost=performance.now()-start
      if(i>warm)data[name].times.push(cost)
      else if(i===warm)starts[name]=players[name].stats()
    }
    // Verification stays outside the timed intervals. Include transparent
    // pixels, the seam and row padding, never just the lit pixel count.
    for(const [a,b] of [['gym','center'],['separate','shared'],['twinsSeparate','twinsShared']]){
      assert(players[a].screen.equals(players[b].screen),a+' / '+b+' RGBA at '+i)
      if(i>warm)compared+=bytes
    }
    for(let y=0;y<height;y++){
      const k=y*width*4
      assert.equal(players.left.screen.compare(players.shared.screen,k,k+960,k,k+960),0)
    }
    if(i>warm)compared+=bytes/2
  }
  for(const name of names){
    const end=players[name].stats(),start=starts[name]
    const delta=k=>end[k]-start[k]
    const draws=name==='gym'?delta('draws'):delta('renderCalls')
    assert.equal(end.errors,0)
    for(const k of ['puts','flushes','submissions'])assert.equal(delta(k),frames)
    assert.equal(draws,name==='twinsShared'?frames:frames*cases[name].length)
    data[name].rounds.push({...summary(data[name].times.slice(-frames)),draws,
      submissions:delta('submissions'),puts:delta('puts'),flushes:delta('flushes')})
    await players[name].dispose()
  }
  load.push(loadavg())
}
for(const row of Object.values(data)){
  row.pooled=summary(row.times)
  row.samples=row.times.length
  if(!process.argv.includes('--samples'))delete row.times
}
const pairs=[['gym','center'],['left','shared'],['left','distinct'],['separate','shared'],
  ['twinsSeparate','twinsShared']].map(([a,b])=>{
  const ratios=data[a].rounds.map((x,i)=>+(data[b].rounds[i].p95_ms/x.p95_ms).toFixed(4))
  return {a,b,p95Ratios:ratios,medianRatio:median(ratios)}
})
console.log(JSON.stringify(report('stage-cpu',{width,height,hz,scale:1,yaw:0,rounds,warm,frames,compared,
  mesh:cast.filter(d=>d.id!=='songfeng').map(({id,vertices,faces,sha256})=>({id,vertices,faces,sha256})),
  tracks:meta.tracks.filter(t=>['jog','boxing'].includes(t.id)),data,pairs,load,
  logicalCpus:availableParallelism(),device:null,display:null}),null,2))
