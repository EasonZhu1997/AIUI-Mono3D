// node tools/raster-carry-bench.mjs <trusted baseline checkout> [even pairs]
// Compare a stable serial with real bucket moves. Inputs and assertion work
// are separated from the V8 heap trace. No claims about native backing stores.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {loadavg} from 'node:os'

const [base,n='8',arg]=process.argv.slice(2)
if(!base)throw Error('Supply a baseline checkout')
const root=pathToFileURL(resolve(base)+'/'),current=new URL('../',import.meta.url)
const count=100000
async function prepare(url,carry){
  const {RasterCache}=await import(new URL('lib/raster-cache.js',url))
  const cache=new RasterCache(),state={width:4,camera:[0,0,.95],geometry:1,material:1,
    lighting:1,depthState:1,generation:1,rgba:new Uint32Array(12),depth:new Uint32Array(12)}
  const frames=Array.from({length:4},(_,i)=>({serial:0,poseKey:new Int16Array(324).fill(i)}))
  for(const f of frames)cache.draw(f,state,()=>state.rgba.fill(f.poseKey[0]))
  let serial=0
  function draw(n){
    for(let i=0;i<n;i++){
      if(carry&&i%4===0)serial++
      const f=frames[i%4]
      f.serial=serial
      if(!cache.draw(f,state,assert.fail).hit||state.rgba[0]!==i%4)throw Error('wrong raster')
    }
  }
  draw(10000)
  return ()=>{
    draw(count)
    assert.equal(cache.hits,count+10000)
    assert.equal(cache.carried,carry?count+10000:0)
  }
}
if(n==='trace'){
  const run=await prepare(root,arg==='carry')
  process.stdout.write('trace-start\n')
  global.gc();run();global.gc()
  process.stdout.write('trace-end\n')
}else{
  const pairs=Number(n)
  if(!Number.isSafeInteger(pairs)||pairs<2||pairs%2)throw Error('Expected even pair count')
  const roots=[root,current]
  for(const scene of ['stable','carry']){
    for(let i=0;i<pairs;i++)for(const index of i%2?[1,0]:[0,1]){
      const run=await prepare(roots[index],scene==='carry')
      const start=performance.now(),cpu=process.threadCpuUsage()
      run()
      const elapsedUs=Math.round((performance.now()-start)*1000),used=process.threadCpuUsage(cpu)
      console.log(JSON.stringify({scene,index,i,count,elapsedUs,threadUs:used.user+used.system,load:loadavg()}))
    }
    for(let index=0;index<2;index++){
      const trace=execFileSync(process.execPath,['--expose-gc','--trace-gc-nvp',fileURLToPath(import.meta.url),
        fileURLToPath(roots[index]),'trace',scene],{encoding:'utf8',maxBuffer:32*1024*1024})
      const lines=trace.split('trace-start\n')[1].split('trace-end\n')[0]
      const allocations=Array.from(lines.matchAll(/\ballocated=(\d+)/g),m=>Number(m[1])).slice(1)
      console.log(JSON.stringify({scene,index,count,
        approxHeapBytes:allocations.length?allocations.reduce((a,b)=>a+b):null}))
    }
  }
}
