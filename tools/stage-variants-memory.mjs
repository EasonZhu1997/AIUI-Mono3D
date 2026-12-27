// Standalone Node retention diagnostic. Eager GC and this instrumentation
// stay out of the timed runs. VM collection timing is host dependent.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {setImmediate} from 'node:timers/promises'
import {createVariantStage} from '../lib/stage-variants.js'
import {Clock,plane} from './playback-fixtures.mjs'

if(!global.gc)throw Error('node --expose-gc tools/stage-variants-memory.mjs')
const Native=WebAssembly.Instance,refs=[],checks=[]
const read=path=>readFileSync(new URL('../examples/characters/'+path,import.meta.url))
const host=new Clock(),player=createVariantStage(plane(),{read,capacity:1,playback:{host,hz:40}})
async function check(expected){
  for(let i=0;i<3;i++){await setImmediate();global.gc()}
  const actual=refs.map(r=>r.deref()?.byteLength??0)
  assert.deepEqual(actual,expected.map(pages=>pages*65536))
  checks.push(actual)
}
try{
  WebAssembly.Instance=class extends Native{
    constructor(...args){
      super(...args)
      refs.push(new WeakRef(this.exports.memory.buffer))
    }
  }
  const r2={character:'eye-v3',kernel:'r2'}
  assert(player.play(r2))
  assert(player.play({...r2,id:6}))
  await check([43])
  assert(player.play({...r2,kernel:'b'}))
  await check([0,44])
  assert(player.play({character:'360'}))
  await check([0,0,39])
  player.pressure()
  await check([0,0,39])
  assert.equal(player.stats().variants.retainedBytes,0)
  player.dispose()
  await check([0,0,0])
  assert.equal(player.stats().variants.keyBytes,0)
  assert(!host.raf&&!host.timer)
  console.log(JSON.stringify({steps:['r2 replay','b','360','pressure','dispose'],linearBytes:checks}))
}finally{
  WebAssembly.Instance=Native
  player.dispose()
}
