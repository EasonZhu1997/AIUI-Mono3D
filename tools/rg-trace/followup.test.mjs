import test from 'node:test'
import assert from 'node:assert/strict'
import {analyze,decode,readTrace,readWindows,range,workWindows} from './analyze.mjs'
import {FramePacer} from '../../lib/pacing.js'

const file=name=>new URL('data/'+name+'.json.gz',import.meta.url)
const runs=['continuous','continuous-89','continuous-90','continuous-91'].map(name=>readTrace(file(name)))
const auto=runs.at(-1)
const short=[91,92].map(id=>readWindows(file('seek30-'+id)))
const windows=[[442,466,450,462],[622,650,631,643],[704,744,720,735],[1130,1212,1149,1204]]

test('recovery needs repeated position feedback, excluding expected holds of slower sources',()=>{
  const pacer=()=>new FramePacer({rates:[40,30,15],recoveryMs:1800})
  const mismatches=runs.map(t=>{
    const timing=pacer(),sampled=pacer()
    let different=0,position=-1
    for(const s of t.samples){
      if(timing.hz!==s.band)different++
      assert.equal(sampled.hz,s.band)
      position+=s.advance
      timing.sample(s.t/1000,s.work/1000)
      sampled.sample(s.t/1000,s.work/1000,position,s.hz)
    }
    return different
  })
  assert.deepEqual(mismatches,[0,105,0,0])
  const recovery=runs[1].samples.filter(s=>s.t>28015452&&s.t<=29530941)
  assert.equal(recovery.filter(s=>!s.advance).length,2)
  assert(recovery.every(s=>s.hz===60&&s.band===30))
})

test('four uninterrupted runs, clock origin, source gaps and last return outside the course',()=>{
  const table=runs.map(t=>{
    const {full:f,returned:r,native,skipped,tail,alignedAndRolling:s,changeGaps}=analyze(t)
    assert.equal(t.steps,74)
    assert.equal(t.durationUs,1260e6)
    assert.equal(t.samples[0].t,0)
    assert.equal(f.changes+f.holds+f.equalAfterAdvance,f.submitted)
    assert.equal(f.byReturn,r.changes)
    assert.equal(f.changes,r.changes+r.lateChanges)
    assert.equal(native,f.submitted-f.holds+skipped+tail)
    return [t.blocks,r.firstUs,f.submitted,f.holds,f.equalAfterAdvance,skipped,tail,
      f.changes,r.changes,r.lateChanges,r.lastOverrunUs,r.bySelection.below30.total,
      s.below30.total,s.below30.first,s.below30.longest,r.gaps.over50,changeGaps.over50,r.gaps.over100]
  })
  assert.deepEqual(table,[
    [2573,40013,46299,5305,9,8565,1,40985,40985,0,0,87,146,1171,32,1555,1555,3],
    [2187,38671,39362,21,32,18259,0,39309,39308,1,29474,290,337,721,12,6574,6575,9],
    [2050,38940,36895,1352,25,14017,0,35518,35517,1,6553,453,484,1149,55,8748,8749,19],
    [2357,40918,42415,39,21,15224,0,42355,42354,1,4138,152,157,631,12,4524,4524,5]
  ])
})

test('automatic 91, verified adjacent reuse, closed work windows and independent return buckets',()=>{
  const a=analyze(auto)
  assert.equal(a.returned.changeHz.toFixed(2),'33.61')
  assert.deepEqual(a.alignedAndRolling.rolling,{fromUs:453590253,count:13})
  assert.deepEqual([a.alignedAndRolling.below40.total,a.down,a.up],[773,55,54])
  const w=workWindows(auto.samples)
  assert.equal(w.length,858)
  assert.equal(w.filter(x=>x.after<x.before&&x.busy).length,55)
  assert.equal(w.at(-1).observedNext,undefined)
  assert(w.slice(0,-1).every(x=>x.after===x.observedNext))
  const counts=[1,2].map(d=>auto.samples.filter(x=>x.distance===d).length)
  assert.deepEqual(counts,[1120,146])
  assert.equal(a.full.cache.miss.count,11160)
  assert.deepEqual(windows.map(([,,a,b])=>range(auto,a*1e6,b*1e6).byReturn),[219,197,312,2150])
})

test('seeks retain their own first callback offset, interval history and late tail',()=>{
  assert.deepEqual(short.map(group=>group.map((t,i)=>{
    const [s,e,l,r]=windows[i]
    assert.equal(t.durationUs,(e-s)*1e6)
    assert.equal(t.targetHz,30)
    const a=analyze(t)
    return [t.samples[0].t,a.full.submitted,a.full.holds,a.full.equalAfterAdvance,
      a.returned.changes,a.returned.lastOverrunUs,a.alignedAndRolling.below30.total,
      a.returned.gaps.over50,a.returned.gaps.over100,range(t,(l-s)*1e6,(r-s)*1e6).byReturn]
  })),[
    [[0,720,0,3,717,0,6,19,0,358],[6942,840,0,1,839,0,4,15,0,360],
     [6822,924,2,1,921,0,22,302,1,264],[7347,1402,0,0,1402,0,73,1081,0,825]],
    [[0,640,0,3,637,0,10,74,4,358],[7234,840,1,1,838,0,2,15,0,358],
     [7694,1200,0,2,1198,0,6,46,0,449],[7799,1274,0,0,1273,4825,82,1207,0,825]]
  ])
  assert.deepEqual(short.map(group=>group.reduce((n,t)=>n+analyze(t).returned.changes,0)),[3879,3946])
})

test('work threshold, source deadline, offset deadline and first unselected position are different',()=>{
  for(const [i,group] of short.entries()){
    const t=group[3]
    const tail=range(t,19e6,74e6)
    assert.deepEqual([tail.byReturn,tail.ideal,tail.cache.miss.count],[825,1650,825])
    const rows=t.samples.filter(x=>x.t>=10e6&&x.t<70e6)
    const first=rows.findIndex((x,k)=>k>0&&x.advance>1)
    assert.equal(first,i?18:182)
    assert.equal(rows[first].band,15)
    assert.equal(rows[first].advance,2)
    if(i)continue
    const budget=rows.slice(first-26,first)
    assert.equal(budget.reduce((n,x)=>n+x.work-26000,0),121)
    const late=budget.map((x,k)=>x.flush-10e6-(157+k)*1e6/30)
    assert.equal(late.filter(x=>x>0).length,7)
    assert.equal(Math.round(Math.max(...late)),2916)
    assert(late.every(x=>x<7000))
  }
})

test('reject a carried miss, duplicate reference or forged first offset',()=>{
  const d={durationUs:1e6,rows:1,blockSize:1,targetHz:30,sources:[[1e6,30]],
    blocks:[[0,[[15,100,100,1,1,30,0,1]]]],firstUs:15}
  assert.throws(()=>decode({...d,firstUs:0}),/clock/)
  assert.throws(()=>decode({...d,carried:[[1,1]]}),/carried/)
  d.blocks[0][1][0][6]=1
  assert.throws(()=>decode({...d,carried:[[1,1],[1,2]]}),/carried/)
})
