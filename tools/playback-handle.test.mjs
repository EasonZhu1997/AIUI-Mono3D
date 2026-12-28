import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createLoopJobs} from '../lib/playback-jobs.js'

for(const name of ['timer','raf']){
  function setup(request,drop){
    const host={setTimeout:request,requestAnimationFrame:request,clearTimeout:drop,cancelAnimationFrame:drop}
    const slot=createLoopJobs(host,()=>0)[name]
    return {slot,queue(fn){slot.queue(fn,name==='timer'?7:undefined,123,0)}}
  }
  test(name+' does not export a host handle through a delivered or archived callback',()=>{
    const callbacks=[],ids=[],dropped=[],calls=[]
    const {slot,queue}=setup(fn=>{
      callbacks.push(fn)
      const id={owner:{},fn}
      ids.push(id)
      return id
    },id=>dropped.push(id))
    queue((...args)=>calls.push(args))
    callbacks[0]()
    queue(()=>assert.fail('cancelled'))
    slot.cancel()
    for(const fn of callbacks)fn()
    assert.deepEqual(calls,[[123,0]])
    assert.equal(dropped.length,1)
    assert.equal(dropped[0],ids[1])
    for(const fn of callbacks)assert.equal(Object.hasOwn(fn,'id'),false)
  })
  test(name+' accepts frozen callbacks and disregards host annotations',()=>{
    const callbacks=[],dropped=[]
    const {slot,queue}=setup(fn=>{
      callbacks.push(fn)
      if(callbacks.length===1)Object.freeze(fn)
      else {fn.id=45;fn.early=true}
      return callbacks.length===1?undefined:0
    },id=>dropped.push(id))
    queue(()=>assert.fail('cancelled'))
    slot.cancel()
    queue(()=>assert.fail('cancelled'))
    callbacks[1].id=73
    slot.cancel()
    for(const fn of callbacks)fn()
    assert.deepEqual(dropped,[undefined,0])
  })
  for(const [first,next,same] of [[0,0,true],[2,0,false],[NaN,NaN,true],[undefined,undefined,true]])
    test(name+' guards a replacement during registration '+first+' to '+next,()=>{
      const callbacks=[],drops=[],seen=[]
      const {slot,queue}=setup(fn=>{
        callbacks.push(fn)
        if(callbacks.length===1){
          slot.cancel()
          queue(()=>seen.push(1))
          return first
        }
        return next
      },id=>drops.push(id))
      queue(()=>seen.push(0))
      assert.deepEqual(drops,same?[]:[2])
      assert.notEqual(callbacks[0],callbacks[1])
      for(const cb of callbacks){cb();cb()}
      assert.deepEqual(seen,[1])
      assert.equal(slot.job,null)
    })
  test(name+' ignores forged readiness on a synchronous wake, retires once and accepts the next job',()=>{
    let call,delivered=0,drops=0
    const {queue}=setup(fn=>{
      if(!call){call=fn;fn.id=7;fn()}
      else call=fn
      return 0
    },id=>{assert.equal(id,0);drops++})
    assert.throws(()=>queue(()=>delivered++),/Synchronous/)
    assert.equal(delivered,0)
    assert.equal(drops,1)
    queue(()=>delivered++)
    call()
    assert.equal(delivered,1)
  })
  test(name+' detaches before cancellation even if drop replaces, redelivers and throws',()=>{
    const calls=[],callbacks=[]
    const {slot,queue}=setup(fn=>{callbacks.push(fn);return 0},()=>{
      queue(()=>calls.push(1))
      callbacks[0]()
      throw Error('retired')
    })
    queue(()=>calls.push(0))
    slot.cancel()
    for(const fn of callbacks)fn()
    assert.deepEqual(calls,[1])
  })
}
