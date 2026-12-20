import test from 'node:test'
import assert from 'node:assert/strict'
import {MotionTransition,MotionWarmup} from '../lib/transition.js'

function run(p,n,first=0,quiet=()=>true,cost=1,complete=true){
  let rate=[],shown=0
  for(let i=0;i<n;i++){
    if(p.ready((i+first)*1000/60,quiet(i),complete))shown++
    p.submitted(cost)
    if(p.hz!==rate.at(-1))rate.push(p.hz)
  }
  return {rate,shown}
}
test('smooth lift starts on a quiet pose, never runs on missing frames',()=>{
  const p=new MotionTransition()
  assert.deepEqual(run(p,16,0,()=>false).rate,[40])
  assert.deepEqual(run(p,30,16).rate,[45,50,55,60])
  assert.equal(run(p,120,46).shown,120)
  p.begin(3000,true)
  assert.equal(p.hz,60)
  p.begin(3001)
  assert.equal(p.hz,40)
  assert.deepEqual(run(p,100,181,()=>true,1,false).rate,[40])
})
test('bounded wait for fast motions, overload backoff and recovery',()=>{
  const p=new MotionTransition()
  assert.deepEqual(run(p,100,0,()=>false).rate,[40,45,50,55,60])
  assert.deepEqual(run(p,13,100,()=>true,23).rate,[60,55,50,45,40])
  assert.equal(p.budget(1880),0)
  assert.deepEqual(run(p,100,113).rate,[40,45,50,55,60])
  p.ready(99999)
  assert.equal(p.hz,40)
  assert.throws(()=>new MotionTransition({rates:[45,40]}))
})
test('work is bounded and alternates in both directions',async()=>{
  const q=new MotionWarmup({maxBytes:48,frames:9})
  const seen=[]
  const job=id=>({id,bytes:16,count:10,load:()=>id,paint:(d,i)=>{seen.push(d+i);return {i}}})
  q.plan([job('next'),job('prev'),job('next')])
  assert.equal(q.idle(1),false)
  q.idle(10);q.idle(10);await new Promise(r=>setImmediate(r))
  for(let n=0;n<20;n++)q.idle(10)
  assert.deepEqual(seen,['next0','prev0','next1'])
  assert.equal(q.bytes,48)
  assert.equal(q.take('next').images.length,2)
  assert.equal(q.bytes,0)
  assert.equal(q.take('prev'),null)
})
test('late and failed loads do not publish a stale frame',async()=>{
  const q=new MotionWarmup()
  let finish,cancel
  q.plan([{id:1,count:1,bytes:8,load:cb=>{cancel=cb;return new Promise(r=>finish=r)},paint:()=>assert.fail()}])
  q.idle(10);await Promise.resolve()
  q.reset();finish(1);await new Promise(r=>setImmediate(r))
  assert.equal(cancel(),true)
  assert.equal(q.take(1),null)
  q.plan([{id:1,count:2,bytes:16,load:()=>Promise.reject(Error('no memory')),paint:()=>assert.fail()}])
  q.idle(10);await new Promise(r=>setImmediate(r))
  assert.equal(q.idle(8),false)
  assert.equal(q.take(1),null)
})
