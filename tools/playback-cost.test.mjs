import assert from 'node:assert/strict'
import test from 'node:test'
import {fileURLToPath} from 'node:url'
import {loadEye,countViews,traffic,replay} from './playback-cost-fixture.mjs'
import * as direct from './direct-cost-fixture.mjs'
import {parseAllocations,control} from './playback-allocation.mjs'

test('allocation controls distinguish shared arrays, copied storage and borrowed views',()=>{
  const shared=control(100,false),fresh=control(100,true)
  shared.run();fresh.run()
  assert.equal(new Set(shared.ring).size,1)
  assert.equal(new Set(fresh.ring).size,64)
  const before=Uint8Array,bytes=new Uint8Array(32)
  assert.deepEqual(countViews(()=>bytes.fill(1)),{})
  assert.deepEqual(countViews(()=>{
    new Uint8Array(bytes.buffer)
    new Uint8Array(32)
    bytes.subarray(2)
    bytes.slice()
    new DataView(bytes.buffer)
  }),{'Uint8Array.view':1,'Uint8Array.storage':1,subarray:1,slice:1,'DataView.view':1})
  assert.throws(()=>countViews(()=>{throw Error('stop')}),/stop/)
  assert.equal(Uint8Array,before)
})

test('allocation totals include the final delta and reject missing or partial GC records',()=>{
  const log='gc=s allocated=100\nBEGIN old\ngc=s allocated=8\ngc=mc allocated=4\nEND old\n'
  assert.deepEqual(parseAllocations(log),{old:{collections:2,bytes:12}})
  const wrapped='18446744073709551336'
  assert.deepEqual(parseAllocations(log.replace('allocated=4','allocated='+wrapped)),
    {old:{collections:2,bytes:-272,wrapped:[wrapped]}})
  for(const bad of [log+log,log.slice(0,-8),'BEGIN old\nEND old',log.replace('allocated=4','')])
    assert.throws(()=>parseAllocations(bad))
})

for(const [route,source] of [['timed',{loadEye,replay}],['direct',direct]])
test(route+' R2 side hits upload without refilling ImageData and turning still copies pixels',async()=>{
  const eye=await source.loadEye(fileURLToPath(new URL('../',import.meta.url)))
  for(const scene of ['side','turn']){
    const counts=traffic(),p=source.replay(eye,scene,{counts})
    try{
      for(let i=0;i<240;i++)p.step()
      const {hits,draws}=p.check()
      assert.equal(counts.puts,draws)
      assert.equal(counts.flushes,draws)
      assert.equal(counts.hits,hits)
      assert.equal(counts.sets,draws-hits)
      assert.equal(counts.hitSets,0)
      assert.ok(counts.setBytes>0)
      assert.equal(counts.putBytes,counts.setBytes+counts.hitPutBytes)
      if(scene==='side'){
        assert.ok(hits>100)
        assert.ok(counts.hitPutBytes>0)
      }else{
        assert.equal(hits,0)
        assert.equal(counts.setBytes,192*352*4*draws)
      }
    }finally{p.dispose()}
  }
})
