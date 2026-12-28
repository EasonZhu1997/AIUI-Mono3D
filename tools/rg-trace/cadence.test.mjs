import test from 'node:test'
import assert from 'node:assert/strict'
import {analyzeCadence,shortSeries} from './cadence.mjs'
import {readStalls} from './read-stalls.mjs'
import {createPlaybackTrace} from '../../lib/playback-trace.js'

const schema='mono3d-cadence/1'
const long=(...sessions)=>analyzeCadence({schema,kind:'long',sessions}).sessions
const hour=3600000
const rows=(n,low=0)=>Array.from({length:n},(_,i)=>[i+1,(i+1)*60000,2880,2879,
  i<low?27:47,33.5,i<low?433.8:36,i<low?1:0,2800,1000])

test('short sliding windows stay half-open on a 10 ms grid, missing is distinct from zero',()=>{
  const times=[0,1000,9999,1000000,1999999,2000000]
  const series=shortSeries(times,0,2000000)
  assert.deepEqual([series.worstSliding,series.fromUs,series.count,series.hz],[1,10000,5,2.5])
  const summary=analyzeCadence({schema,kind:'short',fromUs:0,toUs:2000000,submitUs:times,layerUs:[]})
  assert.equal(summary.changes,null)
  assert.equal(summary.layer.hz,0)
  assert.equal(summary.cpuPct,null)
  assert.throws(()=>shortSeries([5000,4999],0,1000000),RangeError)
})

test('synthetic 125-minute run preserves 41 lows, first hour, initial monitor gap and cross-exit point',()=>{
  const minutes=rows(125,41)
  // Move 18 low bins into the second hour. Keep 23 in the first.
  for(let i=23;i<41;i++){
    minutes[60+i][4]=minutes[i][4]
    minutes[60+i][6]=433.8
    minutes[i][4]=45
  }
  const cpu=Array.from({length:118},(_,i)=>[466506+i*60000,466506+(i+1)*60000,
    i===117?60.55:i%2?63.29:64.88,400000,null,34,0])
  const layers=Array.from({length:23},(_,i)=>[765000+i*300000,785000+i*300000,960,47.99,45,33,51])
  const [s]=long({durationMs:7541040,minutes,cpu,layers})
  assert(s.firstHour.page.continuous)
  assert.equal(s.firstHour.page.lowMinutes,23)
  assert.equal(s.firstHour.host.count,52)
  assert(!s.firstHour.host.continuous)
  assert.deepEqual(s.firstHour.host.coverage.missing,[[0,466506]])
  assert(!s.fourHours.page.continuous)
  assert.equal(s.fourHours.page.missing,115)
  const {page,host,layer}=s.whole
  assert.equal(page.lowMinutes,41)
  assert.equal(page.tailMs,41040)
  assert(page.fixedMeasured)
  assert.equal(page.maxGapMs,433.8)
  assert.equal(page.worstFixed.min,27)
  assert.deepEqual([s.hostSamples,host.count,host.crossingExit,host.cpuPct.min,host.cpuPct.max],
    [118,117,1,63.29,64.88])
  assert.equal(host.pssKb,null)
  assert.equal(layer.count,23)
  assert.equal(layer.coverage.ms,460000)
  assert.equal(layer.countHz.median,48)
  assert.equal(layer.intervalHz.median,47.99)
  assert(!layer.continuous)
})

test('missing minutes, missing readings, disconnections and restarts never join into an hour',()=>{
  const cpu=Array.from({length:60},(_,i)=>[i*60000,(i+1)*60000,i===1?null:79,null,null,0,0])
  const a={durationMs:hour/2,minutes:rows(30)}
  const first=rows(60)
  first[3][4]=null
  first.splice(1,1)
  const [s,b,c]=long({durationMs:hour,minutes:first,cpu,disconnects:[[170000,190000]]},a,a)
  assert(!s.firstHour.page.continuous)
  const [unknown]=long({durationMs:hour,minutes:rows(60).map(row=>{row[4]=null;return row})})
  assert(unknown.firstHour.page.continuous)
  assert(!unknown.firstHour.page.fixedMeasured)
  assert(!long({durationMs:20000})[0].whole.page.continuous)
  assert.equal(s.firstHour.page.unmeasuredFixed,1)
  assert.deepEqual(s.whole.host.coverage.missing,[[60000,240000]])
  assert.equal(s.whole.host.disconnected,2)
  assert.equal(s.whole.host.unmeasured,1)
  assert.equal(s.whole.layer.countHz,null)
  assert(!b.firstHour.page.continuous&&!c.firstHour.page.continuous)
  const [clean]=long({durationMs:hour*4,minutes:rows(240),cpu:[[0,hour*4,75,null,null,null,null]]})
  assert(clean.fourHours.page.continuous)
  assert(!clean.fourHours.layer.continuous)
  assert(!clean.fourHours.host.continuous)
  assert.equal(clean.fourHours.host.overlong,1)
  cpu[1][2]=75
  assert(long({durationMs:hour,minutes:rows(60),cpu})[0].firstHour.host.continuous)
  assert.equal(clean.whole.layer.intervalHz,null)
  assert.throws(()=>long({...a,minutes:[...a.minutes,a.minutes[29]]}),RangeError)
  assert.throws(()=>long({...a,cpu:[cpu[0],cpu[0]]}),RangeError)
})

test('host endpoints in page minutes retain the other low bins and count unpaired samples separately',()=>{
  const minutes=rows(7,3)
  minutes[0][1]+=100
  minutes[1][1]+=100
  minutes.splice(4,1)
  const cpu=[
    [0,60040,55,null,500,null,null], // still within the first recorded minute
    [60040,120100,60,null,null,null,null],
    [120100,179200,65,null,520,null,null], // overlaps a disconnection
    [300100,360000,60,null,500,null,null], // start of page minute 6 is unknown
    [360000,435000,25,null,300,null,null]  // crosses exit
  ]
  const [s]=long({durationMs:425000,minutes,cpu,disconnects:[[132000,135000]]})
  const {withPss,ordinary,noPoint,unknownStart}=s.whole.byHostEndpoint
  assert.deepEqual(withPss.indices,[1])
  assert.equal(withPss.lowMinutes,1)
  assert.deepEqual(ordinary.indices,[2])
  assert.equal(ordinary.lowMinutes,1)
  assert.deepEqual(noPoint.indices,[3,4,7])
  assert.equal(noPoint.lowMinutes,1)
  assert.deepEqual(unknownStart.indices,[6])
  assert.equal(s.whole.page.lowMinutes,3)
  assert.deepEqual(s.whole.page.maxGapIndices,[1,2,3])
  assert.deepEqual(s.whole.page.worstFixedIndices,[1,2,3])
})

test('relative spans report overlap without attributing causes or echoing raw data',()=>{
  const slow=[{phase:'wake',startMs:50,endMs:483.8,note:'private'}]
  const samples=[{kind:'pss',startMs:0,endMs:50},{kind:'layer',startMs:200,endMs:500,device:'private'}]
  const [s]=long({durationMs:1000,slow,samples})
  assert.deepEqual(s.slow,[{phase:'wake',startMs:50,endMs:483.8,coincident:['layer']}])
  assert(!JSON.stringify(s).includes('private'))
  assert.throws(()=>long({durationMs:5000,slow:[{...slow[0],phase:'unknown'}]}),RangeError)
})

test('trace decoder counts full fixed minutes, ignores a partial tail and refuses dropped or duplicate blocks',()=>{
  const t=createPlaybackTrace({now:()=>0,originMs:0,seconds:61})
  for(let i=0;i<=3000;i++)t.submit(i*20,i)
  const {slow,perSecond,...header}=t.snapshot()
  header.durationMs=60000
  const data=[
    'private prefix M3D begin',
    'M3D summary '+JSON.stringify(header),
    'M3D seconds '+JSON.stringify([0,perSecond.slice(0,120)]),
    'M3D seconds '+JSON.stringify([60,perSecond.slice(120)])
  ]
  assert.equal(slow.length,0)
  const {sessions}=analyzeCadence(readStalls(data.join('\n')))
  const {page}=sessions[0].whole
  assert.equal(page.minutes,1)
  assert.equal(page.submitsHz.min,50)
  assert.equal(page.worstFixed.min,49)
  assert.equal(page.gapP95Ms,null)
  assert.equal(page.over50,0)
  assert.throws(()=>readStalls([...data,data[3]].join('\n')),RangeError)
  assert.throws(()=>readStalls(data.join('\n').replace('"dropped":0','"dropped":1')),RangeError)
})
