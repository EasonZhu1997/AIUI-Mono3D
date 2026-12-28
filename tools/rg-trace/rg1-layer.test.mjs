import test from 'node:test'
import assert from 'node:assert/strict'
import {layerWindow} from './rg1-layer.mjs'

const proof={column:2,sentinelsDropped:true,mapped:true,overlapLost:false,strictChain:true}
const sample={phase:'side',clockErrMs:0,presentRelMs:[10000,10100,10200,10250,11000,11200,11600,12000],
  intervalsUs:[100000,100000,50000,750000,200000,400000,400000]}
test('layer gaps and rounded mapped events use distinct clocks and half-open seconds',()=>{
  const x=layerWindow(sample,proof)
  assert.deepEqual(x.events,[7,7])
  assert.deepEqual(x.fixed,[3,3])
  assert.deepEqual(x.sliding,[2,2])
  assert.equal(x.intervals,7)
  assert.equal(x.mapped.fixed,3)
  assert.equal(x.mapped.sliding,2)
})
test('a floored interval crossing a fixed edge yields bounds, not an invented timestamp',()=>{
  const x=layerWindow({...sample,presentRelMs:[10000,10500,11000,11500,12010],
    intervalsUs:[500000,499999,500001,510000]},proof)
  assert.deepEqual(x.fixed,[1,2])
  assert.equal(x.mapped.fixed,2)
})
test('reject broken rings, unknown columns, same-time events, mismatched clocks and ambiguous duration',()=>{
  for(const patch of [{column:1},{sentinelsDropped:false},{mapped:false},{strictChain:false},{overlapLost:true}])
    assert.throws(()=>layerWindow(sample,{...proof,...patch}),RangeError)
  for(const patch of [{clockErrMs:null},{phase:'turn'},{presentRelMs:sample.presentRelMs.with(2,10100)},
    {intervalsUs:[100]},{intervalsUs:sample.intervalsUs.with(2,12345)},
    {intervalsUs:sample.intervalsUs.with(-1,399999)}])
    assert.throws(()=>layerWindow({...sample,...patch},proof),RangeError)
})
