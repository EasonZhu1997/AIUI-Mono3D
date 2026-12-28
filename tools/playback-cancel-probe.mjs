// node --expose-gc --no-concurrent-array-buffer-sweeping tools/playback-cancel-probe.mjs BASE
// A host can retain canceled functions far beyond the lifetime of the job.
// Track callback payloads and their actual buffers, not the number of timers.
import {setImmediate} from 'node:timers/promises'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
assert.equal(typeof global.gc,'function')
assert.ok(process.argv[2],'Expected a baseline repository')
const archive=[]
async function cohort(root,retain){
  const {createLoopJobs}=await import(pathToFileURL(resolve(root,'lib/playback-jobs.js')))
  const host={setTimeout(wake){archive.push(wake);return 0},clearTimeout(){}}
  const {timer}=createLoopJobs(host,()=>0)
  const objects=[],buffers=[],held=[]
  function register(i){
    const value=new Uint8Array(4096)
    value[0]=i
    objects.push(new WeakRef(value))
    buffers.push(new WeakRef(value.buffer))
    if(retain)held.push(value)
    timer.queue(()=>{throw Error('stale delivery '+value[0])},1,20)
    timer.cancel()
  }
  for(let i=0;i<128;i++)register(i)
  return {objects,buffers,held}
}
const arms=[await cohort(process.argv[2],false),await cohort('.',false),await cohort('.',true)]
await setImmediate()
global.gc()
const live=refs=>refs.filter(ref=>ref.deref()!==undefined).length
const observed=arms.map(({objects,buffers,held})=>({tracked:objects.length,explicit:held.length,
  objects:live(objects),buffers:live(buffers),bytes:buffers.reduce((n,b)=>n+(b.deref()?.byteLength??0),0)}))
for(const wake of archive)wake()
console.log(JSON.stringify({node:process.version,handles:archive.length,observed}))
assert.equal(archive.length,384)
assert.deepEqual(observed[1],{tracked:128,explicit:0,objects:0,buffers:0,bytes:0})
assert.deepEqual(observed[2],{tracked:128,explicit:128,objects:128,buffers:128,bytes:128*4096})
