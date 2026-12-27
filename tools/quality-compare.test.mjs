import assert from 'node:assert/strict'
import test from 'node:test'
import {matrix,probe} from './quality-compare.mjs'

test('all eight tiers map to real controls without stock cache aliases',async()=>{
  const rows=matrix()
  assert.deepEqual(rows.map(x=>x.id),['gym1','gym2','stock360','stockEye','r2','r2Cache','b','bCache'])
  assert.deepEqual(rows.map(x=>x.nativePath),['actor.frame','actor.frame','render','render',
    'present(false)','present(true)','present(false)','present(true)'])
  assert.deepEqual(rows.map(x=>x.reuse),['gym1','gym2',null,null,'r2','r2','b','b'])
  assert.deepEqual(rows.map(x=>x.profile.scale),[1,2,1,1,1,1,1,1])
  await assert.rejects(probe('reuse','stockEye'),/reuse/)
  await assert.rejects(probe('playback','spare'),/tier/)
})

test('live and packed R2 draw the same real foreground, with independent stock verification',async()=>{
  const stock=await probe('native','stockEye')
  assert.equal(await probe('native','r2'),stock)
  assert.equal(await probe('native','r2Cache'),stock)
  assert.equal(await probe('native','bCache'),stock)
  const {results}=await probe('reuse','r2')
  const [{verified,runs}]=results
  assert.equal(runs.length,0)
  assert.equal(verified[0].stockPlanesChecked,2)
  assert.equal(verified[1].stockPlanesChecked,2)
  assert.deepEqual(verified[0].frameSha256,verified[1].frameSha256)
  assert.equal(verified[0].profile.cacheBytes,0)
  assert.equal(verified[1].profile.cacheBytes,16*1024*1024)
  assert.equal(verified[1].cache.misses,2)
})

test('two untimed Gym submissions distinguish real same-frame sharing from a second instance',async()=>{
  const {results}=await probe('reuse','gym1')
  const [{verified,runs}]=results
  assert.equal(runs.length,0)
  assert.deepEqual(verified.map(row=>row.renderCalls),[6,4])
  assert.deepEqual(verified.map(row=>row.quality.hitRate),[null,null])
  assert.deepEqual(verified[0].marks,[[0,0,0,0],[25,1,1,1]])
  assert.deepEqual(verified[0].frameSha256,verified[1].frameSha256)
})

test('a stock playback trace uses actual 44 Hz deadlines and no synthetic cache',async()=>{
  const {results}=await probe('playback','stock360')
  const [{verified,runs}]=results
  assert.equal(runs.length,0)
  assert.equal(verified[0].stockPlanesChecked,2)
  assert.deepEqual(verified[0].marks.map(m=>m.slice(0,3)),[[0,0,0],[23,0,1]])
  assert.equal(verified[0].quality.hitRate,null)
})
