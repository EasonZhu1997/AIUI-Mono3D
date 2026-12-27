// Offline, fixed-view capture. Keep both clocks in integer microseconds.
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {report as localReport} from '../bench-report.mjs'
import {pathToFileURL} from 'node:url'
import {gunzipSync} from 'node:zlib'
import {samePose} from '../../lib/playback-metrics.js'

const second=1_000_000
const kinds=['miss','hit','held','partial']
const integer=x=>Number.isSafeInteger(x)&&x>=0
const rate=x=>integer(x)&&x>0&&x<=240
const tuple=(x,n)=>Array.isArray(x)&&x.length===n&&x.every(integer)

function check(ok,message){
  if(!ok)throw RangeError(message)
}

export function readData(path,bytes=readFileSync(path)){
  const data=bytes[0]===31&&bytes[1]===139?gunzipSync(bytes,{maxOutputLength:32*1024*1024}):bytes
  return JSON.parse(data.toString('utf8'))
}

export function readTrace(path){return decode(readData(path))}

export function readWindows(path){
  const data=readData(path)
  check(Array.isArray(data)&&data.length,'missing windows')
  return data.map(decode)
}

export function decode({durationUs,wallUs,targetHz,sources,rows,blockSize,blocks,firstUs=0,carried=[]}){
  check(integer(durationUs)&&durationUs>0&&durationUs<=86400*second&&rate(targetHz),'duration or target')
  check(integer(firstUs)&&firstUs<durationUs,'start offset')
  check(wallUs===undefined||integer(wallUs)&&wallUs>0,'wall time')
  check(integer(rows)&&rows>0&&integer(blockSize)&&blockSize>0&&
    Array.isArray(blocks)&&blocks.length===Math.ceil(rows/blockSize),'incomplete capture')
  check(Array.isArray(sources)&&sources.length,'missing sources')
  let start=0,base=0
  const spans=sources.map(pair=>{
    check(tuple(pair,2)&&pair[0]>start&&rate(pair[1]),'source span')
    const [end,hz]=pair
    check(end<=durationUs,'source duration overflow')
    const span={start,end,hz,base}
    base+=(end-start)*hz/second
    check(integer(base),'source span must cover whole positions')
    start=end
    return span
  })
  check(start===durationUs,'source duration mismatch')

  let t=0,step=0,position=-1,span=0,previous
  const samples=[]
  for(const [index,block] of blocks.entries()){
    check(Array.isArray(block)&&block.length===2&&block[0]===index&&Array.isArray(block[1])&&
      block[1].length===Math.min(blockSize,rows-index*blockSize),'invalid block '+index)
    for(const row of block[1]){
      const label='sample '+(samples.length+1)
      check(tuple(row,8),label+' format')
      const [delta,lag,work,advance,key,band,kind,newStep]=row
      t+=delta
      check((previous?delta>0&&delta>=previous.work:t===firstUs)&&lag<=work&&
        Number.isSafeInteger(t+work),label+' clock')
      check(rate(band)&&band<=targetHz&&kind<kinds.length&&newStep<=1&&
        (previous||newStep===1),label+' state')
      while(span+1<spans.length&&spans[span].end<=t)span++
      const {hz,start,base}=spans[span]
      position+=advance
      // Either side of a boundary can round to the recorded microsecond.
      const phase=(t-start)*hz-(position-base)*second
      check(phase>=-hz&&phase<second+hz,label+' source position')
      const changed=!samePose(previous?.key,key)
      check((kind===2)===(advance===0)&&(advance!==0||!changed),label+' inconsistent hold')
      step+=newStep
      previous={t,flush:t+lag,delta,work,advance,key,changed,band,cache:kinds[kind],step,hz}
      samples.push(previous)
    }
  }
  check(Array.isArray(carried),'carried hits')
  let last=0
  for(const entry of carried){
    check(tuple(entry,2)&&entry[0]>last&&[1,2].includes(entry[1])&&
      samples[entry[0]-1]?.cache==='hit','invalid carried hit')
    last=entry[0]
    samples[last-1].distance=entry[1]
  }
  check(!wallUs||wallUs>=samples.at(-1).flush,'wall time before last submission')
  return {durationUs,wallUs,targetHz,spans,samples,steps:step,blocks:blocks.length}
}

function intervals(times){
  const gaps=times.slice(1).map((t,i)=>t-times[i]).sort((a,b)=>a-b)
  const rank=p=>gaps[Math.ceil(gaps.length*p/100)-1]??null
  return {count:gaps.length,p50Us:rank(50),p95Us:rank(95),p99Us:rank(99),maxUs:rank(100),
    over50:gaps.filter(x=>x>50000).length,over100:gaps.filter(x=>x>100000).length}
}

// Exact [t,t+1s) minimum on an integer grid. Share the sweep with the
// nanosecond compositor clock without rounding it to microseconds.
export function timeBuckets(times,end,origin,units){
  const bins=Array(Math.floor((end-origin)/units)).fill(0)
  for(const t of times){
    const i=Math.floor((t-origin)/units)
    if(i>=0&&i<bins.length)bins[i]++
  }
  let left=0,right=0,rolling=null
  for(let i=-1;i<times.length;i++){
    const from=i<0?origin:times[i]+1
    if(from<origin)continue
    if(from+units>end)break
    while(left<times.length&&times[left]<from)left++
    while(right<times.length&&times[right]<from+units)right++
    if(!rolling||right-left<rolling.count)rolling={from,count:right-left}
  }
  return {bins,rolling}
}

export function seconds(times,end,origin=0){
  const {bins,rolling}=timeBuckets(times,end,origin,second)
  function below(limit){
    let total=0,run=0,longest=0,first=null
    for(const [i,n] of bins.entries()){
      if(n>=limit){run=0;continue}
      total++
      if(++run>longest){longest=run;first=i+1-run}
    }
    return {total,longest,first}
  }
  const minimum=bins.length?bins.reduce((a,b)=>Math.min(a,b)):null
  return {full:bins.length,minimum,first:bins.length?bins.indexOf(minimum):null,
    below30:below(30),below40:below(40),rolling:rolling&&{fromUs:rolling.from,count:rolling.count}}
}

function counts(samples){
  const holds=samples.filter(x=>!x.advance).length
  const changes=samples.filter(x=>x.changed).length
  return {submitted:samples.length,changes,holds,equalAfterAdvance:samples.length-holds-changes}
}

const ratePerSecond=(n,us)=>n*second/us
const overlap=(a,b,start,end)=>Math.max(0,Math.min(b,end)-Math.max(a,start))

// A range is assigned by sampling time. Carry the preceding image across
// boundaries. Report the alternate count by return time to expose edge effects.
export function range(trace,fromUs,toUs){
  const {durationUs,samples,spans,targetHz}=trace
  check(integer(fromUs)&&integer(toUs)&&fromUs<toUs&&toUs<=durationUs,'invalid range')
  const group=samples.filter(x=>x.t>=fromUs&&x.t<toUs)
  const stats=counts(group)
  let ideal=0
  for(const s of spans)ideal+=overlap(s.start,s.end,fromUs,toUs)*Math.min(s.hz,targetHz)
  ideal/=second
  const byReturn=samples.filter(x=>x.changed&&x.flush>=fromUs&&x.flush<toUs).length
  const cache={}
  for(const kind of kinds){
    const rows=group.filter(x=>x.cache===kind)
    cache[kind]={count:rows.length,meanWorkUs:rows.length?rows.reduce((n,x)=>n+x.work,0)/rows.length:null}
  }
  return {fromUs,toUs,...stats,ideal,deficit:ideal-stats.changes,byReturn,cache}
}

export function analyze(trace,ranges=[]){
  const {samples,durationUs,steps,blocks,targetHz,wallUs,spans}=trace
  const rows=samples.filter(x=>x.t<durationUs)
  const changed=rows.filter(x=>x.changed).map(x=>x.flush)
  const submitted=rows.map(x=>x.flush)
  const full=range(trace,0,durationUs)
  // Do not charge a late last return to the final second. Also keep the
  // original sample-time fields and capture-wide intervals for comparison.
  const inside=rows.filter(x=>x.flush<durationUs)
  const times=changed.filter(t=>t<durationUs)
  const returned={...counts(inside),changeHz:ratePerSecond(times.length,durationUs),
    firstUs:submitted[0]??null,lateChanges:changed.length-times.length,
    lastOverrunUs:Math.max(0,(submitted.at(-1)??0)-durationUs),
    gaps:intervals(times),bySelection:seconds(rows.filter(x=>x.changed).map(x=>x.t),durationUs)}
  const sources={},bands={}
  let native=0,down=0,up=0
  for(const s of spans){
    const duration=s.end-s.start
    const stats=sources[s.hz]??={durationUs:0,ideal:0,submitted:0,changes:0,holds:0}
    stats.durationUs+=duration
    stats.ideal+=duration*Math.min(targetHz,s.hz)/second
    native+=duration*s.hz/second
  }
  for(const [i,row] of rows.entries()){
    const source=sources[row.hz]
    source.submitted++
    if(row.changed)source.changes++
    if(!row.advance)source.holds++
    const band=bands[row.band]??={durationUs:0,submitted:0,changes:0}
    band.durationUs+=(rows[i+1]?.t??durationUs)-row.t
    band.submitted++
    if(row.changed)band.changes++
    if(i&&rows[i-1].band>row.band)down++
    if(i&&rows[i-1].band<row.band)up++
  }
  const unseen=native-(rows.length-full.holds)
  const skipped=rows.reduce((n,x)=>n+Math.max(0,x.advance-1),0)
  const windows=ranges.map(([a,b])=>range(trace,a,b))
  const disjoint=windows.every((w,i)=>!i||windows[i-1].toUs<=w.fromUs)
  const selectedDeficit=windows.reduce((n,w)=>n+w.deficit,0)
  return {
    capture:{blocks,steps,wallUs,...counts(samples),outside:samples.length-rows.length,
      changeGaps:intervals(samples.filter(x=>x.changed).map(x=>x.flush))},
    targetHz,full,returned,submitHz:ratePerSecond(rows.length,durationUs),changeHz:ratePerSecond(changed.length,durationUs),
    native,unseen,skipped,tail:unseen-skipped,sources,bands,down,up,
    submissionGaps:intervals(submitted),changeGaps:intervals(changed),
    alignedAndRolling:seconds(changed,durationUs),
    ranges:windows,
    shareOfDeficit:disjoint&&full.deficit>0&&windows.length?selectedDeficit/full.deficit:null
  }
}

// A work-only hypothesis for the historical automatic run. This is not
// Mono3D's FramePacer. Disagreement is useful, e.g. when a callback was late.
export function workWindows(samples,rates=[40,30,15]){
  const windows=[]
  let start=0,n=0,work=0,stable=0,level=0
  for(let i=1;i<samples.length;i++){
    const row=samples[i]
    const span=row.t-start
    work+=row.work
    n++
    const before=rates[level],higher=rates[level-1]
    const busy=span>=650000&&work*before>780000*n
    if(!busy&&span<1500000)continue
    const under=!!higher&&work*higher<710000*n
    stable=under&&!busy?stable+span:0
    if(busy&&level+1<rates.length)level++
    if(stable>=1800000){level--;stable=0}
    windows.push({atUs:row.t,n,work,before,after:rates[level],busy,under,
      observedNext:samples[i+1]?.band})
    n=work=0
    start=row.t
  }
  return windows
}

// Early Node 22 resolves the module URL but may keep a symlink in argv.
const entryURL=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(import.meta.main??(entryURL&&(entryURL===import.meta.url||import.meta.resolve(entryURL)===import.meta.url))){
  const usage='npm run trace:analyze -- [--report <new JSON file> <capture label>] [--work] <local capture.json[.gz]> [fromSec toSec] ...'
  if(process.argv[2]==='--help'&&process.argv.length===3){
    console.log(usage+'\nPrints local results. --report adds the input digest, supplied source label and analysis host. --work models one continuous capture.')
    process.exit(0)
  }
  const params=process.argv.slice(2)
  let dest,label
  if(params[0]==='--report'){
    ;[,dest,label]=params.splice(0,3)
    check([dest,label].every(v=>v?.trim()&&!v.startsWith('-')),usage)
  }
  const budget=params[0]==='--work'
  const [file,...args]=params.slice(budget?1:0)
  check(file?.trim()&&!file.startsWith('-')&&args.length%2===0,usage)
  const ranges=[]
  const micros=value=>Math.round(Number(value)*second)
  for(let i=0;i<args.length;i+=2){
    const from=micros(args[i]),to=micros(args[i+1])
    check(args[i].trim()&&integer(from)&&integer(to)&&from<to,usage)
    ranges.push([from,to])
  }
  const bytes=readFileSync(file)
  const data=readData(file,bytes)
  function summarize(record){
    const trace=decode(record)
    const report=analyze(trace,ranges)
    if(budget){
      const windows=workWindows(trace.samples.filter(x=>x.t<trace.durationUs))
      report.workOnly={windows:windows.length,
        disagreements:windows.filter(x=>x.observedNext!=null&&x.after!==x.observedNext).length,
        decisions:windows.filter(x=>x.before!==x.after)}
    }
    return report
  }
  if(Array.isArray(data))check(!ranges.length&&!budget,'analyze seek windows individually')
  const analysis=Array.isArray(data)?data.map(summarize):summarize(data)
  if(dest){
    const archive=localReport('trace-analysis',{label,sha256:createHash('sha256').update(bytes).digest('hex'),analysis})
    writeFileSync(dest,JSON.stringify(archive,null,2)+'\n',{flag:'wx'})
  }
  console.log(JSON.stringify(analysis,null,2))
}
