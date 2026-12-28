// Offline only. All inputs are relative to one uninterrupted page session.
// Never join sessions, infer a present from a submit, or echo source labels.
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

const minute=60000,hour=60*minute
const number=v=>Number.isFinite(v)&&v>=0
const count=v=>Number.isSafeInteger(v)&&v>=0
const optional=(v,test=number)=>v===null||test(v)
const check=ok=>{if(!ok)throw RangeError('Invalid relative cadence data')}
const order=(a,b)=>a-b
function range(series){
  const values=series.filter(number).sort(order)
  if(!values.length)return null
  const n=values.length
  return {count:n,min:values[0],median:(values[(n-1)>>1]+values[n>>1])/2,max:values[n-1]}
}

// RG1 short protocol. Different from both the continuous exact sweep and
// the 60 fixed bins in a long minute. Integer microseconds, half open.
export function shortSeries(times,fromUs,toUs){
  if(times==null)return null
  check(Array.isArray(times)&&count(fromUs)&&count(toUs)&&toUs-fromUs>=1e6&&toUs<=86400e6)
  const t=[],gaps=[]
  let previous=-1
  for(const at of times){
    check(count(at)&&at>=previous)
    previous=at
    if(at<fromUs||at>=toUs)continue
    if(t.length)gaps.push((at-t.at(-1))/1000)
    t.push(at)
  }
  let lo=0,hi=0,worst=Infinity,start
  for(let edge=fromUs;edge+1e6<=toUs;edge+=10000){
    while(lo<t.length&&t[lo]<edge)lo++
    while(hi<t.length&&t[hi]<edge+1e6)hi++
    if(hi-lo<worst){worst=hi-lo;start=edge}
  }
  gaps.sort(order)
  return {count:t.length,hz:t.length*1e6/(toUs-fromUs),worstSliding:worst,fromUs:start,
    p95Ms:gaps[Math.floor((gaps.length-1)*.95)]??null,maxMs:gaps.at(-1)??null,
    over50:gaps.filter(x=>x>50).length}
}

const overlap=(a,b,c,d)=>a<d&&c<b
function intervals(rows){
  let last=-Infinity
  for(const row of rows){
    check(Array.isArray(row)&&row.length>=2&&row.every(v=>v===null||Number.isFinite(v)))
    const [from,to]=row
    check(Number.isFinite(from)&&number(to)&&from<to&&last<=from)
    last=to
  }
}
function coverage(rows,end){
  let ms=0,position=0
  const missing=[]
  for(const [from,to] of rows){
    const left=Math.max(0,from),right=Math.min(to,end)
    if(left>=right)continue
    if(position<left)missing.push([position,left])
    ms+=right-left
    position=right
  }
  if(position<end)missing.push([position,end])
  return {ms,missing}
}
function hostWindow(rows,breaks,end,duration){
  const inside=[],continuous=[]
  let crossingExit=0,crossingWindow=0,disconnected=0,unmeasured=0
  for(const row of rows){
    const [from,to,value]=row
    if(!overlap(0,end,from,to))continue
    if(to>duration){crossingExit++;continue}
    if(breaks.some(([a,b])=>overlap(from,to,a,b))){disconnected++;continue}
    if(value===null){unmeasured++;continue}
    continuous.push(row)
    if(from<0||to>end){crossingWindow++;continue}
    inside.push(row)
  }
  return {inside,stats:{count:inside.length,crossingExit,crossingWindow,disconnected,unmeasured,
    coverage:coverage(continuous,end)}}
}

const phases=new Set(['schedule','displayWait','wake','sample','draw','warm','allocate','copy',
  'upload','flush','callback','submitGap','poseGap','pressure'])
const probes=new Set(['pss','safety','layer','log','disconnect'])
export function alignSpans(slow=[],samples=[]){
  check(Array.isArray(slow)&&Array.isArray(samples))
  const valid=row=>number(row?.startMs)&&number(row.endMs)&&row.endMs>=row.startMs
  for(const row of samples)check(valid(row)&&probes.has(row.kind))
  return slow.map(row=>{
    check(valid(row)&&phases.has(row.phase))
    const {phase,startMs,endMs}=row
    const coincident=samples.filter(s=>overlap(startMs,endMs,s.startMs,s.endMs)).map(s=>s.kind)
    return {phase,startMs,endMs,coincident}
  })
}
function tails(rows){
  const lowIndices=rows.filter(r=>r[4]!==null&&r[4]<40).map(r=>r[0])
  const worstFixed=range(rows.map(r=>r[4]))
  const maxGapMs=range(rows.map(r=>r[6]))?.max??null
  const ties=(i,value)=>value==null?[]:rows.filter(r=>r[i]===value).map(r=>r[0])
  return {worstFixed,unmeasuredFixed:rows.length-(worstFixed?.count??0),
    lowMinutes:lowIndices.length,lowIndices,worstFixedIndices:ties(4,worstFixed?.min),
    maxGapMs,maxGapIndices:ties(6,maxGapMs),
    over50:rows.length&&rows.every(r=>number(r[7]))?rows.reduce((n,r)=>n+r[7],0):null}
}
// The host records an endpoint, not the start of a PSS read. Associate
// only by the page's recorded (previous end, end] minute. Missing rows,
// missing observations and a CPU-only reading are three different cases.
function byHostEndpoint(minutes,points){
  const groups={withPss:[],ordinary:[],noPoint:[],unknownStart:[]}
  let previous=0,j=0
  for(const row of minutes){
    let hasPoint=false,hasPss=false
    while(j<points.length&&points[j][1]<=row[1]){
      hasPoint=true
      if(points[j++][4]!=null)hasPss=true
    }
    const group=row[0]!==previous+1?'unknownStart':hasPss?'withPss':hasPoint?'ordinary':'noPoint'
    groups[group].push(row)
    previous=row[0]
  }
  for(const [key,rows] of Object.entries(groups))
    groups[key]={minutes:rows.length,indices:rows.map(r=>r[0]),...tails(rows)}
  return groups
}
function summarize({durationMs,minutes=[],cpu=[],layers=[],disconnects=[],samples=[],slow=[]}){
  check(number(durationMs)&&durationMs>0&&durationMs<=86400000&&Array.isArray(minutes))
  for(const rows of [cpu,layers,disconnects]){check(Array.isArray(rows));intervals(rows)}
  for(const r of cpu)check(r.length===7&&r.slice(2).every(v=>optional(v)))
  for(const r of layers)check(r.length===7&&optional(r[2],count)&&r.slice(3).every(v=>optional(v)))
  for(const r of disconnects)check(r.length===2)
  let prior=0,last=0
  for(const row of minutes){
    check(Array.isArray(row)&&row.length===10)
    const [index,at,submitted,changed,min,p95,max,over50,hits,bytes]=row
    check(count(index)&&index>prior&&number(at)&&at>last&&at<=durationMs&&index*minute<=at&&
      [submitted,changed,min,over50,hits,bytes].every(v=>optional(v,count))&&
      optional(p95)&&optional(max)&&(p95==null||max==null||p95<=max)&&
      (submitted==null||changed==null||changed<=submitted)&&
      (min==null||changed!=null&&min*60<=changed))
    prior=index
    last=at
  }
  function window(target){
    const end=Math.min(target,durationMs)
    // Historical rows close slightly after their 60th fixed bin. Select
    // nominal page minute indices, not wall-clock monitor points.
    const included=minutes.filter(r=>r[0]<=Math.floor(end/minute))
    const missing=Math.floor(target/minute)-included.length
    const cols=i=>included.map(r=>r[i]).filter(number)
    const rate=i=>range(cols(i).map(n=>n/60))
    const host=hostWindow(cpu,disconnects,end,durationMs)
    const layer=hostWindow(layers,disconnects,end,durationMs)
    const values=(w,i)=>range(w.inside.map(r=>r[i]))
    const full=durationMs>=target
    // Aggregate CPU deltas remain useful even if a minute was missed. A
    // single average over a long gap cannot prove minute-wise coverage.
    const overlong=host.inside.filter(([a,b])=>b-a>=2*minute).length
    const cadenceComplete=!overlong&&host.inside.length>0&&host.inside.length>=Math.floor(end/minute)
    return {targetMs:target,observedMs:end,
      page:{minutes:included.length,missing,tailMs:end%minute,
        continuous:full&&missing===0&&included.length>0,
        fixedMeasured:full&&missing===0&&included.length>0&&included.length===cols(4).length,
        submitsHz:rate(2),changesHz:rate(3),
        ...tails(included),gapP95Ms:range(cols(5)),
        cacheHits:range(cols(8)),cacheBytes:range(cols(9))},
      byHostEndpoint:byHostEndpoint(included,host.inside),
      host:{...host.stats,overlong,cadenceComplete,continuous:full&&cadenceComplete&&!host.stats.coverage.missing.length,
        cpuPct:values(host,2),above80:host.inside.filter(r=>r[2]>80).length,
        rssKb:values(host,3),pssKb:values(host,4),zone0C:values(host,5),thermal:values(host,6)},
      layer:{...layer.stats,continuous:full&&!layer.stats.coverage.missing.length,
        countHz:range(layer.inside.map(([a,b,n])=>n*1000/(b-a))),
        intervalHz:values(layer,3),worstSecond:values(layer,4),gapP95Ms:values(layer,5),maxGapMs:values(layer,6)}}
  }
  return {durationMs,disconnects:disconnects.length,hostSamples:cpu.length,layerSamples:layers.length,
    firstHour:window(hour),fourHours:window(hour*4),
    whole:window(durationMs),slow:alignSpans(slow,samples)}
}
export function analyzeCadence(input){
  check(input?.schema==='mono3d-cadence/1')
  if(input.kind==='short'){
    const {fromUs,toUs,submitUs,poseUs,layerUs,cpuPct=null}=input
    check(count(fromUs)&&count(toUs)&&toUs-fromUs>=1e6&&optional(cpuPct))
    return {kind:'short',stepUs:10000,submits:shortSeries(submitUs,fromUs,toUs),
      changes:shortSeries(poseUs,fromUs,toUs),layer:shortSeries(layerUs,fromUs,toUs),cpuPct}
  }
  check(input.kind==='long'&&Array.isArray(input.sessions)&&input.sessions.length)
  return {kind:'long',sessions:input.sessions.map(summarize)}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    const data=JSON.parse(readFileSync(process.argv[2],'utf8'))
    console.log(JSON.stringify(analyzeCadence(data),null,2))
  }catch{
    console.error('Expected one local mono3d-cadence/1 file with numeric relative times.')
    process.exitCode=1
  }
}
