import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {sameWindow} from './same-window.mjs'
import {cadence} from './rg1-window.mjs'
import {refreshBudget} from './layer-clock.mjs'

const sample=fileURLToPath(new URL('data/same-window.json',import.meta.url))
const example=JSON.parse(readFileSync(sample,'utf8'))
function run(change){
  const input=structuredClone(example)
  change(input)
  return sameWindow(input)
}

test('cross-edge holds, in-flight work and right-edge returns use the original sequence',()=>{
  const report=sameWindow(example),w=report.common
  assert.equal(report.status,'covered')
  assert.equal(report.presentedPoseChanges,null)
  assert.deepEqual([w.submit.count,w.changes.count,w.layer.count,w.held,w.seed,w.carryIn,w.returnedAfter],
    [6,2,12,4,0,1,1])
  assert.deepEqual([w.submit.hz,w.changes.hz,w.layer.hz],[3,1,6])
  assert.deepEqual([w.changes.fixed.count,w.changes.grid10ms.count],[1,1])
  assert.deepEqual(w.changes.exact,{count:0,fromUs:201001,sameSecond:{submit:2,changes:0,layer:7}})
  assert.deepEqual(w.layer.exact,{count:3,fromUs:600001,sameSecond:{submit:2,changes:1,layer:3}})
  assert.equal(report.page.layer,null)
  assert.equal(report.page.changes.exact.sameSecond.layer,null)
  assert.deepEqual([w.submit.gapsUs.p95,w.submit.gapsUs.max],[405000,595000])
  assert.deepEqual(w.changes.gapsUs.longestPairUs,[201000,1206000])
})

test('2:1 totals cannot identify presented poses or guarantee the same ratio every second',t=>{
  const start=10e6,edgesUs=[start,start+2e6]
  const times=Array.from({length:25},(_,i)=>start+i*83334)
  const layer={evidence:example.layer.evidence,clockErrMs:1,anchorOffsetUs:times.map(()=>0),
    intervalsUs:times.slice(1).map(()=>83334)}
  for(const phase of [4000,23000]){
    // Include a preceding pose and a closing return outside the measured span.
    const rows=Array.from({length:50},(_,i)=>{
      const at=start+phase+(i-1)*41667
      return [i,at-2000,at,i%2]
    })
    const app={rows,expectedRows:50,complete:true}
    function measure(projection){
      const r=sameWindow({schema:example.schema,edgesUs,app,layer:{...layer,...projection}})
      assert.equal(r.status,'covered')
      assert.equal(r.presentedPoseChanges,null)
      const x=r.common
      assert.deepEqual([x.submit.count,x.layer.count,x.submit.hz,x.layer.hz],[48,24,24,12])
      return x
    }
    const precise=measure({presentRelUs:times})
    const rounded=measure({presentRelMs:times.map(v=>Math.round(v/1000))})
    assert.deepEqual([precise.changes.count,precise.held,precise.submit.exact.fromUs],[48,0,start+phase+1])
    assert.deepEqual([precise.layer.grid10ms.count,rounded.layer.exact.count],[12,12])
    assert.deepEqual(precise.layer.exact,{count:11,fromUs:start+1,sameSecond:{submit:24,changes:24,layer:11}})
    // Native durations are stable. Their endpoint labels use each projection.
    assert.deepEqual(precise.layer.gapsUs.longestPairUs,[start,start+83334])
    assert.deepEqual(rounded.layer.gapsUs,{...precise.layer.gapsUs,longestPairUs:[start,start+83000]})
    for(const row of rows)row[3]=Math.floor(row[0]/2)%2
    const held=measure({presentRelUs:times})
    assert.deepEqual([held.changes.count,held.held],[24,24])
    t.diagnostic(JSON.stringify({phaseUs:phase,returns:precise.submit.count,layer:precise.layer.count,
      changes:[precise.changes.count,held.changes.count],worst:precise.layer.exact.sameSecond,
      roundedWorst:rounded.layer.exact.count}))
  }
})

test('a 3.640 ms minimum can be missed after widening the 10 ms grid, without changing the exact minimum',()=>{
  const times=[10891755,11895395]
  const observed=cadence(times,10155000,12e6),expanded=cadence(times,10e6,12e6)
  assert.deepEqual([observed.worstSliding,observed.fromUs,expanded.worstSliding],[0,10895000,1])
  assert.deepEqual(observed.exactSliding,{count:0,fromUs:10891756})
  assert.deepEqual(observed.exactSliding,expanded.exactSliding)
  const regular=Array.from({length:80},(_,i)=>i*25000)
  regular[40]+=5000
  const x=cadence(regular,0,2e6)
  assert.deepEqual([x.hz,x.fixedMin,x.worstSliding,x.exactSliding.count,x.exactSliding.fromUs],[40,40,40,39,1])
  const tied=[990000,1991000,2992000]
  assert.deepEqual(cadence(tied,0,3e6).exactSliding,{count:0,fromUs:990001})
  assert.deepEqual(cadence(tied,1e6,3e6).exactSliding,{count:0,fromUs:1991001})
})

test('the intersection clips both edges, retains a partial tail and includes the last legal rolling start',()=>{
  const clipped=run(x=>x.edgesUs=[105000,2300000])
  assert.equal(clipped.status,'partial')
  assert.deepEqual(clipped.reasons,['head-uncovered','tail-uncovered'])
  assert.deepEqual(clipped.observedUs,{returns:[110000,2200000],layer:[200000,2355000]})
  assert.deepEqual(clipped.page.rangeUs,[110000,2200000])
  assert.equal(clipped.page.seed,1)
  assert.equal(clipped.page.held,4)
  assert.deepEqual(clipped.common.rangeUs,[200000,2200000])
  const w=run(x=>x.edgesUs[1]=1201001).common
  assert.deepEqual([w.fullSeconds,w.tailUs,w.changes.exact.fromUs,w.changes.exact.count],[1,1001,201001,0])
  assert.equal(w.changes.hz,1e6/1001001)
  assert.equal(w.changes.gapsUs,null)
  const short=run(x=>x.edgesUs[1]=1199999)
  assert.equal(short.status,'insufficient')
  assert(short.reasons.includes('no-full-second'))
  for(const key of ['submit','changes','layer']){
    const s=short.common[key]
    assert.deepEqual([s.fixed,s.grid10ms,s.exact],[null,null,null])
  }
})

test('all three earliest minima match exhaustive integer starts around clipped microsecond edges',()=>{
  for(let mask=0;mask<256;mask++){
    const left=100000+(mask%3),right=left+1e6+9
    const t=[0,...Array.from({length:8},(_,i)=>left+i%4+(i<4?0:1e6)).filter((_,i)=>mask>>i&1),right+1]
    const result=run(x=>{
      x.edgesUs=[left,right]
      x.app.rows=t.map((at,i)=>[i,at,at,Math.floor(i/2)%2])
      x.app.expectedRows=t.length
      x.layer={...x.layer,presentRelMs:undefined,presentRelUs:t,anchorOffsetUs:t.map(()=>0),
        intervalsUs:t.slice(1).map((v,i)=>v-t[i]),refreshHz:null}
    })
    for(const key of ['submit','changes','layer']){
      const points=t.filter((v,i)=>v>=left&&v<right&&(key!=='changes'||i%2===0))
      if(!mask){assert.equal(result.common[key],null);continue}
      const values=Array.from({length:10},(_,i)=>points.filter(v=>v>=left+i&&v<left+i+1e6).length)
      const min=Math.min(...values)
      assert.deepEqual([result.common[key].exact.count,result.common[key].exact.fromUs],
        [min,left+values.indexOf(min)])
    }
  }
})

test('measured holds can be zero changes, missing submissions, keys or layer samples cannot',()=>{
  const held=run(x=>x.app.rows.forEach(r=>r[3]=42))
  assert.equal(held.status,'covered')
  assert.equal(held.common.held,6)
  assert.equal(held.common.changes.count,0)
  assert.equal(held.common.changes.exact.count,0)
  assert.equal(held.common.changes.gapsUs,null)
  const unknown=run(x=>x.app.rows[0][3]=null)
  assert.equal(unknown.status,'insufficient')
  assert.equal(unknown.common.changes,null)
  assert.equal(unknown.common.submit.count,6)
  assert.equal(unknown.common.held,null)
  assert.equal(unknown.common.layer.exact.sameSecond.changes,null)
  for(const [change,reason] of [
    [x=>delete x.app,'no-returns'],[x=>x.app.rows=[],'no-returns'],
    [x=>x.app.complete=false,'incomplete-returns'],[x=>x.app.expectedRows++,'incomplete-returns'],
    [x=>delete x.layer,'no-presents'],[x=>x.layer.presentRelMs=[],'no-presents'],
    [x=>x.layer.intervalsUs.pop(),'missing-intervals'],[x=>x.layer.presentRelMs=[200],'no-layer-span'],
    [x=>x.layer.presentRelMs=x.layer.presentRelMs.map(t=>t+3000),'no-layer-overlap'],
    [x=>x.edgesUs=[2200000,3300000],'no-page-overlap']
  ]){
    const r=run(change)
    assert.equal(r.status,'insufficient')
    assert.equal(r.common,null)
    assert(r.reasons.includes(reason),reason)
  }
})

test('a verified anchor step leaves native gaps unchanged, a missing closing anchor cannot explain the jump',()=>{
  const report=sameWindow(example),g=report.common.layer.gapsUs
  assert.deepEqual(report.clock.firstJump,{index:8,deltaUs:5000,anchorStepUs:5000})
  assert.deepEqual([report.clock.jumps,report.clock.explained,report.clock.maxResidualUs],[1,1,334])
  assert.deepEqual([g.n,g.max,g.over50ms,g.over100ms],[11,250000,8,7])
  assert.deepEqual(g.nativeBounds.over50ms,[8,9])
  assert.deepEqual(g.nativeBounds.over100ms,[7,7])
  assert(g.nativeBounds.intervalHz[0]<g.intervalHz)
  assert.equal(g.nativeBounds.intervalHz[1],g.intervalHz)
  assert.equal(report.common.changes.gapsUs.nativeBounds,null)
  assert.equal(report.layerChainGapsUs.n,12)
  assert.equal(g.intervalHz,11e6/1899998)
  const shifted=anchorOffsetUs=>run(x=>Object.assign(x.layer,{presentRelMs:[200,1200,1228],
    intervalsUs:[1000000,33333],anchorOffsetUs}))
  const good=shifted([0,0,-5000]),missing=shifted([0,0])
  assert.equal(good.clock.maxResidualUs,333)
  assert.equal(good.clock.explained,1)
  assert.equal(good.status,'partial')
  assert.equal(missing.status,'insufficient')
  assert.deepEqual(missing.clock.firstUnresolved,{index:2,deltaUs:-5333})
  assert.deepEqual(missing.reasons,['missing-anchor','unresolved-jump'])
  assert.equal(missing.common,null)
  assert.equal(missing.layerChainGapsUs.p50,33333)
  assert.equal(missing.page.submit.count,6)
})

test('clipped native intervals retain strict bounds for both long-gap thresholds without assuming refresh',()=>{
  const w=run(x=>{
    x.edgesUs=[200000,1800000]
    Object.assign(x.layer,{presentRelMs:null,presentRelUs:[0,200000,250000,300001,400001,500002,1800000],
      intervalsUs:[200000,50000,50001,100000,100001,1299998],
      anchorOffsetUs:[0,0,0,0,0,0,0],refreshHz:null})
  }).common
  const g=w.layer.gapsUs
  assert.deepEqual([g.n,g.p95,g.max,g.over50ms,g.over100ms,g.refresh],[4,100000,100001,3,1,null])
  assert.deepEqual(g.nativeBounds.over50ms,[3,4])
  assert.deepEqual(g.nativeBounds.over100ms,[1,2])
})

test('reject inconsistent mapping, cumulative drift and unproven layer ancestry',()=>{
  const drift=run(x=>Object.assign(x.layer,{presentRelMs:[200,701,1202,1703,2204],
    intervalsUs:[500000,500000,500000,500000],anchorOffsetUs:[0,0,0,0,0]}))
  assert.equal(drift.clock.jumps,0)
  assert.equal(drift.clock.firstConflict,2)
  assert.equal(drift.common,null)
  const steps=run(x=>Object.assign(x.layer,{presentRelMs:[200,705,1210,1715,2220],
    intervalsUs:[500000,500000,500000,500000],anchorOffsetUs:[0,5000,10000,15000,20000]}))
  assert.equal(steps.clock.firstConflict,2)
  assert.equal(steps.common,null)
  for(const patch of [{column:1},{sentinelsDropped:false},{strictChain:false},{overlapLost:true},
    {truncatedAtEnd:true},{sameCapture:false},{mapped:false}]){
    const x=run(input=>Object.assign(input.layer.evidence,patch))
    assert.equal(x.status,'insufficient')
    assert.equal(x.common,null)
    if(x.reasons.includes('unverified-layer-chain'))assert.equal(x.layerChainGapsUs,null)
  }
  for(const change of [
    l=>delete l.anchorOffsetUs,l=>l.anchorOffsetUs[7]=null,l=>l.clockErrMs=null,l=>l.clockErrMs=501,
    l=>l.clockErrMs=1,l=>{l.clockErrMs=500;l.anchorOffsetUs.fill(0)}
  ])assert.equal(run(x=>change(x.layer)).common,null)
})

test('the refresh budget isolates the long tail from common double and triple intervals',()=>{
  // Synthetic ordering with the same anonymized interval histogram.
  const gaps=[134,265,335,1,0,1].flatMap((n,i)=>Array(n).fill(Math.floor((i+1)*1e6/60)))
  const {model:m}=refreshBudget(gaps,60)
  assert.deepEqual([gaps.length,m.cycles,m.one,m.two,m.three,m.fourPlus,m.emptyInFourPlus],
    [736,1679,134,265,335,2,8])
  assert.equal(m.fillFourPlusHz,744*60/1679)
  assert.equal(m.keepOnlyTriplesHz,1009*60/1679)
  assert.deepEqual(m.for40Hz,{minSingles:561,maxTriples:279})
  assert.equal(refreshBudget(gaps,null),null)
  assert.equal(refreshBudget([],60),null)
  assert.equal(refreshBudget([50001],60).offGrid,0)
  assert.deepEqual(refreshBudget([50002],60),{hz:60,offGrid:1,model:null})
  assert.equal(refreshBudget([12500,12500,12500,12500],240).model.for40Hz.maxTriples,4)
})

test('reject duplicate, out-of-order, unsafe and mixed-clock data instead of sorting or deduplicating',()=>{
  for(const change of [
    x=>x.schema='other',x=>x.edgesUs.reverse(),x=>x.edgesUs[1]=86400e6+1,
    x=>x.app.rows[1][0]=2,x=>x.app.rows[2]=x.app.rows[1],x=>x.app.rows[2][1]=100000,
    x=>x.app.rows[0][3]='1',x=>x.app.rows[1][2]=199899,x=>x.app.rows[1][1]=null,
    x=>x.app.rows[2]=[2,200000,200000,1],x=>x.layer.presentRelMs[2]=217,
    x=>x.layer.presentRelMs.reverse(),x=>x.layer.presentRelUs=x.layer.presentRelMs,
    x=>x.layer.intervalsUs[0]=0,x=>x.layer.intervalsUs[0]=1.5,x=>x.layer.refreshHz=0,
    x=>x.layer.anchorOffsetUs[0]=NaN,x=>x.layer.presentRelMs[2]=Number.MAX_SAFE_INTEGER
  ])assert.throws(()=>run(change),RangeError)
})

test('CLI distinguishes invalid, incomplete and covered input without echoing labels or paths',t=>{
  const file=fileURLToPath(new URL('same-window.mjs',import.meta.url))
  const dir=mkdtempSync(join(tmpdir(),'window-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const path=join(dir,'private.json')
  const cli=(...args)=>spawnSync(process.execPath,[file,...args],{encoding:'utf8'})
  const ok=cli(sample)
  assert.equal(ok.status,0)
  assert.deepEqual(JSON.parse(ok.stdout),sameWindow(example))
  const table=cli('--table',sample)
  assert.equal(table.status,0)
  assert.match(table.stdout,/common\t200000\t2200000\tchanges\t2\t1\.000\t1\t1\t0\t201001/)
  assert.match(table.stdout,/presentedPoseChanges\tunknown/)
  writeFileSync(path,JSON.stringify({...example,edgesUs:[0,3000000]}))
  const clipped=cli(path)
  assert.equal(clipped.status,2)
  assert.equal(JSON.parse(clipped.stdout).status,'partial')
  writeFileSync(path,JSON.stringify({...example,layer:null,label:'private'}))
  const bad=cli(path)
  assert.equal(bad.status,2)
  assert.equal(JSON.parse(bad.stdout).common,null)
  assert.doesNotMatch(bad.stdout+bad.stderr,/private/)
  writeFileSync(path,'private')
  const invalid=cli(path)
  assert.equal(invalid.status,1)
  assert.doesNotMatch(invalid.stdout+invalid.stderr,/private/)
})

test('all four localized guides provide runnable commands for the same synthetic example',()=>{
  const guide=readFileSync(new URL('SAME-WINDOW.md',import.meta.url),'utf8')
  assert(guide.includes('## English'))
  for(const suffix of ['','.en','.ja','.fr']){
    const text=readFileSync(new URL('README'+suffix+'.md',import.meta.url),'utf8')
    assert(text.includes('(SAME-WINDOW.md'))
    assert(text.includes('node tools/rg-trace/same-window.mjs --table tools/rg-trace/data/same-window.json'))
    assert(text.includes('node --test --test-concurrency=1 tools/rg-trace/same-window.test.mjs'))
  }
})
