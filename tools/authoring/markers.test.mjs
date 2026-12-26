import test from 'node:test'
import assert from 'node:assert/strict'
import {createTimeline} from '../../lib/playback.js'
import {markClip,eventsBetween} from './markers.js'

const events=[{row:9,id:'wave'},{row:0,id:'step.R'},{row:4,id:'step.L'},{row:4,id:'hold'}]

test('source row 0, tied events, exact wrap and skipped cycles use (previous, current]',()=>{
  const track=markClip({count:10,fps:40},events)
  const ids=(a,b)=>[...eventsBetween(track,a,b)].map(e=>e.id)
  assert.deepEqual(ids(null,0),['step.R'])
  assert.deepEqual(ids(0,0),[])
  assert.deepEqual(ids(0,100),['step.L','hold'])
  assert.deepEqual(ids(100,250),['wave','step.R'])
  assert.deepEqual(ids(250,750),['step.L','hold','wave','step.R','step.L','hold','wave','step.R'])
  assert.deepEqual(ids(750,750),[])
  assert.deepEqual(ids(0,99.99),[])
  assert.throws(()=>ids(20,19),/seek/)
  for(const x of [-1,NaN,Infinity,Number.MAX_VALUE])assert.throws(()=>ids(null,x))
})

test('many irregular updates agree with the source timeline and one large jump',()=>{
  for(const fps of [30,48,59.94,60]){
    const clip={count:10,fps},clock=createTimeline(clip)
    const track=markClip(clip,events),end=clock.durationMs*9
    const hits=[]
    let cursor=null
    for(let t=0;t<=end;t=Math.min(end,t+13+(t%83))){
      hits.push(...eventsBetween(track,cursor,t))
      cursor=t
      if(t===end)break
    }
    assert.equal(hits.length,37)
    assert.deepEqual(hits,[...eventsBetween(track,null,end)])
    for(const hit of hits){
      assert.equal(clock.sample(hit.atMs).row,hit.row)
      assert.equal(hit.atMs,(hit.cycle*10+hit.row)*1000/fps)
    }
  }
})

test('source timestamps survive JSON, reject duplicate or out-of-domain events',()=>{
  const clip={count:10,fps:48}
  const original=markClip(clip,events),data=JSON.parse(JSON.stringify(original))
  assert.deepEqual(markClip(data,data.events),original)
  assert.equal(data.events[1].timeMs,4000/48)
  for(const row of [-1,10,2.3,NaN])assert.throws(()=>markClip(clip,[{row,id:'x'}]))
  for(const id of [' ',5,undefined])assert.throws(()=>markClip(clip,[{row:0,id}]))
  assert.throws(()=>markClip(clip,[events[0],events[0]]))
  for(const fps of [0,Infinity,NaN,121,'60'])assert.throws(()=>markClip({count:10,fps}))
})
