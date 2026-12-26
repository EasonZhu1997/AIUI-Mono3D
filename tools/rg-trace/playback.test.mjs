import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createPlayback,createTimeline} from '../../lib/playback.js'
import {FramePacer} from '../../lib/pacing.js'
import {PlaybackMetrics} from '../../lib/playback-metrics.js'
import {Clock} from '../playback-fixtures.mjs'
import {analyze,readTrace} from './analyze.mjs'

test('earlier 15 Hz sampling crosses a distinct 32 Hz pose without a long submission gap',()=>{
  // Measured callback and return deltas. The middle example pose is
  // different, but the two sampled positions on either side agree.
  const triples=[
    [66.302,66.675,65.084,71.970],
    [66.721,67.011,66.187,68.656],
    [66.924,66.161,72.222,69.875]
  ]
  const timeline=createTimeline({fps:32,count:5,poseKey:i=>i===2?0:i})
  const gaps=triples.map(([a,b,x,y])=>{
    const metrics=new PlaybackMetrics()
    const frames=[0,a,a+b].map(t=>timeline.sample(t))
    assert.deepEqual(frames.map(f=>f.row),[0,2,4])
    assert.notEqual(timeline.sample(1000/32).poseKey,frames[0].poseKey)
    frames.forEach((frame,i)=>metrics.submit([0,x,x+y][i],frame.poseKey))
    const report=metrics.report(x+y)
    assert(report.submit.longestMs<100)
    assert.equal(report.pose.count,1)
    return Math.round(report.firstToChangeMs*1000)
  })
  assert.deepEqual(gaps,[137054,134843,142097])
})

test('independent RG cache run, slow redraws and a long gap between fast hits',()=>{
  const {submits,layerNs}=JSON.parse(gunzipSync(readFileSync(new URL('data/draws.json.gz',import.meta.url))))
  const metrics=new PlaybackMetrics(submits.length)
  let now=0,slow=0,afterHit=0,afterMiss=0,previousHit=false,max=0,peak
  for(const [delta,cost,hit,cut] of submits){
    now+=delta
    metrics.submit(now/1000,null,{hit:!!hit,costMs:cost/1000})
    if(cost>25000){
      slow++
      assert.equal(hit,0)
      if(!cut&&previousHit)afterHit++
    }
    if(!cut&&!hit&&!previousHit){
      afterMiss++
      assert(cost<=25000)
    }
    if(delta>max){
      max=delta
      peak=[previousHit,!!hit,delta-cost,cost]
    }
    previousHit=!!hit
  }
  const r=metrics.report(now/1000)
  assert.deepEqual([r.submit.count,r.hits,slow,afterHit,afterMiss],[1418,1110,56,55,236])
  assert.equal(r.pose,null)
  assert.equal(r.layer,null)
  assert.deepEqual(peak,[true,true,215200,2200])
  assert.equal(Math.round(r.submit.longestMs*1000),217400)
  // Seven adjacent compositor timestamps have their own origin and no frame IDs.
  const compositor=new PlaybackMetrics()
  for(const ns of layerNs)compositor.present(ns/1e6)
  const layer=compositor.report(layerNs.at(-1)/1e6)
  assert.equal(layer.submit.count,0)
  assert.equal(Math.round(layer.layer.longestMs*1e6),233895469)
})

test('second loop wait timings, a duplicate schedules the next source boundary before the next pulse',()=>{
  const waits=JSON.parse(readFileSync(new URL('data/repeated.json',import.meta.url)))
  assert.equal(waits.length,17)
  assert.equal(waits.filter(([wait])=>wait<=2610).length,15)
  for(const [wait,pulse] of waits){
    const host=new Clock(),seen=[]
    const player=createPlayback({host,hz:44,draw:f=>{seen.push(f.row);return {hit:true}}})
    // A synthetic equal-pose run ends at row 4. Delay the second wake to
    // the measured distance from a 60 Hz boundary, keeping one timer live.
    player.play({fps:60,count:150,poseKey:i=>i>0&&i<4?1:i})
    host.wake()
    const boundary=4000/60
    host.wake(boundary-wait/1000)
    assert.deepEqual(seen,[0,1])
    assert(host.timer.at>=boundary-1e-6&&host.timer.at<=boundary+1)
    assert(host.timer.at<host.now()+pulse/1000)
    host.wake()
    assert.deepEqual(seen,[0,1,4])
    player.dispose()
    assert(!host.timer&&!host.raf)
  }
})

test('a synthetic 30 Hz source at 30 Hz samples all 1800 positions without a duplicate request',()=>{
  const host=new Clock(),metrics=new PlaybackMetrics(),rows=[]
  const p=createPlayback({host,hz:30,metrics,draw:f=>rows.push(f.row)})
  p.play({fps:30,count:1800,poseKey:i=>i,loop:false})
  host.advance(60001)
  assert.deepEqual(rows,Array.from({length:1800},(_,i)=>i))
  assert.equal(metrics.report(host.now()).pose.count,rows.length-1)
  assert(!host.timer&&!host.raf)
  p.dispose()
})

test('public FramePacer steps down under load and needs sustained spare opportunities to recover',()=>{
  function simulate(warm){
    const pacer=new FramePacer({rates:[40,30,15],recoveryMs:1800})
    const levels=[pacer.hz]
    for(let now=0;now<=10000;now+=5){
      if(!pacer.ready(now))continue
      const hz=pacer.submit(now<1600?30:5,now,warm)
      if(hz!==levels.at(-1))levels.push(hz)
    }
    return levels
  }
  assert.deepEqual(simulate(false),[40,30,15])
  assert.deepEqual(simulate(true),[40,30,15,30,40])
})

test('synthetic source rates at a 40 Hz target reproduce the continuous source ceiling',()=>{
  const trace=readTrace(new URL('data/continuous.json.gz',import.meta.url))
  const host=new Clock(),metrics=new PlaybackMetrics(trace.samples.length)
  const player=createPlayback({host,hz:trace.targetHz,metrics,draw:()=>({hit:false})})
  const clips=trace.spans.map(({start,end,hz,base})=>({
    fps:hz,count:(end-start)*hz/1e6,durationMs:(end-start)/1000,poseKey:i=>base+i
  }))
  player.play(clips,{repeat:false})
  host.advance(trace.durationUs/1000+1)
  const report=metrics.report(host.now())
  assert.equal(report.pose.count+1,analyze(trace).full.ideal)
  assert.equal(report.submit.count,report.pose.count+1)
  assert.equal(report.layer,null)
  player.dispose()
})
