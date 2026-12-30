import test from 'node:test'
import assert from 'node:assert/strict'
import {imageViewConstructor} from '../lib/host-capabilities.js'
import {borrowSurface} from '../examples/characters/misa-eye-v3/playback.js'
import {buildTimed,turnFor,withHost} from './timed-readout.mjs'
import {transferStage} from './raster-transfer-fixtures.mjs'

class Alias {
  constructor(data,w,h){Object.assign(this,{data,w,h,width:w,height:h})}
}
class Copy {
  constructor(data,w,h){Object.assign(this,{data:data.slice(),w,h,width:w,height:h})}
}

test('borrowSurface needs the owner claim, a 0.22 host and an aliasing ImageData',()=>{
  const host=(ink,ImageData=Alias)=>({navigator:{versions:{ink}},...ImageData&&{ImageData}})
  assert.deepEqual(borrowSurface({exclusive:true,scope:host('0.22.0')}),{exclusive:true,synchronous:true,ImageData:Alias})
  assert.deepEqual(borrowSurface({exclusive:true,scope:host('0.23.1')}).ImageData,Alias)
  assert.deepEqual(borrowSurface({exclusive:true,scope:host('1.0.0')}).synchronous,true)
  for(const scope of [host('0.21.0'),host('0.20.3'),host('0.22.0',Copy),host('0.22.0',null),
    host('latest'),host(undefined),{ImageData:Alias},{}])
    assert.equal(borrowSurface({exclusive:true,scope}),null)
  for(const claim of [false,undefined,1,'true'])assert.equal(borrowSurface({exclusive:claim,scope:host('0.22.0')}),null)
  assert.equal(borrowSurface({scope:host('0.22.0')}),null)
  const denied=new Proxy({},{get(){throw Error('denied')}})
  assert.equal(borrowSurface({exclusive:true,scope:denied}),null)
  assert.equal(imageViewConstructor({ImageData:Copy}),null)
})

test('a borrowed Wasm upload gives byte-identical canvases and removes the per-frame copy on a 0.22 host',async t=>{
  const copy=buildTimed(),borrow=buildTimed('--borrow-view')
  t.after(()=>{copy.dispose();borrow.dispose()})
  assert(!copy.ink.includes('borrowSurface({exclusive:true})'))
  assert(borrow.ink.includes('surface:borrowSurface({exclusive:true}),'))
  assert(borrow.bytes<=131072)
  const seconds=8
  const run=(page,ink,Image)=>withHost(ink,Image,async()=>{
    const ctx=transferStage(),r=await turnFor(page,seconds,1000/60,{ctx,frames:true})
    return {...r,traffic:{...ctx.traffic}}
  })
  const base=await run(copy,'0.22.0',Alias)
  const same=await run(borrow,'0.22.0',Alias)
  assert(base.submits>300)
  assert.equal(same.submits,base.submits)
  assert.deepEqual(same.hashes,base.hashes)
  assert.equal(same.traffic.puts,base.traffic.puts)
  // Default arm copies about one full plane per submit; borrowed arm none.
  assert(base.traffic.setBytes>=base.submits*480*352*4*.4,JSON.stringify(base.traffic))
  assert.equal(same.traffic.setBytes,0)
  assert.equal(same.traffic.sets,0)
  t.diagnostic(JSON.stringify({submits:base.submits,copyBytes:base.traffic.setBytes,borrowedCopyBytes:same.traffic.setBytes}))
  // Same page on hosts that cannot borrow: identical copy path and pixels.
  for(const [ink,Image] of [['0.21.0',Alias],['0.22.0',Copy],[undefined,undefined]]){
    const old=await run(borrow,ink,Image)
    assert.deepEqual(old.hashes,base.hashes,String(ink)+' '+Image?.name)
    assert.equal(old.traffic.setBytes,base.traffic.setBytes,String(ink)+' '+Image?.name)
  }
})
