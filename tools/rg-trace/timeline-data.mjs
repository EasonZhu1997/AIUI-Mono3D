// A trace clock is a relative integer microsecond. All ranges are [from,to).
// Assign a call to its start, a return to its own clock, and a gap to its end.
// Nested spans are inclusive. They must never be summed to estimate CPU time.
import {analyze,seconds} from './analyze.mjs'

const second=1e6
const measured=['read','prepare','schedule','sample','draw','raster','copy','write','hook','callback']
const stages=['load',...measured,'late','work','lag']
const unsigned=n=>Number.isSafeInteger(n)&&n>=0
const rate=n=>Number.isFinite(n)&&n>=1&&n<=240
function requireValue(ok,what){
  if(!ok)throw RangeError('Invalid Gym trace '+what)
}

function validate({events,counts,durationUs,targetHz,overflow}){
  requireValue(unsigned(durationUs)&&durationUs>0&&durationUs<=86400*second&&rate(targetHz),'extent')
  requireValue(overflow===false,'overflow')
  requireValue(Array.isArray(events)&&events.length<=100000&&counts,'events')
  const valid=new Set([...measured,'load','selection','input','submit','error','layer','unchanged','character','reuse'])
  const last={},tally={}
  for(const e of events){
    requireValue(e&&valid.has(e.kind),'event kind')
    const {kind,atUs,durationUs:cost}=e
    requireValue(unsigned(atUs)&&atUs<durationUs&&atUs>=(last[kind]??0),'clock')
    last[kind]=atUs
    tally[kind]=(tally[kind]??0)+1
    if(measured.includes(kind)||kind==='load'){
      requireValue(unsigned(cost)&&cost<=durationUs-atUs&&(kind==='load'||typeof e.ok==='boolean'),'span')
    }
    if(kind==='sample')requireValue(rate(e.hz)&&(e.lateUs===null||unsigned(e.lateUs)),'deadline')
    if(kind==='submit')requireValue(unsigned(e.workUs)&&e.workUs<=atUs&&
      (e.changed===null||typeof e.changed==='boolean')&&(e.hit===null||typeof e.hit==='boolean')&&
      (tally.submit>1||e.changed!==true),'submission')
    if(kind==='character')requireValue(typeof e.hit==='boolean','character lookup')
  }
  for(const [name,kind] of Object.entries({draws:'draw',submissions:'submit',errors:'error',unchanged:'unchanged'}))
    requireValue(counts[name]===(tally[kind]??0),'counter '+name)
  requireValue(unsigned(counts.skipped)&&counts.draws+counts.skipped<=(tally.sample??0),'samples')
  requireValue(counts.submissions+counts.unchanged<=counts.draws,'draws')
}

// PlaybackMetrics uses unrounded milliseconds and (t,t+1000] measured
// from first input. Keep its own result apart from the RG time grid.
function playerSummary(raw,totals){
  if(!raw)return null
  const duration=n=>Number.isFinite(n)&&n>=0
  function series(row,expected){
    if(expected===null){
      requireValue(row===null,'missing series')
      return null
    }
    requireValue(row?.count===expected,'playback count')
    const {count,worst1s,worstAtMs,p95GapMs}=row
    requireValue((worst1s===null&&worstAtMs===null||unsigned(worst1s)&&worst1s<=count&&duration(worstAtMs))&&
      (p95GapMs===null||duration(p95GapMs)),'playback timing')
    return {count,worst1s,worstAtMs,p95GapMs}
  }
  const {spanMs,p95DrawMs,overflow}=raw
  requireValue(duration(spanMs)&&(p95DrawMs===null||duration(p95DrawMs))&&typeof overflow==='boolean','playback')
  return {spanMs,p95DrawMs,overflow,submit:series(raw.submit,totals.submitted),
    pose:series(raw.pose,totals.changes),layer:series(raw.layer,totals.layer)}
}

function percentile(values){
  if(!values?.length)return null
  values.sort((a,b)=>a-b)
  return values[Math.ceil(values.length*.95)-1]
}
function add(b,key,value,failed=false){
  const a=b.costs[key]??={values:[],failed:0}
  a.values.push(value)
  if(failed)a.failed++
}

function bucket(fromUs,toUs,gym){
  return {fromUs,toUs,requests:gym?0:null,writes:gym?0:null,draws:gym?0:null,
    errors:gym?0:null,unchanged:gym?0:null,selections:gym?0:null,inputs:gym?0:null,
    submitted:0,returns:0,changes:0,layer:null,late:gym?null:0,deadlines:gym?0:null,missed:null,
    hits:gym?null:0,misses:gym?null:0,held:gym?null:0,partial:gym?null:0,carried:gym?null:0,
    characterHits:null,characterLookups:null,reused:null,workUs:gym?null:0,lagUs:gym?null:0,
    bands:{},costs:{},times:[],gaps:[]}
}

function finish(b){
  const {times,gaps,fromUs,toUs}=b
  delete b.times
  delete b.gaps
  const known=b.changes!==null
  b.p95GapUs=known?percentile(gaps):null
  b.maxGapUs=known?gaps.at(-1)??null:null
  b.worst1s=known&&toUs-fromUs>=second?seconds(times,toUs,fromUs).rolling:null
  b.hitRate=b.hits+b.misses?b.hits/(b.hits+b.misses):null
  for(const stage of stages){
    const series=b.costs[stage]
    if(!series){b.costs[stage]=null;continue}
    const {values,failed}=series,n=values.length
    const totalUs=values.reduce((a,x)=>a+x,0)
    b.costs[stage]={n,failed:measured.includes(stage)?failed:null,
      totalUs,meanUs:totalUs/n,p95Us:percentile(values),maxUs:values.at(-1)}
  }
}

// Aggregate once for the whole capture, its observed sections and the chart.
// No samples, identifiers, source paths or arbitrary user fields are exported.
export function timeline(trace){
  const gym=trace.schema==='mono3d-gym/1'
  if(gym)validate(trace)
  const {durationUs,targetHz}=trace
  const totals=bucket(0,durationUs,gym)
  const historical=gym?null:analyze(trace)
  // The worst rolling window generally spans two chart bins. Collect the
  // exact interval with the same event and gap attribution as the other rows.
  const rolling=historical?historical.alignedAndRolling.rolling:
    trace.events.some(e=>e.kind==='submit'&&e.changed===null)?null:
    seconds(trace.events.filter(e=>e.kind==='submit'&&e.changed).map(e=>e.atUs),durationUs).rolling
  const worstWindow=rolling&&bucket(rolling.fromUs,rolling.fromUs+second,gym)
  const bins=Array.from({length:Math.ceil(durationUs/second)},(_,i)=>({
    second:i,...bucket(i*second,Math.min((i+1)*second,durationUs),gym)
  }))
  const starts=[0]
  if(gym){
    // Include initial startup in the first section. Keep concurrent requests
    // at one clock tick in that same section, with their separate counts.
    let first=true
    for(const e of trace.events)if(e.kind==='selection'){
      if(!first&&e.atUs!==starts.at(-1))starts.push(e.atUs)
      first=false
    }
  }else{
    let step
    for(const row of trace.samples){
      if(row.t>=durationUs)break
      if(step!=null&&step!==row.step)starts.push(row.t)
      step=row.step
    }
  }
  const segments=starts.map((t,i)=>bucket(t,starts[i+1]??durationUs,gym))
  function group(t){
    let left=0,right=starts.length
    while(right-left>1){
      const mid=(left+right)>>1
      if(starts[mid]<=t)left=mid
      else right=mid
    }
    const rows=[totals,segments[left],bins[Math.floor(t/second)]]
    if(worstWindow&&t>=worstWindow.fromUs&&t<worstWindow.toUs)rows.push(worstWindow)
    return rows
  }
  let last
  function returned(t,changed){
    if(t>=durationUs)return
    for(const b of group(t)){
      b.returns++
      if(changed===null)b.changes=null
      if(changed){
        if(b.changes!==null)b.changes++
        b.times.push(t)
        if(last!=null)b.gaps.push(t-last)
      }
    }
    if(changed)last=t
    if(changed===null)last=undefined
  }

  let archive=null,skipped=null
  if(!gym){
    const {full,returned:r,alignedAndRolling,capture}=historical
    archive={selectedChanges:full.changes,lateUs:r.lastOverrunUs,below30:alignedAndRolling.below30,
      outside:capture.outside,ideal:full.ideal}
    for(const row of trace.samples){
      if(row.t>=durationUs)break
      for(const b of group(row.t)){
        b.submitted++
        b.bands[row.band]=(b.bands[row.band]??0)+1
        if(row.cache==='hit')b.hits++
        else if(row.cache==='miss')b.misses++
        else b[row.cache]++
        if(row.distance)b.carried++
        b.workUs+=row.work
        b.lagUs+=row.flush-row.t
        add(b,'work',row.work)
        add(b,'lag',row.flush-row.t)
        if(row.changed&&row.flush>=durationUs)b.late++
      }
      returned(row.flush,row.changed)
    }
  }else{
    skipped=trace.counts.skipped
    for(const e of trace.events){
      const {kind,atUs}=e
      for(const b of group(atUs)){
        if(measured.includes(kind)||kind==='load')add(b,kind,e.durationUs,e.ok===false)
        switch(kind){
          case 'selection':b.selections++;break
          case 'input':b.inputs++;break
          case 'sample':
            b.requests++
            b.bands[e.hz]=(b.bands[e.hz]??0)+1
            if(e.lateUs!=null){
              b.deadlines++
              b.missed=(b.missed??0)+(e.lateUs>0?1:0)
              add(b,'late',e.lateUs)
            }
            break
          case 'draw':b.draws++;break
          case 'write':if(e.ok)b.writes++;break
          case 'unchanged':b.unchanged++;break
          case 'reuse':b.reused=(b.reused??0)+1;break
          case 'error':b.errors++;break
          case 'character':
            b.characterLookups=(b.characterLookups??0)+1
            b.characterHits=(b.characterHits??0)+Number(e.hit)
            break
          case 'layer':b.layer=(b.layer??0)+1;break
          case 'submit':
            b.submitted++
            if(e.hit!=null){
              b.hits=(b.hits??0)+Number(e.hit)
              b.misses=(b.misses??0)+Number(!e.hit)
            }
            add(b,'work',e.workUs)
            b.workUs=(b.workUs??0)+e.workUs
            break
        }
      }
      if(kind==='submit')returned(atUs,e.changed)
    }
  }
  for(const row of [totals,...segments,...bins])finish(row)
  if(worstWindow)finish(worstWindow)
  return {schema:'mono3d-timeline/2',source:gym?'gym':'rg',durationUs,targetHz,
    submitted:totals.submitted,changes:totals.changes,late:totals.late,hits:totals.hits,
    p95GapUs:totals.p95GapUs,worst1s:totals.worst1s,archive,skipped,
    playback:gym?playerSummary(trace.playback,totals):null,totals,worstWindow,segments,bins}
}
