import test from 'node:test'
import assert from 'node:assert/strict'
import {schedule,summarizeMode,tails} from './gym-stats-control.mjs'
import {traceStats} from './gym-stats-trace.mjs'
import {verifyPair} from './gym-stats-bench.mjs'

test('pilot and confirmation balance order and arm position in every four rounds',()=>{
  for(const confirm of [false,true]){
    const {rounds,frames,order}=schedule(confirm)
    assert.equal(rounds,confirm?40:8)
    assert.deepEqual(frames,{replay:confirm?450:240,live:90})
    assert.equal(order.length,rounds*4)
    for(const mode of ['replay','live']){
      const runs=order.filter(r=>r.mode===mode)
      for(const arm of ['active','noise']){
        const subset=runs.filter(r=>r.arm===arm)
        assert.equal(subset.length,rounds)
        assert.deepEqual(subset.map(r=>r.round),Array.from({length:rounds},(_,i)=>i+1))
        for(let i=0;i<runs.length;i+=8){
          const cells=runs.slice(i,i+8).map((r,j)=>r.arm===arm?j%2+'-'+r.sides[0]:null).filter(Boolean)
          assert.deepEqual(cells.sort(),['0-off','0-on','1-off','1-on'])
        }
      }
    }
  }
})

test('noisy controls neither mask nor subtract a failing active contrast',()=>{
  const row=ms=>({startup:{loadEndMs:100,firstUploadMs:200},
    run:{drawMs:80,p95DrawMs:1,events:{rows:[1]},listeners:[20,20]},
    cpu:{TaskDurationMs:ms,ScriptDurationMs:100,LayoutCount:0,RecalcStyleCount:0,
      LayoutDurationMs:0,RecalcStyleDurationMs:0},checks:{controlEvents:{},pixels:{fixed:'a'}}})
  const pairs=deltas=>deltas.map((d,i)=>({first:i%2?'on':'off',off:row(100),on:row(100+d)}))
  const active=pairs([1,1,1,1,1,1,1,1]),noise=pairs([-9,-3,-2,-1,4,7,8,20])
  const result=summarizeMode({active,noise},'live',90)
  assert.equal(result.primaryBelowOnePct,false)
  assert.equal(result.noiseWithinOnePct,false)
  assert.equal(result.active.layout.LayoutDurationMs.medianDelta,0)
  assert.deepEqual(result.noise.metrics.mainThreadMsPerSubmit.median95Pct.map(Math.round),[-9,20])
  assert.deepEqual(tails([0,2,9,5]),{p05:0,p95:9,worst:9})
  verifyPair(active[0],'replay')
  active[0].on.inputSha256='a'.repeat(64)
  assert.throws(()=>verifyPair(active[0],'replay'),/Different Gym inputs/)
  for(const [pairs,digest] of [[active,'a'],[noise,'b']])
    for(const {off,on} of pairs)off.inputSha256=on.inputSha256=digest.repeat(64)
  assert.throws(()=>summarizeMode({active,noise},'live',90),/Different Gym inputs/)
  verifyPair(active[0],'replay')
  active[0].on.checks.pixels.fixed='b'
  assert.throws(()=>verifyPair(active[0],'replay'))
})

test('renderer attribution excludes other threads, out-of-window events and nested double counting',()=>{
  const event=(name,ts,dur,extra)=>({name,ts,dur,pid:1,tid:2,ph:'X',tts:ts,tdur:dur,...extra})
  const rows=[event('mono3d-start',20),event('mono3d-end',500),
    event('Paint',10,1),event('Paint',30,40),event('Paint',35,12,{panel:true}),
    event('Paint',110,17),event('Paint',200,92,{tid:44}),event('Paint',500,3),
    event('Layout',300,40,{panel:true,tdur:undefined})]
  const s=traceStats(rows)
  assert.equal(s.Paint.threadUs,57)
  assert.equal(s.Paint.count,3)
  assert.equal(s.Paint.panel.threadUs,12)
  assert.equal(s.Paint.other.wallUs,57)
  assert.equal(s.Layout.threadUs,null)
  assert.equal(s.Layout.wallUs,40)
  assert.equal(s.Layerize.count,0)
  assert.throws(()=>traceStats(rows.slice(1)),/deep-equal|equal/)
})
