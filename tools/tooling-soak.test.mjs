import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

const probe=fileURLToPath(new URL('./soak-probe.mjs',import.meta.url))
const retainedBuffers='retained raster or asset buffers'

function measure(t,leak){
  // V8 can still be sweeping backing stores when global.gc() returns. Use a
  // fresh process with synchronous ArrayBuffer sweeping from startup. This
  // does not change GC settings for any other test or the application.
  const args=['--expose-gc','--no-concurrent-array-buffer-sweeping',probe]
  if(leak)args.push('--retain-selected')
  const result=spawnSync(process.execPath,args,{encoding:'utf8'})
  const dir=process.env.MONO3D_SOAK_DIR
  if(dir&&result.stdout){
    mkdirSync(dir,{recursive:true})
    writeFileSync(join(dir,leak?'retained.json':'release.json'),result.stdout,{flag:'wx'})
  }
  if(result.error)throw result.error
  assert.equal(result.status,0,result.stderr)
  const {summary:s,observations}=JSON.parse(result.stdout)
  t.diagnostic(JSON.stringify(s))
  assert.equal(s.gc,true)
  assert.equal(s.synchronousSweep,true)
  assert.equal(s.leak,leak)
  assert.deepEqual(s.start,s.initial.first)
  assert.deepEqual(s.end,s.final.first)
  for(const key of ['heapUsed','arrayBuffers'])assert.equal(s.growth[key],s.end[key]-s.start[key])
  assert.deepEqual([s.warmup,s.rounds,s.frames,s.cancels,s.offlineSelects,s.cachePrimeSelects,s.refillSelects],
    [5,100,100000,3200,3200,100,200])
  assert.equal(observations.length,105)
  for(const [i,row] of observations.entries()){
    assert.equal(row.warmup,i<5)
    assert.equal(row.round,i<5?i+1:i-4)
    assert.ok(row.memory.arrayBuffers>0&&row.memory.heapUsed>0)
    assert.equal(row.cacheBytesAfterDispose,0)
    assert.ok(row.raster.peak>0)
    assert.equal(row.cached.refilled,1024)
    const {owners,planes,snapshots,selections}=row.refs
    assert.deepEqual([owners.tracked,planes.tracked,snapshots.tracked,selections.tracked],[9,2,2,32])
    if(leak&&!row.warmup)assert.equal(row.refs.selections.live,32)
  }
  assert.equal(s.cacheBytesAfterDispose,0)
  return s
}

function checkRetention({initial,final}){
  const start=initial.first,end=final.first
  assert.ok(end.heapUsed-start.heapUsed<Math.max(4*1024*1024,start.heapUsed/2),'retained JavaScript heap')
  assert.ok(end.arrayBuffers-start.arrayBuffers<2*1024*1024,retainedBuffers)
}

test('100,000 virtual frames release raster, scheduling and asset resources after repeated pressure',t=>{
  const release=measure(t,false)
  assert.equal(release.heldBytes,0)
  checkRetention(release)
})

test('keeping every offline selection alive fails the same first-sample buffer check with empty caches',t=>{
  const retained=measure(t,true)
  assert.equal(retained.heldBytes,3200*1024)
  assert.throws(()=>checkRetention(retained),{code:'ERR_ASSERTION',message:retainedBuffers})
})

test('a later drop cannot rescue the original strict 2 MiB boundary',()=>{
  const start={heapUsed:0,arrayBuffers:0}
  const first={heapUsed:0,arrayBuffers:2*1024*1024}
  assert.throws(()=>checkRetention({initial:{first:start},final:{first,idle:start}}),
    {code:'ERR_ASSERTION',message:retainedBuffers})
  assert.throws(()=>checkRetention({initial:{first:start},final:{first:{...start,heapUsed:4*1024*1024}}}),
    /retained JavaScript heap/)
})
