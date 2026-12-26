import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {gunzipSync} from 'node:zlib'
import {PlaybackMetrics} from '../../lib/playback-metrics.js'
import {analyze,decode,range,readTrace,seconds,workWindows} from './analyze.mjs'

const file=name=>new URL('data/'+name+'.json.gz',import.meta.url)
const digest=data=>createHash('sha256').update(data).digest('hex')
const main=readTrace(file('continuous'))
const result=analyze(main,[[690e6,735e6],[1150e6,1260e6]])
const changes=main.samples.filter(x=>x.changed).map(x=>x.flush)

test('continuous first-generation RG page, source ceilings and sample conservation',()=>{
  const {capture,full,submitHz,changeHz,sources,native,skipped,unseen,tail}=result
  assert.deepEqual([capture.blocks,capture.steps,capture.wallUs,capture.outside],[2573,74,1260002000,0])
  assert.deepEqual([full.submitted,full.holds,full.equalAfterAdvance,full.changes],[46299,5305,9,40985])
  assert.deepEqual([submitHz.toFixed(2),changeHz.toFixed(2)],['36.75','32.53'])
  assert.deepEqual([native,skipped,unseen,tail,full.ideal,full.deficit],[49560,8565,8566,1,42360,1375])
  assert.deepEqual([60,32,30].map(hz=>{
    const s=sources[hz]
    return [s.durationUs/1e6,s.changes,s.ideal]
  }),[[360,14329,14400],[480,15087,15360],[420,11569,12600]])
  assert.equal(full.ideal-full.changes,unseen-(native-full.ideal)+full.equalAfterAdvance)
  assert.equal(digest(gunzipSync(readFileSync(file('continuous')))),
    'ecffae87d68b4d068de76ff43e34ff92e05b9b833810cd5981db3f6e7cbc515f')
})

test('sampling windows retain boundary state and the two largest losses',()=>{
  const [a,b]=result.ranges
  assert.deepEqual([a.changes,a.ideal,a.deficit,a.byReturn],[931,1380,449,931])
  assert.deepEqual([b.changes,b.ideal,b.deficit,b.byReturn],[2598,3300,702,2599])
  assert.equal(result.shareOfDeficit,1151/1375)
  assert.equal((result.shareOfDeficit*100).toFixed(2),'83.71')
  assert.deepEqual([a.cache.miss.count,b.cache.miss.count],[754,2501])
  const end=range(main,1244e6,1260e6)
  assert.equal(end.cache.miss.count,240)
  assert.equal(Math.round(end.cache.miss.meanWorkUs),30146)
  assert.equal(end.cache.hit.count,0)
})

test('return-time gaps, nearest ranks and exact rolling minimum preserve all stalls',()=>{
  assert.deepEqual(result.submissionGaps,{count:46298,p50Us:25821,p95Us:44331,p99Us:66538,
    maxUs:269881,over50:1472,over100:1})
  assert.deepEqual(result.changeGaps,{count:40984,p50Us:30013,p95Us:46251,p99Us:66723,
    maxUs:269881,over50:1555,over100:3})
  assert.deepEqual(result.alignedAndRolling,{full:1260,minimum:14,first:722,
    below30:{total:146,longest:32,first:1171},below40:{total:918,longest:720,first:360},
    rolling:{fromUs:721914288,count:13}})
  assert.deepEqual(changes.filter((x,i)=>x-changes[i-1]>100000),[722629490,724494285,727797269])
  const stall=main.samples.find(x=>x.flush===727797269)
  assert.deepEqual([stall.delta,stall.work],[251768,22221])
  // An older origin shifted every bin by 40.816 ms, including a partial tail.
  const shifted=seconds(changes,main.durationUs,40816)
  assert.deepEqual([shifted.full,shifted.below30.total],[1259,87])
  assert.equal(seconds(changes,main.durationUs+40816,40816).below30.total,88)
})

test('PlaybackMetrics seeds the first pose and keeps the layer clock absent',()=>{
  const metrics=new PlaybackMetrics(main.samples.length)
  metrics.input(0)
  for(const s of main.samples){
    const hit=s.cache==='hit'?true:s.cache==='miss'?false:undefined
    metrics.submit(s.flush/1000,s.key,{hit,costMs:s.work/1000})
  }
  const r=metrics.report(main.durationUs/1000)
  assert.equal(r.layer,null)
  assert.equal(r.pose.count+1,result.full.changes)
  assert.equal(r.submit.count,result.full.submitted)
  assert.equal(r.pose.worst1s,result.alignedAndRolling.rolling.count)
  assert.equal(Math.round(r.pose.worstAtMs*1000)+1,result.alignedAndRolling.rolling.fromUs)
  assert.equal(Math.round(r.pose.p95GapMs*1000),result.changeGaps.p95Us)
  assert.deepEqual([r.hits,r.lookups-r.hits,result.full.cache.partial.count],[26334,12920,1740])
  const warming=[[180,182.5],[182.5,185],[185,195]].map(([a,b])=>{
    const {hit,miss,held}=range(main,a*1e6,b*1e6).cache
    return [hit.count,miss.count,held.count]
  })
  assert.deepEqual(warming,[[88,12,0],[94,5,1],[400,0,0]])
})

test('automatic run agrees with a work-only model at every closed window',()=>{
  const windows=workWindows(main.samples)
  assert.equal(windows.length,839)
  assert(windows.every(w=>w.after===w.observedNext))
  // Independent numeric projection of the recorded window table.
  const projected=windows.map(w=>[w.atUs,w.n,w.work,w.before,w.after])
  assert.equal(digest(JSON.stringify(projected)),'cf190b770e305b3be727c32731984592b6ad9b5dc860bf12c41fa478dccea0b5')
  assert.deepEqual([result.down,result.up],[17,15])
  assert.deepEqual([40,30,15].map(hz=>result.bands[hz].durationUs),[979972811,205894654,74132535])
  const slow=windows.filter(w=>w.before===30&&w.after===15)
  assert.deepEqual(slow.map(w=>Math.round(w.work/w.n)),[26185,26450,26036])
  const tail=windows.filter(w=>w.atUs>=1244e6)
  assert.equal(tail.length,11)
  assert(tail.every(w=>!w.under&&w.after===15))
  const matched=main.samples.filter(x=>x.hz===30&&x.band===30)
  assert.deepEqual([matched.length,matched.filter(x=>!x.advance).length],[3824,1])
})

test('earlier run, resample each measured window at its own mean cost',()=>{
  const measured=JSON.parse(gunzipSync(readFileSync(file('early-windows'))))
  // Only aggregates are retained here. Uniform spacing inside a window is synthetic.
  const rows=[{t:0}]
  for(const [span,n,meanTenthsUs] of measured){
    const start=rows.at(-1).t
    for(let i=1;i<=n;i++)rows.push({t:start+Math.round(span*i/n),work:meanTenthsUs/10})
  }
  const windows=workWindows(rows)
  assert.deepEqual(windows.slice(0,2).map(w=>[w.atUs,w.n,w.before,w.after]),
    [[663914,23,40,30],[1315021,20,30,15]])
  const low=windows.slice(2)
  assert.equal(low.length,242)
  assert(low.every(w=>!w.under&&w.after===15))
  assert.equal(Math.round(Math.min(...low.map(w=>w.work/w.n))),31044)
})

test('three independent timed captures keep callbacks outside the fixed interval separate',()=>{
  const run=name=>analyze(readTrace(file(name)),[[120e6,180e6],[0,60e6]])
  const first=run('fixed30'),later=run('fixed30-later'),auto=run('auto-later')
  assert.deepEqual([first,later,auto].map(({capture:c,full:f,ranges:[r]})=>
    [c.blocks,c.submitted,c.changes,c.outside,f.changes,r.submitted,r.changes,r.ideal,r.holds]),[
    [326,5867,5567,2,5565,1800,1500,1800,300],
    [326,5866,5866,1,5865,1800,1800,1800,0],
    [421,7575,7572,2,7570,2400,2400,2400,0]
  ])
  assert.equal(later.capture.changeGaps.over50,56)
  assert.deepEqual([auto.down,auto.up,auto.ranges[1].changes,auto.capture.changeGaps.maxUs],[2,2,2151,94169])
  assert.equal(auto.sources[40].durationUs,60e6)
  assert.equal(later.sources[30].durationUs,60e6)
})

function tiny(){
  return {durationUs:1e6,targetHz:40,sources:[[1e6,30]],rows:4,blockSize:2,blocks:[
    [0,[[0,1000,1500,1,0,40,0,1],[25000,1000,1500,0,0,40,2,0]]],
    [1,[[25000,1000,1500,1,1,40,1,0],[100000,1000,1500,3,1,40,1,0]]]
  ]}
}

test('a normal hold, a changed image and an equal image after a skip are distinct',()=>{
  const input=tiny(),r=analyze(decode(input))
  assert.deepEqual([r.full.holds,r.full.changes,r.full.equalAfterAdvance,r.skipped],[1,2,1,2])
  assert.equal(r.changeGaps.over50,0)
  assert.equal(r.submissionGaps.over100,0)
  assert.equal(range(decode(input),150000,200000).changes,0)
  assert.equal(analyze(decode(input),[[0,1e5],[5e4,2e5]]).shareOfDeficit,null)
  input.blocks[1][1][1][4]=0
  assert.equal(analyze(decode(input)).full.changes,3)
  input.targetHz=60
  assert.equal(analyze(decode(input)).full.ideal,30)
})

test('malformed, incomplete and internally inconsistent records fail closed',()=>{
  for(const mutate of [
    d=>d.blocks.pop(),d=>d.blocks.reverse(),d=>d.blocks[1][0]=0,d=>d.blocks[0][1].pop(),
    d=>d.rows++,d=>d.sources[0][0]--,d=>d.sources[0][1]=60,d=>d.targetHz=0,
    d=>d.blocks[0][1][1][0]=0,d=>d.blocks[0][1][1][4]=1,d=>d.blocks[0][1][0][1]=1600,
    d=>d.blocks[1][1][1][3]++,d=>d.blocks[0][1][0][6]=4,d=>d.blocks[0][1][0][0]=NaN
  ]){
    const d=tiny()
    mutate(d)
    assert.throws(()=>decode(d),RangeError)
  }
  assert.throws(()=>range(main,2,1),RangeError)
  assert.throws(()=>range(main,0,main.durationUs+1),RangeError)
})

test('rolling search agrees with boundary enumeration, including ties and tail silence',()=>{
  for(const times of [[],[0],[0,0,1e6],[1,500000,1e6,1e6+1,1e6+2],[0,1,2,3,4]]){
    const end=2e6+1
    const starts=[0,...times.flatMap(x=>[x,x+1])].filter(x=>x+1e6<=end)
    const expected=Math.min(...starts.map(t=>times.filter(x=>x>=t&&x<t+1e6).length))
    assert.equal(seconds(times,end).rolling.count,expected)
  }
  assert.equal(seconds([],999999).rolling,null)
})

test('guide links, public JSON example and CLI error handling',t=>{
  const dir=mkdtempSync(join(tmpdir(),'mono-trace-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const input=join(dir,'trace.json')
  const cli=fileURLToPath(new URL('analyze.mjs',import.meta.url))
  const run=(...args)=>JSON.parse(execFileSync(process.execPath,[cli,...args],{cwd:dir,stdio:'pipe'}))
  for(const lang of ['','.en','.fr','.ja']){
    const guide=new URL('README'+lang+'.md',import.meta.url)
    const md=readFileSync(guide,'utf8')
    for(const [,link] of md.matchAll(/\]\(([^)]+)\)/g))assert(existsSync(new URL(link,guide)),link)
    if(lang===''||lang==='.en'){
      const example=md.match(/```json\n([\s\S]+?)\n```/)[1]
      writeFileSync(input,example)
      assert.deepEqual(run(input,'0','0.2'),JSON.parse(JSON.stringify(analyze(decode(tiny()),[[0,2e5]]))))
    }
  }
  const report=run('--work',fileURLToPath(file('continuous')),'690','735','1150','1260')
  assert.equal(report.shareOfDeficit,1151/1375)
  assert.deepEqual([report.workOnly.windows,report.workOnly.disagreements],[839,0])
  assert.throws(()=>run(input,'0'))
  assert.throws(()=>run(input,'0','-1'))
  writeFileSync(input,readFileSync(file('continuous')).subarray(0,500))
  assert.throws(()=>run(input))
})
