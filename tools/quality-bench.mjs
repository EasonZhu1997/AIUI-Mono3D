// Explicitly run ONE case at a time. No server, parallel workers or real devices.
// node --expose-gc tools/quality-bench.mjs gym1 > gym1.json
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {loadavg} from 'node:os'
import {createQualityStage} from '../lib/quality.js'
import {createQualityEye} from '../lib/quality-eye.js'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'
import {Misa360} from '../examples/characters/misa-360/misa.js'
import {Clock,plane} from './playback-fixtures.mjs'
import {report,median} from './bench-report.mjs'

const cacheBytes=16*1024*1024
const cases={gym1:{character:'gym',scale:1},gym2:{character:'gym',scale:2},
  stock360:{character:'360'},stockEye:{character:'eye-v3'},
  r2:{character:'eye-v3',kernel:'r2'},b:{character:'eye-v3',kernel:'b'},
  r2Cache:{character:'eye-v3',kernel:'r2',cacheBytes},bCache:{character:'eye-v3',kernel:'b',cacheBytes}}
const [id,...extra]=process.argv.slice(2)
if(!global.gc||!Object.hasOwn(cases,id)||extra.length)
  throw Error('node --expose-gc tools/quality-bench.mjs '+Object.keys(cases).join('|'))
const profile={...cases[id],hz:40},gym=profile.character==='gym'
const assets=gym?gymAssets(undefined,profile.scale):null
const read=p=>readFileSync(new URL('../examples/characters/'+p,import.meta.url))
const scene={layers:[{asset:'original',clip:'jog'}]}
const source=[0,1,0,2].map((id,i)=>({id,durationMs:400,offsetMs:[110,0,45,0][i]*1000/60}))
const count=192,pairs=6,load=[loadavg()],view={zoom:1.025}
const ms=()=>performance.now()
const cpu=before=>{const d=process.cpuUsage(before);return (d.user+d.system)/1000}
function open(warm,onSubmit){
  const host=new Clock(),ctx=plane(),settings={host,profile:{...profile,warm}}
  const player=gym?createQualityStage(ctx,{...settings,scene,meta:assets.meta,read:key=>assets.files[key]}):
    createQualityEye(ctx,{...settings,ownsSurface:true,view,read,onSubmit})
  return {host,ctx,player,start:()=>gym?player.show():player.play(source),
    prepare:()=>gym?player.prepare():player.prepare(0,110)}
}
function dist(samples){
  const sorted=samples.slice().sort((a,b)=>a-b)
  return {count:sorted.length,p50:median(sorted),p95:sorted[Math.ceil(sorted.length*.95)-1]}
}
function tick(p,i){
  assert(p.host.timer,'missing deadline')
  p.host.wake(25*i)
  assert.equal(p.ctx.flushes,i+1)
}
async function verify(){
  // Two real controllers, compared byte-for-byte outside timed runs. Eye
  // variants also compare against the independent stock full-frame raster.
  const path=profile.character==='360'?'misa-360/misa360.wasm':'misa-eye-v3/misa-eye-v3.wasm'
  const ref=gym?null:new Misa360(new WebAssembly.Instance(new WebAssembly.Module(read(path))).exports)
  let current
  const a=open(false,f=>{current=f}),b=open(true)
  try{
    assert(await b.prepare())
    assert.equal(b.ctx.flushes,0)
    assert(await a.start())
    assert(await b.start())
    for(let i=0;i<count;i++){
      if(i){tick(a,i);tick(b,i)}
      const truth=Buffer.from(a.ctx.bytes.buffer)
      assert(truth.equals(Buffer.from(b.ctx.bytes.buffer)),'warm/cold mismatch at '+i)
      if(ref){
        const {clip,row,yaw,pitch,zoom}=current
        assert(truth.equals(Buffer.from(ref.frame(clip.id,row/60,yaw,pitch,zoom))),'stock mismatch at '+i)
      }
    }
  }finally{await a.player.dispose();await b.player.dispose()}
}
function memory(){
  const {rss,external,arrayBuffers,heapUsed}=process.memoryUsage()
  return {rss,external,arrayBuffers,heapUsed}
}
async function pass(warm){
  global.gc()
  const before=memory(),setup=ms(),setupCPU=process.cpuUsage()
  const p=open(warm)
  if(warm)assert(await p.prepare())
  const setupMs=ms()-setup,setupCpuMs=cpu(setupCPU)
  const first=ms(),firstCPU=process.cpuUsage()
  assert(await p.start())
  const firstMs=ms()-first,firstCpuMs=cpu(firstCPU)
  assert.equal(p.ctx.flushes,1)
  const times=[],start=ms(),foregroundCPU=process.cpuUsage()
  for(let i=1;i<count;i++){
    const t=ms()
    tick(p,i)
    times.push(ms()-t)
  }
  const elapsedMs=ms()-start,cpuMs=cpu(foregroundCPU)
  const active=memory(),s=p.player.stats()
  assert.equal(s.errors,0)
  assert.equal(s.submissions,count)
  assert((s.cache?.peak??0)<=(profile.cacheBytes??0))
  await p.player.dispose()
  assert(!p.host.timer&&!p.host.raf)
  return {warm,setupMs,setupCpuMs,firstMs,firstCpuMs,elapsedMs,cpuMs,submissions:s.submissions,
    cachePeak:s.cache?.peak??0,quality:s.quality,before,active,times}
}
await verify()
const runs=[[],[]]
for(let i=0;i<pairs;i++){
  for(const j of [i%2,1-i%2])runs[j].push(await pass(!!j))
  load.push(loadavg())
}
const summary=runs.map(group=>({warm:group[0].warm,
  firstMs:dist(group.map(x=>x.firstMs)),setupMs:dist(group.map(x=>x.setupMs)),
  totalFirstMs:dist(group.map(x=>x.firstMs+x.setupMs)),
  firstCpuMs:dist(group.map(x=>x.firstCpuMs)),frameMs:dist(group.flatMap(x=>x.times)),
  cpuMs:dist(group.map(x=>x.cpuMs)),wallMs:dist(group.map(x=>x.elapsedMs))}))
console.log(JSON.stringify(report('quality-'+id,{profile,width:480,height:352,virtualHz:40,
  source:gym?scene:source,verifiedFrames:count,warmColdRgbaDiff:0,stockRgbaDiff:gym?null:0,
  pairs,load,summary,runs}),null,2))
