import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {performanceReport,trend} from './perf-trend.mjs'

const host={format:1,node:'24',platform:'linux',arch:'x64',cpu:'test',release:'1'}
const horse=p95=>({...host,benchmark:'horse-cpu',width:480,height:352,vertices:27458,triangles:53080,
  rows:[{view:'body',sample:'1x1',frames:72,median_ms:1,p95_ms:p95}]})

test('relative trends enforce only strictly over 20%, and only on request',t=>{
  for(const [value,status] of [[110,'ok'],[111,'warn'],[120,'warn'],[121,'fail'],[50,'ok']])
    assert.equal(trend(horse(100),horse(value)).status,status)
  // Decimal milliseconds can be a few floating-point units above an exact boundary.
  assert.equal(trend(horse(1),horse(1.1)).status,'ok')
  assert.equal(trend(horse(1.5),horse(1.8)).status,'warn')
  assert.equal(trend(horse(1.5),horse(1.800001)).status,'fail')
  const dir=mkdtempSync(join(tmpdir(),'mono3d-trend-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  for(const n of [100,120,121])writeFileSync(join(dir,String(n)),
    JSON.stringify({...horse(n),revision:(n===100?'a':'b').repeat(40)}))
  const run=(...args)=>spawnSync(process.execPath,[fileURLToPath(new URL('./perf-trend.mjs',import.meta.url)),
    '100',...args],{cwd:dir,encoding:'utf8'})
  const advisory=run('121')
  assert.equal(advisory.status,0,advisory.stderr)
  assert.equal(JSON.parse(advisory.stdout).status,'fail')
  assert.equal(run('120','--enforce').status,0)
  assert.equal(run('121','--enforce').status,1)
})
test('discard malformed and incomparable workloads instead of reporting a pass',()=>{
  for(const other of [horse(NaN),horse(0),{...horse(1),cpu:'different'},{...horse(1),width:320},
    {...horse(1),rows:[]},{...horse(1),rows:horse(1).rows.concat(horse(1).rows)}])
    assert.throws(()=>trend(horse(1),other))
  const both={cpuMs:3,wallMs:4}
  const reuse=(rgbaDiff=0)=>({...host,benchmark:'eye-reuse',pairs:6,results:[
    {scene:'orbit',verifiedFramesPerMode:384,rgbaDiff,depthDiff:0,on:both,off:both}]})
  assert.equal(trend(reuse(),reuse()).metrics.length,4)
  assert.throws(()=>trend(reuse(),reuse(1)),/RGBA/)
  for(const n of [0,-1,1.5,'72']){
    const empty=horse(1)
    empty.rows[0].frames=n
    assert.throws(()=>trend(empty,empty),/frames/)
    assert.throws(()=>trend({...reuse(),pairs:n},{...reuse(),pairs:n}),/pairs/)
  }
})

const cli=fileURLToPath(new URL('./perf-trend.mjs',import.meta.url))
const archived=fileURLToPath(new URL('../reports/host-1121170',import.meta.url))
const read=file=>JSON.parse(readFileSync(join(archived,file)))
const run=(...args)=>spawnSync(process.execPath,[cli,'--report',...args],{encoding:'utf8'})
const section=(summary,benchmark)=>summary.reports.find(r=>r.benchmark===benchmark)
const point=(report,name)=>report.metrics.find(m=>m.name===name)

function folders(t){
  const head=mkdtempSync(join(tmpdir(),'mono3d trend # ')),base=join(head,'base')
  t.after(()=>rmSync(head,{recursive:true,force:true}))
  mkdirSync(base)
  const write=(dir,file,data)=>writeFileSync(join(dir,file),JSON.stringify(data))
  return {head,base,write}
}

test('archived Node measurements distinguish paired runs, noisy tails and absent experiments',t=>{
  const result=run(archived,'--enforce')
  assert.equal(result.status,0,result.stderr)
  const report=JSON.parse(result.stdout),paired=section(report,'paired-runtime')
  assert.equal(report.partial,true)
  assert.equal(section(report,'horse-cpu').state,'no-baseline')
  assert.equal(section(report,'eye-reuse').state,'not-run')
  assert.equal(section(report,'eye-playback').state,'not-run')
  assert.equal(paired.baseline,read('base-horse.json').revision)
  assert.equal(paired.current,read('horse.json').revision)
  const body=point(paired,'body 1x p95_ms')
  assert.deepEqual([body.before,body.after,body.state],[2.446,2.422,'comparable'])
  assert.match(result.stderr,/body 1x p95_ms.*-0\.98%/)
  const noisy=point(paired,'shoulder 1x p95_ms')
  assert.ok(noisy.changePercent>20)
  assert.equal(noisy.state,'noise')
  assert.equal(noisy.status,null)
  assert.equal(point(paired,'shoulder auto bake p95_ms').state,'insufficient')
  const {base,write}=folders(t)
  write(base,'horse.json',read('base-horse.json'))
  const separate=section(performanceReport(archived,base),'horse-cpu')
  const p95=point(separate,'body 1x1 p95_ms')
  assert.deepEqual([p95.before,p95.after,p95.state],[2.728,2.349,'noise'])
  assert.match(separate.source.sha256,/^[a-f0-9]{64}$/)
  assert.equal(separate.baselineSource.revision,paired.baseline)
})
test('submission rate comes from elapsed wall time, with the opposite direction to gap and draw cost',()=>{
  function wall(count,spanMs,overflow=false){
    const mode={stats:{overflow,spanMs,submit:{count,p95GapMs:25},p95DrawMs:1}}
    return {...host,benchmark:'eye-playback',width:480,height:352,hz:44,sourceHz:60,kernels:{r2:'a',b:'b'},
      wall:{r2:mode,b:mode}}
  }
  const a=wall(220,5000)
  assert.equal(trend(a,wall(110,2500)).status,'ok')
  const m=trend(a,wall(110,5000)).metrics[0]
  assert.deepEqual([m.before,m.after,m.changePercent,m.status],[44,22,-50,'fail'])
  assert.throws(()=>trend(a,wall(220,5000,true)),/Truncated/)
  assert.throws(()=>trend(a,wall(220,0)),/spanMs/)
})

// Hand-built fixtures exercise policy only. Never publish these as timings.
const meta={...host,version:'fixture',at:'2026-01-01T00:00:00Z',revision:'a'.repeat(40)}
function samples(p95){
  const rows=['body','shoulder','head','hoof'].flatMap(view=>['1x1','2x2'].map(sample=>
    ({view,sample,frames:72,median_ms:1,p95_ms:view==='body'&&sample==='1x1'?p95:1})))
  return {...horse(1),...meta,rows,rounds:[1,2,3].map(()=>structuredClone(rows))}
}
const current=data=>({...data,revision:'b'.repeat(40)})
test('a capture with no baseline is explicitly unpaired and cannot satisfy --enforce',t=>{
  const {head,write}=folders(t)
  write(head,'horse.json',current(samples(1)))
  const capture=run(head)
  assert.equal(capture.status,0,capture.stderr)
  const summary=JSON.parse(capture.stdout)
  assert.equal(summary.state,'no-baseline')
  assert.equal(summary.comparison,'not-compared')
  assert.deepEqual(section(summary,'horse-cpu').metrics,[])
  assert.equal(run(head,'--enforce').status,2)
  write(head,'paired.json',{...read('paired.json'),...current(meta),baselineRevision:null})
  assert.equal(performanceReport(head,undefined,true).exitCode,2)
})
test('timestamps, copied reports and zero SHAs cannot manufacture a revision comparison',t=>{
  const {head,base,write}=folders(t)
  const data=samples(1)
  assert.throws(()=>trend(data,structuredClone(data)),/same commit/)
  write(head,'horse.json',data)
  write(base,'horse.json',{...data,at:'2026-02-01T00:00:00Z'})
  const self=performanceReport(head,base)
  assert.equal(self.exitCode,2)
  assert.equal(self.comparison,'not-compared')
  assert.deepEqual(section(self,'horse-cpu').metrics,[])
  const pair=(a,b)=>spawnSync(process.execPath,[cli,join(a,'horse.json'),join(b,'horse.json'),'--enforce'],
    {encoding:'utf8'})
  assert.equal(pair(head,head).status,2)
  assert.equal(pair(head,base).status,2)
  write(base,'horse.json',{...data,revision:null})
  assert.equal(pair(base,head).status,2)
  write(base,'horse.json',{...current(data),profile:'other'})
  assert.equal(pair(base,head).status,2)
  write(head,'horse.json',read('horse.json'))
  const paired=read('paired.json')
  for(const baselineRevision of [paired.revision,'0'.repeat(40)]){
    write(head,'paired.json',{...paired,baselineRevision})
    const report=performanceReport(head)
    assert.equal(report.exitCode,2)
    assert.deepEqual(section(report,'paired-runtime').metrics,[])
  }
  write(head,'paired.json',paired)
  assert.equal(performanceReport(head).comparison,'partial')
})
test('a labelled baseline cannot resolve to the current source directory',()=>{
  const result=spawnSync(process.execPath,['tools/compare-runtime.mjs','.','--json'],{
    cwd:new URL('../',import.meta.url),encoding:'utf8',
    env:{...process.env,BASELINE_SHA:'a'.repeat(40),GITHUB_SHA:'b'.repeat(40)}})
  assert.equal(result.status,1)
  assert.match(result.stderr,/Baseline is the current checkout/)
  assert.equal(result.stdout,'')
})
test('stable repeated reports apply strict boundaries only with explicit enforcement',t=>{
  const {base,head,write}=folders(t)
  write(base,'horse.json',samples(1))
  for(const [n,state,code] of [[1.1,'comparable',0],[1.2,'regression',0],[1.200001,'regression',1]]){
    const data=current(samples(n))
    data.rows.reverse()
    write(head,'horse.json',data)
    const result=run(head,'--base',base,'--enforce')
    assert.equal(result.status,code,result.stderr)
    assert.equal(section(JSON.parse(result.stdout),'horse-cpu').state,state)
  }
  const advisory=run(head,'--base',base)
  assert.equal(advisory.status,0)
  assert.equal(point(section(JSON.parse(advisory.stdout),'horse-cpu'),'body 1x1 p95_ms').status,'warn')
  const noisy=current(samples(2))
  noisy.rounds[2][0].p95_ms=3
  write(head,'horse.json',noisy)
  const report=performanceReport(head,base,true)
  assert.equal(report.exitCode,0)
  assert.equal(section(report,'horse-cpu').state,'noise')
  for(const dir of [head,base]){
    const short=dir===head?current(samples(2)):samples(1)
    short.rounds.splice(1)
    write(dir,'horse.json',short)
  }
  assert.equal(section(performanceReport(head,base,true),'horse-cpu').state,'insufficient')
})

test('empty runs, stale summaries, invalid input, missing sources and mixed archives never pass',t=>{
  const {base,head,write}=folders(t)
  const empty=performanceReport(head)
  assert.equal(empty.state,'not-run')
  assert.equal(empty.exitCode,2)
  writeFileSync(join(head,'horse.json'),'legacy text')
  const bad=run(head)
  assert.equal(bad.status,2)
  assert.equal(JSON.parse(bad.stdout).state,'invalid')
  write(base,'horse.json',samples(1))
  for(const mutate of [
    d=>{d.format=0},d=>{d.revision=null},d=>{d.at='?'},d=>{delete d.node},d=>{d.cpu=' '},
    d=>{d.rows.pop()},d=>{d.rows[0]=d.rows[1]},d=>{d.rounds=[]},d=>{d.rows[0].p95_ms=3},
    d=>{d.rounds[0][0].frames++},d=>{d.rows[0].sample='1x2'},d=>{d.width=240},
    d=>{d.benchmark='eye-reuse'},d=>{d.profile='different'},d=>{d.node='other'}
  ]){
    const data=current(samples(1))
    mutate(data)
    write(head,'horse.json',data)
    const report=performanceReport(head,base)
    assert.equal(report.exitCode,2,String(mutate))
    assert.deepEqual(section(report,'horse-cpu').metrics,[])
  }
  write(head,'horse.json',current(samples(1)))
  write(head,'paired.json',read('paired.json'))
  assert.match(section(performanceReport(head,base),'paired-runtime').reason,/revision|platform/)
  write(head,'horse.json',read('horse.json'))
  assert.match(section(performanceReport(head,base),'paired-runtime').reason,/baselineRevision/)
  write(head,'paired.json',{...read('paired.json'),baselineRevision:null})
  const unlabelled=section(performanceReport(head),'paired-runtime')
  assert.equal(unlabelled.state,'no-baseline')
  assert.deepEqual(unlabelled.metrics,[])
  for(const mutate of [
    d=>{d.results[0].frames--},d=>{d.results[0].warm=0},d=>{d.results[0].meanMsByRound=[]},
    d=>{d.results[0].meanMsByRound[0]=[1]},d=>{d.results[0].depthDiff=1},
    d=>{d.results[0].ms.p95After=null},d=>{d.results[1].label='body 1x'}
  ]){
    const data=read('paired.json')
    mutate(data)
    write(head,'paired.json',data)
    assert.equal(performanceReport(head).exitCode,2,String(mutate))
  }
})

function reuse(){
  const mode={cpuMs:10,wallMs:12,hits:0,misses:384}
  const results=['two clips','three clips','different rows','preheat','orbit'].map(scene=>({
    scene,verifiedFramesPerMode:384,rgbaDiff:0,depthDiff:0,wallDeltaPercent:Array(6).fill(0),
    off:{...mode},on:{...mode}}))
  return {...meta,benchmark:'eye-reuse',pairs:6,results}
}
function playback(){
  const fixed={},pairs={},wall={},kernels={}
  for(const name of ['switch','turn','original']){
    const spanMs=name==='switch'?32000:6000,count=spanMs*44/1000
    fixed[name]={rgbaCompared:count*2,rgbaDiff:0,stats:{overflow:false,spanMs,submit:{count},pose:{count:count-1}}}
    pairs[name]={schedulerVsDirect:{deltas:Array(6).fill(1)},experimentalVsR2:{deltas:Array(6).fill(2)}}
  }
  for(const mode of ['r2','b'])
    wall[mode]={stats:{overflow:false,spanMs:5200,submit:{count:220,p95GapMs:25},p95DrawMs:1}}
  for(const mode of ['misa-eye-v3','r2','b'])kernels[mode]='0'.repeat(64)
  return {...meta,benchmark:'eye-playback',width:480,height:352,hz:44,sourceHz:60,kernels,fixed,pairs,wall}
}
test('reuse and Node timers require matching verified work and remain advisory',t=>{
  const {head,base,write}=folders(t)
  for(const dir of [base,head])mkdirSync(join(dir,'playback'))
  const file='playback/summary.json'
  write(base,'reuse.json',reuse())
  write(base,file,playback())
  const cache=current(reuse()),timers=current(playback())
  cache.results[0].on.wallMs=18
  timers.wall.r2.stats.submit.count=110
  write(head,'reuse.json',cache)
  write(head,file,timers)
  const report=performanceReport(head,base,true)
  assert.equal(report.exitCode,0)
  assert.equal(point(section(report,'eye-reuse'),'two clips on wallMs').state,'regression')
  const rate=point(section(report,'eye-playback'),'r2 Node submits/s')
  assert.deepEqual([rate.changePercent,rate.state,rate.status],[-50,'regression','warn'])
  for(const mutate of [
    d=>{d.results[0].depthDiff=1},d=>{d.results[0].rgbaDiff=1},d=>{d.results[0].off.hits++},
    d=>{delete d.results[0].depthDiff},d=>{d.results[0].wallDeltaPercent=[]},d=>{d.results[0].verifiedFramesPerMode=0}
  ]){
    const data=current(reuse())
    mutate(data)
    write(head,'reuse.json',data)
    assert.equal(performanceReport(head,base).exitCode,2,String(mutate))
  }
  write(head,'reuse.json',cache)
  for(const mutate of [
    d=>{d.fixed.turn.rgbaDiff=1},d=>{d.fixed.turn.stats.submit.count++},d=>{delete d.fixed.original},
    d=>{d.wall.r2.stats.submit.count=0},d=>{d.wall.b.stats.overflow=true},d=>{d.hz=40},
    d=>{d.kernels.r2='1'.repeat(64)},d=>{d.pairs.switch.schedulerVsDirect.deltas=[]},
    d=>{d.wall.b.stats.spanMs=7800},d=>{d.fixed.switch.stats.spanMs--},d=>{d.fixed.turn.stats.pose.count--}
  ]){
    const data=current(playback())
    mutate(data)
    write(head,file,data)
    assert.equal(performanceReport(head,base).exitCode,2,String(mutate))
  }
  timers.wall.b.stats.submit.count=10
  write(head,file,timers)
  const short=section(performanceReport(head,base),'eye-playback')
  assert.equal(point(short,'b Node submits/s').state,'insufficient')
})
