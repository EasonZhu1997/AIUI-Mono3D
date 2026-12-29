import test from 'node:test'
import assert from 'node:assert/strict'
import {createPlayback} from '../lib/playback.js'
import {PlaybackMetrics} from '../lib/playback-metrics.js'
import {RasterCache} from '../lib/raster-cache.js'
import {Clock} from './playback-fixtures.mjs'

// Synthetic 30 Hz motion. Each fifth row revisits a pose. The final clip
// holds one pose across 33 cells before moving again for the last two.
function clip(count,x,offset=0,hold=false){
  return {count,fps:30,loop:false,offsetMs:offset*1000/30,durationMs:(count-offset)*1000/30,
    poseKey(row){
      const step=hold&&row>=19&&row<52?19:row&&row%5===0?row-3:row
      return Int16Array.of(x+step,500-step)
    }}
}

function replay(warmMs,cost=30){
  const host=new Clock(),cache=new RasterCache(),metrics=new PlaybackMetrics()
  const surface={geometry:1,material:1,lighting:1,depthState:1,generation:1,camera:[1],
    width:480,rgba:new Uint32Array(480*352),depth:new Uint32Array(480*352)}
  function paint(frame){
    surface.rgba[0]=0xff000000+frame.poseKey[0]
    surface.depth[0]=frame.poseKey[1]
    return {w:1,h:1}
  }
  const samples=[],attempts=[],hits=[],ends=[],rates=[[0,40]]
  function record({elapsedMs,hz,segment,row,poseKey},submitted){
    const pixels=[surface.rgba[0]-0xff000000,surface.depth[0]]
    samples.push({elapsedMs,hz,segment,row,pose:[...poseKey],pixels,submitted,at:host.now()})
  }
  const player=createPlayback({host,metrics,adaptive:true,hz:40,warmMs,
    draw(frame){
      const result=cache.draw(frame,surface,()=>paint(frame))
      if(result.warmed)hits.push(samples.length)
      // Identical foreground costs in both runs, independent of cache hits.
      host.nowMs+=frame.elapsedMs<1260?cost:2
      return result
    },
    warm(frame){
      const saved=cache.warm(frame,surface,()=>paint(frame))
      attempts.push({next:samples.length,segment:frame.segment,row:frame.row,saved})
      if(saved)host.nowMs++
    },
    onSubmit:frame=>record(frame,true),onHold:frame=>record(frame,false),
    onEnd:f=>ends.push([f.elapsedMs,f.segment,f.row,host.now()])})
  player.play([clip(91,10,1),clip(126,110),clip(54,250,0,true)],{repeat:false})
  while(host.timer&&host.now()<9100){
    host.wake()
    if(player.hz!==rates.at(-1)[1])rates.push([samples.at(-1).elapsedMs,player.hz])
  }
  const stats=player.stats(),raster=cache.stats(),report=metrics.report(host.now())
  assert.equal(stats.errors,0)
  assert.equal(raster.warmFailures,0)
  assert.equal(stats.hits,raster.hits)
  assert.equal(stats.warms,raster.warmQueries)
  for(const {pixels,pose} of samples)assert.deepEqual(pixels,pose)
  assert.equal(stats.state,'ended')
  assert(!host.timer&&!host.raf)
  player.dispose()
  cache.dispose()
  return {samples,attempts,hits,ends,rates,stats,raster,report}
}

const rows=(start,end,step=1)=>Array.from({length:(end-start)/step+1},(_,i)=>start+i*step)

test('30 Hz one-shot keeps source rows, holds and tail through 40 → 30 → 15 → 30 → 40',()=>{
  const {samples,rates,ends,stats,report}=replay(0)
  // Rate decisions use the current sample. The new tier starts on the next wake.
  assert.deepEqual(rates,[[0,40],[641,30],[1307,15],[4400,30],[7407,40]])
  const changes=samples.filter((s,i)=>s.hz!==samples[i-1]?.hz)
  assert.deepEqual(changes.map(s=>[s.elapsedMs,s.hz]),[[0,40],[674,30],[1374,15],[4441,30],[7424,40]])
  const cells=samples.filter((s,i)=>s.row!==samples[i-1]?.row||s.segment!==samples[i-1]?.segment)
  const track=segment=>cells.filter(s=>s.segment===segment).map(s=>s.row)
  assert.deepEqual(track(0),[...rows(1,40),...rows(42,90,2)])
  assert.deepEqual(track(1),[...rows(0,42,2),...rows(43,125)])
  assert.deepEqual(track(2),rows(0,53))
  assert.deepEqual(cells.filter(s=>!s.submitted).map(s=>[s.segment,s.row]),rows(20,51).map(r=>[2,r]))
  assert.equal(samples.length-cells.length,17)
  assert.deepEqual([stats.submissions,stats.skipped,report.pose.count],[192,49,191])
  assert.deepEqual([report.pose.worst1s,report.layer],[0,null])
  assert.deepEqual(ends,[[9000,2,53,9030]])
  assert.equal(stats.elapsedMs,9000)
})

test('adaptive preheating follows the next actual cell across a downshift and a cut',()=>{
  const control=replay(0),{samples,rates,attempts,hits,stats,raster,ends}=replay(4)
  assert.deepEqual(samples,control.samples)
  assert.deepEqual(rates,control.rates)
  assert.deepEqual(ends,control.ends)
  const saved=attempts.filter(a=>a.saved)
  assert.equal(stats.warms,attempts.length)
  assert.equal(raster.warmed,saved.length)
  assert.equal(raster.warmHits,hits.length)
  for(const {next,segment,row} of attempts){
    const source=samples[next-1],actual=samples[next]
    assert(source.hz>=30)
    assert.deepEqual([segment,row],[actual.segment,actual.row],'prediction at '+source.elapsedMs+' ms')
  }
  assert.deepEqual(saved.map(a=>a.next),hits)
  assert(hits.some(i=>samples[i].segment===2&&samples[i].row===0))
  assert.deepEqual([hits.length,raster.hits,control.raster.hits],[19,47,28])
})

test('a speculative millisecond cannot push its own target out of the 30 Hz window',()=>{
  // At 30 Hz the last 20 samples cost 18 * 28.625 + 2 * 2 = 519.25 ms.
  // A 1 ms warm job would exceed the unchanged 520 ms work threshold.
  const control=replay(0,28.625),result=replay(4,28.625)
  assert.deepEqual(result.rates,[[0,40],[641.25,30],[3674.125,40]])
  assert.deepEqual(result.samples,control.samples)
  assert.equal(result.hits.length,30)
})

test('a 30 to 40 Hz recovery with an unchanged deadline keeps its useful warm hit',()=>{
  const {samples,hits,rates}=replay(4,28.5)
  assert.deepEqual(rates,[[0,40],[641,30],[3674.5,40]])
  const i=samples.findIndex((s,i)=>s.hz===40&&samples[i-1]?.hz===30)
  assert.deepEqual([samples[i].segment,samples[i].row],[1,21])
  assert(hits.includes(i))
})
