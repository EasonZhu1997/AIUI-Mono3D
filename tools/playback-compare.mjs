// node --expose-gc tools/playback-compare.mjs <trusted baseline directory>
// Alternating runs on the same host and Wasm inputs. The virtual timer owns
// the workload, performance.now() measures CPU-side elapsed time separately.
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {cpus} from 'node:os'
import {Clock,eyeKernel,plane} from './playback-fixtures.mjs'
import {Misa360} from '../examples/characters/misa-360/misa.js'

if(process.argv.length!==3||!global.gc)throw Error('Use --expose-gc and supply a trusted baseline directory')
const roots=[pathToFileURL(resolve(process.argv[2])+'/'),new URL('../',import.meta.url)]
const load=path=>Promise.all(roots.map(root=>import(new URL(path,root))))
const players=await load('lib/playback.js')
const eyes=await load('examples/characters/misa-eye-v3/playback.js')
const rounds=8
const result={node:process.version,cpu:cpus()[0].model,rounds,device:null,layer:null}
const quantile=(a,q)=>[...a].sort((a,b)=>a-b)[Math.ceil(a.length*q)-1]
const median=a=>(quantile(a,.5)+quantile(a,.5+1e-8))*.5
const round=n=>Math.round(n*1000)/1000
function compare(pairs,key){
  const deltas=pairs.map(pair=>100*(pair[1][key]/pair[0][key]-1))
  const mid=median(deltas)
  return {base:round(median(pairs.map(pair=>pair[0][key]))),
    current:round(median(pairs.map(pair=>pair[1][key]))),
    deltaPct:round(mid),madPct:round(median(deltas.map(x=>Math.abs(x-mid)))),deltas:deltas.map(round)}
}
function paired(pass){
  const pairs=[]
  for(let i=-2;i<rounds;i++){
    const row=[]
    for(const k of (i%2?[1,0]:[0,1]))row[k]=pass(k)
    if(i>=0)pairs.push(row)
  }
  return pairs
}

// Isolate dispatch and pacing from raster time. Heap after forced GC is
// retained memory, not bytes allocated during the run.
function timer(k){
  const host=new Clock()
  let calls=0,checksum=0
  const p=players[k].createPlayback({host,adaptive:true,draw(f){calls++;checksum+=f.row}})
  global.gc()
  const before=process.memoryUsage().heapUsed
  const start=performance.now()
  p.play({count:6000,fps:60,poseKey:i=>i})
  host.advance(2499999)
  const ms=performance.now()-start
  assert.equal(calls,100000)
  // 25 full cycles, each pair samples rows 3j and 3j + 1 at 40 Hz.
  assert.equal(checksum,25*2000*(3*1999+1))
  assert.equal(p.hz,40)
  p.dispose()
  assert(!host.timer&&!host.raf)
  global.gc()
  return {ms,retainedBytes:process.memoryUsage().heapUsed-before}
}
const dispatch=paired(timer)
result.dispatch={frames:100000,ms:compare(dispatch,'ms'),runs:dispatch}

// Alternate a recurring clip with two different clips for enough measured
// misses to estimate a tail even after the first cycle warms up.
const source=[0,1,0,2].map(id=>({id,durationMs:400}))
const stock=new Misa360(eyeKernel('misa-eye-v3'))
const asBuffer=data=>Buffer.from(data.buffer,data.byteOffset,data.byteLength)
// Independent reference to the stock eye-v3 Wasm ABI supplied by the fixture.
const depth=w=>Buffer.from(w.memory.buffer,280000,480*352*4)
function scene(k){
  const h=new Clock(),ctx=plane(),wasm=eyeKernel(),errors=[]
  let sent
  const p=eyes[k].createEyePlayback(ctx,wasm,{host:h,adaptive:true,reuse:true,warmMs:0,zoom:1.025,
    onSubmit(frame,state){sent={at:state.at,id:frame.clip.id,row:frame.row,hit:state.hit}},
    onError:e=>errors.push(e)})
  const hits=[],misses=[]
  return {
    sample(i,verify){
      sent=null
      const start=performance.now()
      if(i===0)p.play(source)
      else h.wake()
      const us=(performance.now()-start)*1000
      // Assertions live outside callbacks so onError cannot consume a mismatch.
      assert(sent)
      if(verify){
        const rgba=stock.frame(sent.id,sent.row/60,0,0,1.025)
        assert(asBuffer(ctx.bytes).equals(asBuffer(rgba)))
        assert(depth(wasm).equals(depth(stock.wasm)))
      }
      ;(sent.hit?hits:misses).push(us)
      return sent
    },
    finish(){
      assert.deepEqual(errors,[])
      assert.equal(ctx.flushes,hits.length+misses.length)
      p.dispose()
      assert(!h.timer&&!h.raf)
      return {hitUs:median(hits),missUs:median(misses),
        hitP95Us:quantile(hits,.95),missP95Us:quantile(misses,.95)}
    }
  }
}
const reference=[],raster=[]
const frames=384
for(let r=-2;r<rounds;r++){
  const scenes=[scene(0),scene(1)]
  // Interleave at frame granularity to share load spikes fairly. Reverse
  // order every round so each scene runs first equally often on every row.
  for(let i=0;i<frames;i++){
    for(const k of ((r+i)%2?[1,0]:[0,1])){
      const row=scenes[k].sample(i,r===-2)
      if(r===-2&&!reference[i])reference[i]=row
      else assert.deepEqual(row,reference[i])
    }
  }
  const costs=scenes.map(s=>s.finish())
  if(r>=0)raster.push(costs)
}
const hits=reference.filter(s=>s.hit).length
assert(hits>=150&&frames-hits>=150)
result.raster={frames,hits,misses:frames-hits,rgbaDiff:0,depthDiff:0,timingDiff:0,
  hit:compare(raster,'hitUs'),miss:compare(raster,'missUs'),hitP95:compare(raster,'hitP95Us'),
  missP95:compare(raster,'missP95Us'),runs:raster}
console.log(JSON.stringify(result,null,2))
