// node tools/raster-bench.mjs <trusted baseline source directory>
// JS-only cache overhead, then the original public eye playback adapter with
// a virtual clock. The first draw includes play(), not compilation or I/O.
// Alternate order and keep the V8 allocation trace outside the timed pairs.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {Clock,eyeKernel,plane} from './playback-fixtures.mjs'

const [baseline,mode]=process.argv.slice(2)
if(!baseline)throw Error('Supply a trusted baseline directory')
const root=pathToFileURL(resolve(baseline)+'/'),here=new URL('../',import.meta.url)
const rounds=6,draws=100000
const percentile=(a,q)=>+a.slice().sort((x,y)=>x-y)[Math.ceil(a.length*q)-1].toFixed(3)
const times=a=>({n:a.length,median:percentile(a,.5),p95:percentile(a,.95)})

function hot(RasterCache){
  const s={geometry:1,material:1,lighting:1,depthState:1,generation:1,camera:[0,0,.95],
    width:4,rgba:new Uint32Array(12),depth:new Uint32Array(12)}
  const cache=new RasterCache()
  const frames=Array.from({length:4},(_,i)=>({serial:0,poseKey:new Int16Array(324).fill(i)}))
  for(const f of frames)cache.draw(f,s,()=>{s.rgba.fill(f.poseKey[0])})
  function run(n){
    for(let i=0;i<n;i++)cache.draw(frames[i%4],s,assert.fail)
  }
  run(5000)
  return ()=>{
    run(draws)
    assert.equal(s.rgba[0],3)
    assert.equal(cache.hits,draws+5000)
  }
}
if(mode==='--alloc'){
  const run=hot((await import(new URL('lib/raster-cache.js',root))).RasterCache)
  process.stdout.write('trace-start\n')
  global.gc()
  run()
  global.gc()
  process.stdout.write('trace-end\n')
  process.exitCode=0
}else{
  const modules=await Promise.all([root,here].map(async dir=>({
    RasterCache:(await import(new URL('lib/raster-cache.js',dir))).RasterCache,
    playback:(await import(new URL('examples/characters/misa-eye-v3/playback.js',dir))).createEyePlayback,
    reduce:(await import(new URL('lib/lod.js',dir))).reducePatch
  })))
  const grid=[],triangles=[],n=22
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const k=y*n+x
    grid.push(x,y,.01*Math.sin(x+3*y))
    if(x&&y)triangles.push(k-n-1,k-n,k,k-n-1,k,k-1)
  }
  const results=modules.map(()=>({hot:[],first:[],hits:[],misses:[],lod:[]}))
  for(let round=0;round<rounds;round++){
    for(const i of round%2?[1,0]:[0,1]){
      const {RasterCache,playback,reduce}=modules[i],report=results[i]
      const run=hot(RasterCache)
      let start=performance.now()
      run()
      report.hot.push(performance.now()-start)
      const host=new Clock(),rows=[]
      const player=playback(plane(),eyeKernel('r2'),{host,hz:40,zoom:1.025,reuse:true,warmMs:0,
        onSubmit(frame,{hit}){
          const us=1000*(performance.now()-start)
          const group=!rows.length?report.first:hit?report.hits:report.misses
          group.push(us)
          rows.push(frame.row+150*frame.clip.id)
        }})
      start=performance.now()
      player.play([{id:0,durationMs:400},{id:1,durationMs:400}])
      while(host.timer.at<4800){
        start=performance.now()
        host.wake()
      }
      if(player.stats)assert.equal(player.stats().errors,0,player.stats().lastError?.stack)
      report.peak=player.cacheStats.peak
      player.dispose()
      if(!results[0].rows)results[0].rows=rows
      assert.deepEqual(rows,results[0].rows)
      start=performance.now()
      const mesh=reduce(grid,triangles,441)
      report.lod.push(performance.now()-start)
      report.faces=mesh.indices.length/3
    }
  }
  console.log(JSON.stringify({node:process.version,arch:process.arch,rounds,draws,
    JS:'4x3 color/depth, four alternating 648-byte pose keys, hits only',
    R2:'480x352, 40 Hz virtual clock, 4.8 s, warmMs=0, first play separate'}))
  for(const [i,r] of results.entries()){
    const trace=execFileSync(process.execPath,['--expose-gc','--trace-gc-nvp',fileURLToPath(import.meta.url),
      fileURLToPath(i?here:root),'--alloc'],{encoding:'utf8',maxBuffer:32*1024*1024})
    // Only include allocations between the two forced collections. Excludes
    // external ArrayBuffer backing stores. Never equate this to device RSS.
    const lines=trace.split('trace-start\n')[1].split('trace-end\n')[0]
    const samples=Array.from(lines.matchAll(/\ballocated=(\d+)/g),m=>Number(m[1])).slice(1)
    console.log(JSON.stringify({version:i?'current':'baseline',hot100kMs:times(r.hot),
      approxV8HeapAllocated:samples.length?samples.reduce((a,b)=>a+b):null,
      R2FirstUs:times(r.first),R2HitUs:times(r.hits),R2MissUs:times(r.misses),peakBytes:r.peak,
      buildGridMs:times(r.lod),faces:r.faces}))
  }
}
