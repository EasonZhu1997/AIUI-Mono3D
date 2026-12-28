// Read the JSON emitted by the existing benchmarks. Never use the target Hz,
// virtual deadlines or reciprocal draw duration as a measured frame rate.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {lstatSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {isDeepStrictEqual,parseArgs} from 'node:util'
import {median} from './bench-report.mjs'
import {checkArchive} from './bench-all.mjs'

const host=['platform','arch','release','cpu','node']
const revision=/^(?!0{40}$)[a-f0-9]{40}$/
const warnAbovePercent=10,failAbovePercent=20
const minSamples=20,maxSpreadPercent=10
const minimum=Object.freeze({horseRounds:3,reusePairs:6,pairedRounds:5,timerMs:5000})
const views=['body','shoulder','head','hoof']
const horseNames=views.flatMap(view=>[view+' 1x1',view+' 2x2'])
const series=[
  ['horse-cpu','horse.json'],
  ['eye-reuse','reuse.json'],
  ['eye-playback','playback/summary.json'],
  ['paired-runtime','paired.json']
]

function positive(n,name){
  assert.ok(Number.isFinite(n)&&n>0,'Invalid '+name)
  return n
}
function count(n,name){
  assert.ok(Number.isSafeInteger(n)&&n>0,'Invalid '+name)
  return n
}
function comparable(ok,name){
  if(!ok)throw Object.assign(Error('Mismatched '+name),{state:'incomparable'})
}
function distinctRevisions(base,head){
  assert.match(base,revision,'Missing or invalid baseline revision')
  assert.match(head,revision,'Missing or invalid current revision')
  comparable(base!==head,'revisions (same commit on both sides)')
}
const matching=(a,b,name)=>comparable(isDeepStrictEqual(a,b),name)
function identical(a,b,fields){
  for(const key of fields){
    assert.ok(a[key]!=null&&a[key]!=='','Missing '+key)
    matching(a[key],b[key],key)
  }
}
function keyed(rows,key){
  assert.ok(Array.isArray(rows)&&rows.length,'Missing benchmark rows')
  const map=new Map()
  for(const row of rows){
    const name=key(row)
    assert.ok(typeof name==='string'&&name.trim()&&!map.has(name),'Missing or duplicate benchmark row '+name)
    map.set(name,row)
  }
  return map
}
// Drop only arithmetic noise (1.1 ms vs 1 ms otherwise reports >10%).
const percent=(before,after)=>Number((100*(after-before)/before).toPrecision(14))
function metric(name,before,after,higherBetter=false){
  positive(before,name);positive(after,name)
  const change=percent(before,after)
  const worse=higherBetter?-change:change
  assert.ok(Number.isFinite(worse),name)
  const status=worse>failAbovePercent?'fail':worse>warnAbovePercent?'warn':'ok'
  return {name,before,after,higherBetter,changePercent:change,status}
}
const horseKey=r=>typeof r.view==='string'&&typeof r.sample==='string'&&r.view&&r.sample&&r.view+' '+r.sample
export function trend(base,head){
  identical(base,head,['format','benchmark',...host])
  assert.equal(base.format,1,'Unknown benchmark format')
  // The arithmetic API also accepts unlabelled, in-memory samples. Archives
  // and both file-based entry points always require commit identities.
  if(base.revision!==undefined||head.revision!==undefined)distinctRevisions(base.revision,head.revision)
  for(const key of ['tier','profile','scale','workload','trace','kernels','width','height','hz','sourceHz'])
    matching(base[key],head[key],key)
  const metrics=[]
  function compare(rows,other,key,check){
    const a=keyed(rows,key),b=keyed(other,key)
    matching([...a.keys()].sort(),[...b.keys()].sort(),'workload')
    for(const [name,x] of a)check(name,x,b.get(name))
  }
  if(base.benchmark==='horse-cpu'){
    identical(base,head,['width','height','vertices','triangles'])
    compare(base.rows,head.rows,horseKey,(name,a,b)=>{
      count(a.frames,'frames')
      identical(a,b,['frames'])
      for(const key of ['median_ms','p95_ms'])metrics.push(metric(name+' '+key,a[key],b[key]))
    })
  }else if(base.benchmark==='eye-reuse'){
    count(base.pairs,'pairs')
    identical(base,head,['pairs'])
    compare(base.results,head.results,r=>r.scene,(name,a,b)=>{
      count(a.verifiedFramesPerMode,'verifiedFramesPerMode')
      identical(a,b,['verifiedFramesPerMode'])
      for(const row of [a,b]){
        assert.equal(row.rgbaDiff,0,name+' RGBA')
        assert.equal(row.depthDiff,0,name+' depth')
      }
      for(const mode of ['off','on'])for(const key of ['cpuMs','wallMs'])
        metrics.push(metric(name+' '+mode+' '+key,a[mode][key],b[mode][key]))
    })
  }else if(base.benchmark==='eye-playback'){
    identical(base,head,['width','height','hz','sourceHz','kernels'])
    for(const mode of ['r2','b']){
      const a=base.wall[mode].stats,b=head.wall[mode].stats
      const rate=s=>{
        assert.equal(s.overflow,false,'Truncated playback metrics')
        return count(s.submit.count,'submit.count')*1000/positive(s.spanMs,'spanMs')
      }
      metrics.push(metric(mode+' Node submits/s',rate(a),rate(b),true),
        metric(mode+' submit p95GapMs',a.submit.p95GapMs,b.submit.p95GapMs),
        metric(mode+' p95DrawMs',a.p95DrawMs,b.p95DrawMs))
    }
  }else throw Error('Unsupported benchmark '+base.benchmark)
  const status=metrics.some(m=>m.status==='fail')?'fail':metrics.some(m=>m.status==='warn')?'warn':'ok'
  return {format:1,benchmark:base.benchmark,baseline:base.revision,current:head.revision,
    warnAbovePercent,failAbovePercent,status,metrics}
}

// Directory mode reads the actual format-1 artifacts. Even a missing baseline
// must not hide malformed current data. Keep the older two-file API separate.
function labels(actual,expected){
  assert.deepEqual([...actual].sort(),[...expected].sort(),'Missing or unknown benchmark scenes')
}
function pixels(row,required=[]){
  for(const key of required)assert.ok(Object.hasOwn(row,key),'Missing '+key)
  for(const key of ['rgbaDiff','depthDiff','unequalFrames','unequalEncodings'])
    if(Object.hasOwn(row,key))matching(row[key],0,key)
}
function spread(values){
  const range=percent(Math.min(...values),Math.max(...values))
  assert.ok(Number.isFinite(range),'Invalid spread')
  return range
}
function times(p50,p95){
  assert.ok(positive(p95,'p95')>=positive(p50,'median'),'p95 below median')
}
function horseEvidence(data){
  for(const key of ['width','height','vertices','triangles'])count(data[key],key)
  assert.ok(Array.isArray(data.rounds)&&data.rounds.length,'Missing horse rounds')
  const rows=keyed(data.rows,horseKey)
  labels(rows.keys(),horseNames)
  const rounds=data.rounds.map(run=>{
    const map=keyed(run,horseKey)
    labels(map.keys(),horseNames)
    return map
  })
  const evidence=new Map()
  for(const [name,row] of rows){
    const frames=count(row.frames,'frames')
    const runs=rounds.map(run=>run.get(name))
    for(const r of [row,...runs]){
      pixels(r)
      matching(r.frames,frames,name+' frames')
      times(r.median_ms,r.p95_ms)
    }
    for(const key of ['median_ms','p95_ms']){
      const values=runs.map(r=>r[key])
      assert.equal(row[key],median(values),name+' '+key+' does not match rounds')
      evidence.set(name+' '+key,{frames,rounds:runs.length,spreadPercent:spread(values),
        insufficient:runs.length<minimum.horseRounds||frames<minSamples})
    }
  }
  return evidence
}
function reuseEvidence(data){
  const rows=keyed(data.results,r=>r.scene),pairs=count(data.pairs,'pairs')
  labels(rows.keys(),['two clips','three clips','different rows','preheat','orbit'])
  const evidence=new Map()
  for(const [name,row] of rows){
    const frames=count(row.verifiedFramesPerMode,'verifiedFramesPerMode')
    pixels(row,['rgbaDiff','depthDiff'])
    const deltas=row.wallDeltaPercent
    assert.ok(Array.isArray(deltas)&&deltas.length===pairs&&deltas.every(n=>Number.isFinite(n)&&n>=-100),
      'Invalid wallDeltaPercent pairs')
    const deltaRangePoints=Number((Math.max(...deltas)-Math.min(...deltas)).toPrecision(14))
    for(const mode of ['off','on']){
      const {hits,misses,cpuMs,wallMs}=row[mode]
      assert.ok([hits,misses].every(n=>Number.isSafeInteger(n)&&n>=0),'Invalid cache counts')
      matching(hits+misses,frames,name+' '+mode+' frames')
      positive(cpuMs,'cpuMs');positive(wallMs,'wallMs')
      // These deltas compare cache on vs off, not revisions. They can flag
      // instability but cannot prove repeatability of each individual cost.
      for(const key of ['cpuMs','wallMs'])evidence.set(name+' '+mode+' '+key,
        {frames,pairs,deltaRangePoints,
          insufficient:pairs<minimum.reusePairs||frames<minSamples,advisoryOnly:true})
    }
  }
  return evidence
}
function playbackEvidence(data){
  for(const key of ['width','height','hz','sourceHz'])count(data[key],key)
  for(const key of ['misa-eye-v3','r2','b'])assert.match(data.kernels[key],/^[a-f0-9]{64}$/,key+' kernel')
  const scenes=['switch','turn','original']
  if(data.trace!==undefined){
    assert.match(data.trace.sha256,/^[a-f0-9]{64}$/,'trace')
    count(data.trace.pulses,'pulses')
    scenes.push('pulseOnly')
  }
  labels(Object.keys(data.fixed),scenes)
  labels(Object.keys(data.pairs),scenes)
  for(const name of scenes){
    const fixed=data.fixed[name],s=fixed.stats
    pixels(fixed,['rgbaDiff'])
    matching(fixed.rgbaCompared,2*count(s.submit.count,'fixed submits'),name+' RGBA count')
    assert.ok(s.overflow===false&&!s.submit.truncated,'Truncated fixed metrics')
    assert.ok(Number.isSafeInteger(s.pose.count)&&s.pose.count>=0&&s.pose.count<s.submit.count,'Invalid pose count')
    positive(s.spanMs,name+' spanMs')
    for(const key of ['schedulerVsDirect','experimentalVsR2']){
      const {deltas}=data.pairs[name][key]
      assert.ok(Array.isArray(deltas)&&deltas.length===6&&deltas.every(Number.isFinite),name+' pairs')
    }
  }
  const evidence=new Map()
  labels(Object.keys(data.wall),['r2','b'])
  for(const mode of ['r2','b']){
    const s=data.wall[mode].stats
    assert.ok(s.overflow===false&&!s.submit.truncated,'Truncated playback metrics')
    const submits=count(s.submit.count,'submit.count'),spanMs=positive(s.spanMs,'spanMs')
    positive(s.submit.p95GapMs,'p95GapMs');positive(s.p95DrawMs,'p95DrawMs')
    // The timer run is a single ~5.2 s observation. Submission count is an
    // outcome, not a workload. Require a full window and 20 measured gaps.
    for(const key of ['Node submits/s','submit p95GapMs','p95DrawMs'])
      evidence.set(mode+' '+key,{submits,spanMs,insufficient:submits<=minSamples||spanMs<minimum.timerMs,advisoryOnly:true})
  }
  return evidence
}
function judge(value,before,after){
  const samples=[before,after]
  const insufficient=samples.some(s=>s.insufficient)
  const noise=samples.some(s=>s.spreadPercent>maxSpreadPercent||s.deltaRangePoints>maxSpreadPercent)
  const state=insufficient?'insufficient':noise?'noise':value.status==='ok'?'comparable':'regression'
  return {...value,state,samples,status:insufficient||noise?null:value.status}
}
function pairedMetrics(data){
  const rows=keyed(data.results,r=>r.label)
  const names=views.flatMap(view=>[view+' 1x',view+' 2x'])
  names.push(...views.slice(0,3).map(v=>v+' auto bake'))
  if(rows.size>names.length)for(const glb of ['monkey-v3/Honey','misa-360/Misa','misa-eye-v3/Misa-eye-v3'])
    names.push(glb+'.glb 1x',glb+'.glb 2x')
  labels(rows.keys(),names)
  const metrics=[]
  for(const [name,row] of rows){
    const {ms,meanMsByRound:runs,rounds,warm,frames}=row
    const bake=name.endsWith(' auto bake'),glb=name.includes('.glb ')
    pixels(row)
    count(frames,'frames');count(rounds,'rounds')
    matching(warm,bake?0:glb?8:12,name+' warmup')
    if(!glb)matching(frames,bake?1:72,name+' frames')
    assert.ok(Array.isArray(runs)&&runs.length===rounds,'Invalid '+name+' rounds')
    for(const pair of runs)assert.ok(Array.isArray(pair)&&pair.length===2&&
      pair.every(n=>Number.isFinite(n)&&n>0),'Invalid '+name+' pair')
    times(ms.before,ms.p95Before);times(ms.after,ms.p95After)
    // Round means are a noise screen, never substituted for the pooled p95.
    const side=i=>({frames,rounds,warm,spreadPercent:spread(runs.map(p=>p[i])),
      insufficient:rounds<minimum.pairedRounds||rounds*frames<minSamples})
    const a=side(0),b=side(1)
    metrics.push(judge(metric(name+' median_ms',ms.before,ms.after),a,b),
      judge(metric(name+' p95_ms',ms.p95Before,ms.p95After),a,b))
  }
  return metrics
}

function source(dir){
  const stat=path=>lstatSync(path,{throwIfNoEntry:false})
  assert.ok(dir&&stat(dir)?.isDirectory(),'Expected an artifact directory')
  if(stat(join(dir,'manifest.json')))checkArchive(dir)
  const playback=stat(join(dir,'playback'))
  assert.ok(!playback||playback.isDirectory(),'Invalid playback directory')
  let environment
  return (benchmark,file)=>{
    const path=join(dir,file),info=stat(path)
    if(!info)return
    assert.ok(info.isFile(),'Expected a regular file')
    const bytes=readFileSync(path),data=JSON.parse(bytes)
    assert.equal(data.format,1,'Expected format 1')
    assert.equal(data.benchmark,benchmark,'Wrong benchmark')
    assert.match(data.revision,revision,'Missing or invalid revision (GITHUB_SHA)')
    assert.ok(typeof data.at==='string'&&Number.isFinite(Date.parse(data.at)),'Invalid timestamp')
    const fields=[...host,'revision','version']
    for(const key of fields)assert.ok(typeof data[key]==='string'&&data[key].trim(),'Invalid '+key)
    const metadata=Object.fromEntries(fields.map(key=>[key,data[key]]))
    if(environment)identical(environment,metadata,fields)
    environment=metadata
    pixels(data)
    return {data,source:{...metadata,at:data.at,sha256:createHash('sha256').update(bytes).digest('hex')}}
  }
}
function compareReports(head,base){
  const {benchmark}=head
  const inspect=benchmark==='horse-cpu'?horseEvidence:benchmark==='eye-reuse'?reuseEvidence:playbackEvidence
  const after=inspect(head)
  if(!base)return []
  const before=inspect(base)
  if(benchmark==='horse-cpu')matching(base.rounds.length,head.rounds.length,'rounds')
  if(benchmark==='eye-playback'){
    for(const name of Object.keys(base.fixed)){
      const a=base.fixed[name].stats,b=head.fixed[name].stats
      matching([a.spanMs,a.submit.count,a.pose.count],[b.spanMs,b.submit.count,b.pose.count],name+' workload')
    }
    for(const mode of ['r2','b']){
      const a=base.wall[mode].stats,b=head.wall[mode].stats
      comparable(spread([a.spanMs,b.spanMs])<=maxSpreadPercent,mode+' spanMs')
    }
  }
  return trend(base,head).metrics.map(m=>judge(m,before.get(m.name),after.get(m.name)))
}

const priority=['invalid','incomparable','regression','noise','insufficient','comparable','no-baseline','not-run']
const stateOf=items=>priority.find(state=>items.some(item=>item.state===state))
function problem(error){
  const reason=error instanceof SyntaxError?'Invalid JSON':error.path?error.code:error.message.split('\n')[0]
  return {state:error.state??'invalid',reason}
}
export function performanceReport(dir,baseDir,enforce=false){
  const reports=[]
  const policy={warnAbovePercent,failAbovePercent,minSamples,minimum,maxSpreadPercent,enforce,
    noise:'Range / min (%) of horse round statistics or paired round means, or range of reuse deltas (points)',
    enforcement:'Only repeated horse or paired-runtime timings above the failure threshold with sufficient, stable samples'}
  try{
    const read=source(dir),baseline=baseDir===undefined?null:source(baseDir)
    let expectedBase
    for(const [benchmark,file] of series){
      const result={benchmark,file,metrics:[]}
      reports.push(result)
      try{
        const current=read(benchmark,file)
        const base=benchmark==='paired-runtime'?undefined:baseline?.(benchmark,file)
        if(base)expectedBase=base.data.revision
        if(!current){result.state='not-run';continue}
        const {data}=current
        result.current=data.revision
        result.source=current.source
        if(benchmark==='paired-runtime'){
          result.baseline=data.baselineRevision
          if(data.baselineRevision!==null){
            distinctRevisions(data.baselineRevision,data.revision)
            if(expectedBase)matching(expectedBase,data.baselineRevision,'paired baselineRevision')
          }
          const metrics=pairedMetrics(data)
          if(data.baselineRevision===null){result.state='no-baseline';continue}
          result.metrics=metrics
        }else{
          result.baseline=base?.data.revision??null
          result.baselineSource=base?.source
          result.metrics=compareReports(data,base?.data)
          if(!base){result.state='no-baseline';continue}
        }
        for(const m of result.metrics)
          if(m.status==='fail'&&(enforce!==true||m.samples.some(s=>s.advisoryOnly)))m.status='warn'
        result.state=stateOf(result.metrics)
      }catch(error){Object.assign(result,problem(error))}
    }
  }catch(error){reports.push(problem(error))}
  const state=stateOf(reports)
  const blocking=reports.some(r=>r.metrics?.some(m=>m.status==='fail'))
  const compared=reports.filter(r=>r.metrics?.length).length
  const partial=compared!==series.length
  const comparison=!compared?'not-compared':partial?'partial':'complete'
  const invalid=['invalid','incomparable','not-run'].includes(state)||(enforce&&!compared)
  return {format:1,benchmark:'performance-trend',policy,state,comparison,partial,
    exitCode:invalid?2:blocking?1:0,reports}
}

// Early Node 22 lacks import.meta.main. argv keeps links that ESM resolves.
const entryURL=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(import.meta.main??(entryURL&&(entryURL===import.meta.url||import.meta.resolve(entryURL)===import.meta.url))){
  const {positionals,values}=parseArgs({allowPositionals:true,options:{
    enforce:{type:'boolean'},report:{type:'string'},base:{type:'string'}}})
  if(values.report!==undefined&&!positionals.length){
    const summary=performanceReport(values.report,values.base,values.enforce)
    console.error('Node performance',summary.comparison,summary.state,values.enforce?'enforced':'advisory',
      '(warn >'+warnAbovePercent+'%, stable failure >'+failAbovePercent+'%)')
    for(const r of summary.reports){
      console.error(r.file??'input',r.state,r.reason??(r.baseline&&r.current?r.baseline+' -> '+r.current:''))
      for(const m of r.metrics??[])console.error(' ',m.name,m.before,'->',m.after,
        (m.changePercent>0?'+':'')+m.changePercent.toFixed(2)+'%',m.state,m.status??'')
    }
    console.log(JSON.stringify(summary,null,2))
    process.exitCode=summary.exitCode
  }else{
    if(positionals.length!==2||values.base!==undefined||values.report!==undefined)
      throw Error('node tools/perf-trend.mjs (BASE.json CURRENT.json | --report DIR [--base DIR]) [--enforce]')
    try{
      const [base,head]=positionals.map(file=>JSON.parse(readFileSync(file,'utf8')))
      distinctRevisions(base.revision,head.revision)
      const summary=trend(base,head)
      console.log(JSON.stringify(summary,null,2))
      if(values.enforce&&summary.status==='fail')process.exitCode=1
    }catch(error){
      const result=problem(error)
      console.error('Node performance not-compared',result.reason)
      console.log(JSON.stringify({...result,comparison:'not-compared',status:null,metrics:[],exitCode:2}))
      process.exitCode=2
    }
  }
}
