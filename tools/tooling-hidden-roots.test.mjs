import assert from 'node:assert/strict'
import test from 'node:test'
import {setImmediate} from 'node:timers/promises'
import {createEyePlayback} from '../examples/characters/misa-eye-v3/playback.js'
import {Clock,eyeKernel,plane} from './playback-fixtures.mjs'

// Simulate a page the host evicts after hide, with no final unload and no
// guarantee that cancelled timer/RAF functions disappear from its queue.
function open(archive){
  const host=new Clock(),w=eyeKernel(),ctx=plane()
  const page={loop:createEyePlayback(ctx,w,{host,hz:48,yaw:Math.PI/2,onSubmit(){page.submitted=true}})}
  page.loop.play(6)
  const weak=[page,page.loop,ctx,w.memory.buffer].map(value=>new WeakRef(value))
  archive.push(host.timer.fn,host.raf)
  page.loop.hide()
  assert(!host.timer&&!host.raf&&page.submitted)
  return {weak,page}
}

test('cancelled callbacks cannot pin a hidden page, but its live owner can still resume',async()=>{
  assert.equal(typeof global.gc,'function','Run the tooling suite with --expose-gc')
  const archive=[]
  const evicted=open(archive).weak
  const held=open(archive)
  await setImmediate()
  global.gc()
  const live=refs=>refs.map(ref=>!!ref.deref())
  assert.deepEqual(live(held.weak),[true,true,true,true])
  assert.deepEqual(live(evicted),[false,false,false,false])
  held.page.loop.show()
  const count=held.page.loop.stats().submissions
  assert.equal(count,2)
  for(const fn of archive.reverse())fn()
  assert.equal(held.page.loop.stats().submissions,count)
  held.page.loop.dispose()
})
