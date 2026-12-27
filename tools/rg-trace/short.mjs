// Decoder for the 30 s side/turn and boxing/rope short captures.
// Only verified counters, relative times and allow-listed labels leave here.
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {isDeepStrictEqual} from 'node:util'
import {samePose} from '../../lib/playback-metrics.js'
import {gymAssets} from '../../examples/characters/misa-gym/source.mjs'
import {timeBuckets} from './analyze.mjs'

const us=1e6,ns=1e9
const integer=n=>Number.isSafeInteger(n)&&n>=0
const bit=n=>n===0||n===1
const check=(ok,label)=>{if(!ok)throw Error('Invalid RG short '+label)}
const within=(x,start,end)=>start<=x&&x<end
function compare(actual,recorded,label){
  // Do not include either value or any metadata from the input in diagnostics.
  if(typeof actual==='number'){
    check(Number.isFinite(recorded)&&Math.abs(actual-recorded)<1e-7,label)
  }else if(actual&&typeof actual==='object'){
    check(recorded&&typeof recorded==='object'&&(!Array.isArray(actual)||
      Array.isArray(recorded)&&actual.length===recorded.length),label)
    for(const [k,value] of Object.entries(actual))compare(value,recorded[k],label+'.'+k)
  }else check(actual===recorded,label)
}

// The short capture sidecars use floor((n-1)*p). Keep the continuous
// analyzer's distinct nearest-rank convention unchanged.
export function quantiles(values){
  if(!values.length)return null
  const a=values.slice().sort((x,y)=>x-y),n=a.length
  const q=p=>a[Math.floor((n-1)*p/100)]
  return {n,p50:q(50),p95:q(95),p99:q(99),max:a[n-1]}
}

export function eventSeries(times,duration,units){
  const {bins,rolling}=timeBuckets(times,duration*units,0,units)
  const gaps=times.slice(1).map((t,i)=>(t-times[i])/(units/1000))
  const perGap=bins.map(()=>[])
  gaps.forEach((gap,i)=>perGap[Math.floor(times[i+1]/units)].push(gap))
  const over=limit=>gaps.filter(g=>g>limit).length
  return {count:times.length,hz:times.length/duration,per:bins,gap:quantiles(gaps),
    worst1:rolling.count,from:rolling.from/units,minimum:Math.min(...bins),
    over25:over(25),over50:over(50),over100:over(100),
    gap95:perGap.map(g=>quantiles(g)?.p95??null)}
}

function compareSeries({count,hz,per,gap,worst1,from,over25,over50,over100},recorded,label){
  // The published 'at' is the excluded left event, one tick before [from,from+1).
  compare({count,hz,per,gap,worst1,at:from-1/us,over25,over50,over100},recorded,label)
}

function poseTable(page){
  // Use local public assets only. The archive supplies numeric indices.
  const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
  const wasm=bytes=>new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  if(page.mode==='gym'){
    const {files,meta}=gymAssets()
    check(meta.files.motion.sha256===page.original&&meta.files.boxing.sha256===page.boxing,'gym asset hash')
    const {memory}=wasm(files.motion)
    return (row,sport)=>{
      check([1,3].includes(sport)&&row<meta.tracks[sport].frames,'gym pose')
      return new Uint8Array(memory.buffer,meta.tracks[sport].offset+1344*row,1344)
    }
  }
  const name={stock:'misa-eye-v3',r2:'r2',r2zoom:'r2',b:'b'}[page.mode]
  const bytes=readFileSync(new URL('../../examples/characters/misa-eye-v3/'+name+'.wasm',import.meta.url))
  check(sha(bytes)===page.original,'eye asset hash')
  const {memory,pose}=wasm(bytes)
  return row=>{
    check(within(row,900,1050),'eye pose')
    return new Uint8Array(memory.buffer,pose(row),648)
  }
}

export function decodeRows(lines,page,summary,pose){
  const gym=page.mode==='gym',rows=[]
  let ready=0,previous,previousKey
  while(lines[ready]?.[0]==='ready'){
    const r=lines[ready++]
    check(ready<=2&&isDeepStrictEqual(r,lines[0])&&r.length===(gym?4:6)&&integer(r[1])&&
      r[1]===summary.loadMs&&r[2]===page.embedded&&(!gym||r[3]===page.boxing),'ready')
  }
  const finish=lines.at(-1)
  check(ready&&finish?.length===2&&finish[0]==='finish'&&integer(finish[1])&&
    finish[1]===summary.records&&finish[1]>0&&finish[1]<=20_000,'finish')
  for(const block of lines.slice(ready,-1)){
    check(Array.isArray(block)&&block.length===2&&block[0]===rows.length&&rows.length<finish[1]&&
      Array.isArray(block[1])&&block[1].length===11*Math.min(20,finish[1]-rows.length)&&block[1].every(integer),
    'row block')
    for(let i=0;i<block[1].length;i+=11){
      const r=block[1].slice(i,i+11)
      let row
      if(gym){
        const [returned,sport,index,work,readings,tracking,unavailable]=r
        check(bit(tracking)&&bit(unavailable)&&r.slice(8).every(x=>x===0)&&work<=returned,'gym row')
        row={returned,sport,index,work:work/1000,readings,tracking,unavailable}
      }else{
        const [entered,paint,end,returned,,index,,hit,bytes,begin,done]=r
        check(entered<=paint&&paint<=end&&end<=returned&&bit(hit)&&
          (hit?begin===entered&&done===entered:paint<=begin&&begin<=done&&done<=end),'eye clocks')
        row={entered,returned,index,hit,bytes,work:(returned-entered)/1000,afterPaint:(returned-end)/1000,
          raster:hit?null:(done-begin)/1000,upload:hit?null:(end-done)/1000}
      }
      check(!previous||previous.returned<row.returned&&(gym||previous.returned<=row.entered),'clock order')
      const key=pose(row.index,row.sport)
      row.changed=!samePose(previousKey,key)
      row.held=previous?.index===row.index&&previous?.sport===row.sport
      rows.push(row)
      previous=row
      previousKey=key
    }
  }
  check(rows.length===finish[1],'row count')
  return rows
}

export function application(rows,startSec,phase){
  const start=startSec*us,end=start+30*us
  const gym=phase==='boxing'||phase==='rope'
  check(rows[0].returned<start&&rows.at(-1).returned>=end,'capture extent')
  const submitted=rows.filter(r=>within(r.returned,start,end))
  check(submitted.length>0,'empty application window')
  const changed=submitted.filter(r=>r.changed)
  const series=(a,key='returned')=>eventSeries(a.map(r=>r[key]-start),30,us)
  const submit=series(submitted),effective=series(changed)
  const work=quantiles(submitted.map(r=>r.work))
  const sourceHz=phase==='boxing'?48:60,held=submitted.filter(r=>r.held).length
  const bins=submit.per.map(()=>[])
  for(const row of submitted)bins[Math.floor((row.returned-start)/us)].push(row)
  const p95=key=>bins.map(b=>quantiles(b.map(r=>r[key]).filter(Number.isFinite))?.p95??null)
  const result={startSec,sourceHz,submit,effective,held,work,work95:p95('work'),sampled:null,callbacks:null,
    lateReturn:null,carryIn:null,hitRate:null,peak:null,hit:null,miss:null,raster:null,upload:null,
    afterPaint:null,raster95:null,upload95:null,tracking:null,readings:null,unavailable:null}
  if(gym){
    const sport=phase==='boxing'?1:3
    check(submitted.every((r,i)=>r.sport===sport&&(!i||r.readings>=submitted[i-1].readings)),'sport phase')
    const sensor={tracking:submitted.filter(r=>r.tracking).length,
      unavailable:submitted.filter(r=>r.unavailable).length,
      readings:submitted.at(-1).readings-submitted[0].readings}
    return {...result,sport,...sensor}
  }
  const sampledRows=rows.filter(r=>within(r.entered,start,end))
  const sampled=series(sampledRows.filter(r=>r.changed),'entered')
  const hits=submitted.filter(r=>r.hit),misses=submitted.filter(r=>!r.hit)
  const costs={lateReturn:sampledRows.filter(r=>r.returned>=end).length,
    hitRate:hits.length/submitted.length,peak:Math.max(...submitted.map(r=>r.bytes)),
    hit:quantiles(hits.map(r=>r.work)),miss:quantiles(misses.map(r=>r.work)),
    raster:quantiles(misses.map(r=>r.raster)),upload:quantiles(misses.map(r=>r.upload)),
    afterPaint:quantiles(submitted.map(r=>r.afterPaint))}
  return {...result,...costs,sampled,callbacks:series(sampledRows,'entered'),
    carryIn:submitted.filter(r=>r.entered<start).length,
    raster95:p95('raster'),upload95:p95('upload')}
}

export function verifyApplication(app,recorded){
  const {work,held,sourceHz,submit,effective,sampled,sport,tracking,unavailable,readings}=app
  compareSeries(submit,recorded.submit,'submit')
  compareSeries(effective,recorded.effective,'effective')
  compare({work,held,sourceHz,nominalPositions:sourceHz*30,target:1200,deficit40:1200-effective.count},
    recorded,'application')
  if(!sampled)return compare({sport,tracking,unavailable,readings},recorded,'sensor')
  compareSeries(sampled,recorded.sampled,'sampled')
  for(const k of ['lateReturn','hitRate','peak','hit','miss','raster','upload','afterPaint'])
    compare(app[k],recorded[k],k)
}

export function processCPU(samples,scale){
  check(samples.length>=2&&integer(scale)&&scale>0,'CPU samples')
  const intervals=[]
  for(const [i,r] of samples.entries()){
    check(Number.isFinite(r.s)&&integer(r.ticks),'CPU reading')
    if(i===0)continue
    const a=samples[i-1]
    check(r.s>a.s&&r.ticks>=a.ticks,'CPU order')
    intervals.push({from:a.s-samples[0].s,to:r.s-samples[0].s,
      pct:100*(r.ticks-a.ticks)/scale/(r.s-a.s)})
  }
  const duration=intervals.at(-1).to
  return {duration,mean:100*(samples.at(-1).ticks-samples[0].ticks)/scale/duration,
    p95:quantiles(intervals.map(r=>r.pct)).p95,intervals}
}

// The layer clock starts at its first new presentation. Require a sample
// at or past the right edge, but never include it in either rate.
export function layerSeries(stamps,duration){
  check(stamps.every((t,i)=>integer(t)&&t>(stamps[i-1]??0)),'layer timestamp order')
  const times=stamps.map(t=>t-stamps[0]).filter(t=>t<duration*ns)
  check(times.length>=2&&stamps.at(-1)-stamps[0]>=duration*ns,'layer extent')
  const sf=eventSeries(times,duration,ns)
  sf.intervalHz=(times.length-1)*ns/times.at(-1)
  sf.fps=Number(sf.intervalHz.toFixed(3)) // historical sidecar field
  return sf
}

function layer(read,label,duration,saved){
  const recorded=read(label+'.json'),[header,...samples]=read(label+'.jsonl')
  check(header.label===label&&recorded.label===label&&header.seconds===duration&&
    header.scale===100&&(!saved||isDeepStrictEqual(saved,recorded)),'layer identity')
  const cpu=processCPU(samples,header.scale)
  check(samples[0].s===0&&cpu.duration>=duration&&cpu.duration<duration+5,'CPU duration')
  const stamps=[]
  for(const sample of samples){
    check(Array.isArray(sample.add),'layer rows')
    for(const t of sample.add)stamps.push(t)
  }
  const sf=layerSeries(stamps,duration)
  compare({seconds:duration,frames:sf.count,per:sf.per,min1:sf.minimum,fps:sf.fps,
    p95Ms:sf.gap.p95,p99Ms:sf.gap.p99,maxMs:sf.gap.max,over25Ms:sf.over25,
    over50:sf.over50,over100:sf.over100,cpu:cpu.mean,cpuSeconds:cpu.duration,
    cpuRange:{p95:Number(cpu.p95.toFixed(4))}},recorded,'layer')
  return {sf,cpu}
}

function pauseSummary(record){
  check(Array.isArray(record.rows)&&record.rows.length>=2,'pause')
  const cpu=processCPU(record.rows.map(({now,ticks})=>({s:now,ticks})),100)
  const first=record.rows[0]
  check(first.last!=null&&integer(first.count),'pause counters')
  const unchanged=record.rows.every(r=>r.last===first.last&&r.count===first.count)
  compare({unchanged,cpu:cpu.mean,duration:cpu.duration},record,'pause')
  return {unchanged,cpu:cpu.mean,duration:cpu.duration}
}

// Fixed roster from the reviewed SHORT notes. A1 was raw-only. I1 had
// two contaminated windows. Never silently substitute them or omit a run.
const groups=[
  ['A','main','stock',.95],['I','iter','stock',.95],
  ['R','iter','r2',.95],['Z','iter','r2zoom',1.025],['B','iter','b',1.025],
  ['H','main','gym'],['G','iter','gym']
]
export function analyzeShort(read){
  const windows=[]
  for(const [letter,build,mode,zoom] of groups){
    for(const run of 'AI'.includes(letter)?[2,3]:[1,2]){
      const tag=letter+run
      const page=read(tag+'-page.json'),summary=read(tag+'-summary.json')
      check(page.tag===tag&&page.build===build&&page.mode===mode&&page.zoom===zoom&&
        typeof page.embedded==='string'&&isDeepStrictEqual(summary.info,page),tag+' metadata')
      const rows=decodeRows(read(tag+'-trace.jsonl'),page,summary,poseTable(page))
      for(const [side,start] of [['side',10],['turn',52]]){
        const phase=mode==='gym'?(side==='side'?'boxing':'rope'):side
        const ref=summary[phase]
        check(ref?.sf&&(mode==='gym'||ref.tag===tag&&ref.segment===phase),tag+' phase')
        const app=application(rows,start,phase)
        verifyApplication(app,ref)
        windows.push({tag,build,mode,zoom:zoom??null,phase,duration:30,loadMs:summary.loadMs,
          app,...layer(read,tag.toLowerCase()+'-'+side,30,ref.sf)})
      }
    }
  }
  for(const tag of ['spin-1','side-1','side-2','spin-2']){
    windows.push({tag,build:null,mode:'stock',zoom:null,phase:tag.split('-')[0],duration:60,
      app:null,loadMs:null,...layer(read,tag,60)})
  }
  return {windows,pause:pauseSummary(read('pause-p.json'))}
}
