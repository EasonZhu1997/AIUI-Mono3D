import test from 'node:test'
import assert from 'node:assert/strict'
import {Clock,eyeKernel,plane} from './playback-fixtures.mjs'
import {createEyePlayback} from '../examples/characters/misa-eye-v3/playback.js'

// Count only explicit 324-element key allocations, not Wasm-backed views,
// the mixing scratchpads, all JS bytes or host allocations.
test('private blend keys reach a bounded steady state, published keys remain independent',()=>{
  for(const published of [false,true]){
    const held=[],host=new Clock(),ctx=plane(),blendWasm=eyeKernel('misa-eye-v3')
    const save=(f,r)=>{if(f.from&&f.weight>0)held.push([r.poseKey,r.poseKey.slice()])}
    const p=createEyePlayback(ctx,eyeKernel(),{host,hz:40,blendWasm,onSubmit:published?save:undefined})
    const Native=globalThis.Int16Array
    let allocations=0
    try{
      p.play(0)
      p.play(1,{blendMs:1000})
      globalThis.Int16Array=new Proxy(Native,{construct(C,args){
        if(args.length===1&&args[0]===324)allocations++
        return Reflect.construct(C,args)
      }})
      for(let i=0;i<4;i++)host.wake()
      const first=allocations
      for(let i=0;i<8;i++)host.wake()
      assert.equal(p.stats().writer,'blend')
      assert.equal(p.stats().errors,0)
      if(published){
        assert.equal(held.length,12)
        assert.equal(new Set(held.map(([key])=>key.buffer)).size,12)
      }else{
        assert(first>0&&first<=3)
        assert.equal(allocations,first)
      }
    }finally{
      globalThis.Int16Array=Native
      p.dispose()
    }
    for(const [key,copy] of held)assert.deepEqual(key,copy)
  }
})

test('a same-motion recurrence outside the admission interval still submits both exact poses',()=>{
  // Real Hello rows 109 and 116 match even though the intervals do not
  // overlap. This is an admission hint, never permission to skip a cut.
  for(const name of ['r2','b']){
    const outputs=[]
    for(const adaptive of [false,true]){
      const wasm=eyeKernel(name),host=new Clock(),ctx=plane(),events=[]
      const pose=i=>Buffer.from(wasm.memory.buffer,wasm.pose(i),648)
      assert(pose(109).equals(pose(116)))
      const p=createEyePlayback(ctx,wasm,{host,hz:40,reuse:{adaptive},
        onSubmit(f,s){events.push([f.row,s.at,s.hit])}})
      try{
        const clips=[109,116].map(row=>({id:0,durationMs:25,offsetMs:row*1000/60}))
        p.play(clips,{repeat:false})
        const first=Buffer.from(ctx.bytes)
        host.advance(25)
        assert.deepEqual(events,[[109,0,false],[116,25,!adaptive]])
        assert.equal(p.stats().eligible,!adaptive)
        assert.equal(ctx.flushes,2)
        assert(first.equals(Buffer.from(ctx.bytes)))
        outputs.push(first)
      }finally{p.dispose()}
    }
    assert(outputs[0].equals(outputs[1]))
  }
})

test('sharing a pose between distinct action ids invalidates the short-segment assumption',()=>{
  // A negative control over two lists of immutable bytes. No mutation of
  // the real model, pose pointers, Wasm table or cache implementation.
  const wasm=eyeKernel('misa-eye-v3')
  const rows=id=>Array.from({length:6},(_,i)=>Buffer.from(wasm.memory.buffer,wasm.pose(150*id+i),648))
  const a=rows(0),b=rows(1),shared=b.slice()
  const overlap=list=>list.some(y=>a.some(x=>x.equals(y)))
  assert(!overlap(b))
  shared[3]=Buffer.from(a[1])
  assert(overlap(shared))
  const host=new Clock(),p=createEyePlayback(plane(),eyeKernel(),{host,hz:40,reuse:{adaptive:true}})
  try{
    p.play([{id:0,durationMs:100},{id:1,durationMs:100}],{repeat:false})
    assert.equal(p.stats().eligible,false)
  }finally{p.dispose()}
})
