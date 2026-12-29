// One uninterrupted capture, relative page times only. All bounds are
// half-open. No device access, raw labels, inferred frame IDs or pass gates.
import {readFileSync,statSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {timeBuckets} from './analyze.mjs'
import {shortSeries} from './cadence.mjs'
import {quantiles} from './short.mjs'
import {checkMapping,refreshBudget} from './layer-clock.mjs'

const us=1e6,day=86400*us,limit=200_000
const check=(ok,code)=>{if(!ok)throw new RangeError('RG window '+code)}
const int=x=>Number.isSafeInteger(x)&&x>=0
const time=x=>int(x)&&x<=day
const range=a=>[a[0],a.at(-1)]
const inside=(t,[a,b])=>a<=t&&t<b
function overlap([a,b],[c,d]){
  const from=Math.max(a,c),to=Math.min(b,d)
  return from<to?[from,to]:null
}

function pageStream(app,reasons){
  const rows=app?.rows
  if(rows==null||Array.isArray(rows)&&!rows.length){reasons.push('no-returns');return null}
  check(Array.isArray(rows)&&rows.length<=limit,'rows')
  if(app.complete!==true||app.expectedRows!==rows.length){reasons.push('incomplete-returns');return null}
  const submits=[],changes=[]
  let previous,known=true
  for(const [i,row] of rows.entries()){
    check(Array.isArray(row)&&row.length===4&&row[0]===i,'row sequence')
    const [,enter,submit,key]=row
    check(time(enter)&&time(submit)&&enter<=submit&&
      (!i||submits[i-1]<=enter&&submits[i-1]<submit),'return order')
    check(key===null||int(key),'pose key')
    if(key===null)known=false
    if(i&&previous!==key)changes.push(submit)
    previous=key
    submits.push(submit)
  }
  if(!known)reasons.push('missing-pose-key')
  if(rows.length<2){reasons.push('no-return-span');return null}
  return {rows,submits,changes:known?changes:null}
}

// Gap endpoints locate a pair in page time. Its duration always comes from
// the original interval chain, even across different mapping anchors.
function gapStats(times,gaps,layer){
  const q=quantiles(gaps)
  if(!q)return null
  const i=gaps.indexOf(q.max),total=gaps.reduce((s,x)=>s+x,0)
  check(time(total),'interval span')
  const intervalHz=q.n*us/total
  const above=t=>gaps.filter(g=>g>t).length
  const over50ms=above(50000),over100ms=above(100000)
  // A gap saved as exactly 50,000 us can be up to 999 ns longer.
  const nativeBounds=layer?{over50ms:[over50ms,above(49999)],over100ms:[over100ms,above(99999)],
    intervalHz:[q.n*1e9/(total*1000+q.n*999),intervalHz]}:null
  return {...q,over50ms,over100ms,longestPairUs:[times[i],times[i+1]],intervalHz,
    nativeBounds,refresh:refreshBudget(gaps,layer?.refreshHz)}
}

function layerStream(layer,out){
  const {presentRelMs:ms,presentRelUs:micro,intervalsUs:gaps,anchorOffsetUs:offsets,
    clockErrMs,refreshHz:hz,evidence:e}=layer??{}
  check(ms==null||micro==null,'ambiguous projection')
  const raw=ms??micro,unit=ms==null?1:1000
  if(raw==null||Array.isArray(raw)&&!raw.length){out.reasons.push('no-presents');return null}
  check(Array.isArray(raw)&&raw.length<=limit,'presents')
  if(raw.length<2){out.reasons.push('no-layer-span');return null}
  if(!Array.isArray(gaps)||gaps.length!==raw.length-1){out.reasons.push('missing-intervals');return null}
  check(hz==null||int(hz)&&hz>0&&hz<=240,'refresh rate')
  const times=[]
  for(const [i,t] of raw.entries()){
    check(int(t)&&time(t*unit)&&(!i||t>raw[i-1]),'present order')
    if(i)check(time(gaps[i-1])&&gaps[i-1]>0,'interval')
    times.push(t*unit)
  }
  if(e?.column!==2||e.sentinelsDropped!==true||e.overlapLost!==false||e.strictChain!==true){
    out.reasons.push('unverified-layer-chain')
    return null
  }
  // Preserve independent measurements for diagnosis even if mapping fails.
  out.layerChainGapsUs=gapStats(times,gaps,layer)
  const before=out.reasons.length
  if(e.truncatedAtEnd!==false)out.reasons.push('layer-tail-unverified')
  if(e.mapped!==true||e.sameCapture!==true)out.reasons.push('unverified-mapping')
  if(!Number.isFinite(clockErrMs)||clockErrMs<0||clockErrMs>500){
    out.reasons.push('missing-or-invalid-clock-error')
    return null
  }
  check(offsets==null||Array.isArray(offsets)&&offsets.length<=raw.length&&
    offsets.every(v=>v===null||Number.isSafeInteger(v)&&Math.abs(v)<=day),'offsets')
  const clock=out.clock=checkMapping(times,gaps,offsets,unit,clockErrMs)
  if(clock.missing)out.reasons.push('missing-anchor')
  if(clock.firstUnresolved)out.reasons.push('unresolved-jump')
  if(clock.firstConflict!=null)out.reasons.push('clock-conflict')
  if(out.reasons.length>before)return null
  return {times,gaps,refreshHz:hz}
}

function series(times,[from,to],layer){
  if(!times)return null
  const {bins,rolling}=timeBuckets(times,to,from,us)
  const min=bins.length?bins.reduce((x,y)=>Math.min(x,y)):null
  const grid=rolling?shortSeries(times,from,to):null
  const first=layer?.times.indexOf(times[0])
  const gaps=layer?layer.gaps.slice(first,first+times.length-1):times.slice(1).map((t,i)=>t-times[i])
  return {count:times.length,hz:times.length*us/(to-from),firstUs:times[0]??null,lastUs:times.at(-1)??null,
    fixed:min==null?null:{count:min,fromUs:from+bins.indexOf(min)*us},
    grid10ms:grid?{count:grid.worstSliding,fromUs:grid.fromUs}:null,
    exact:rolling?{count:rolling.count,fromUs:rolling.from}:null,
    gapsUs:gapStats(times,gaps,layer)}
}

function summarize(app,bounds,layer){
  const [a,b]=bounds,select=times=>times?.filter(t=>inside(t,bounds))
  const returns=select(app.submits),seed=inside(app.submits[0],bounds)?1:0
  const changes=returns.length>seed?select(app.changes):null
  const presents=select(layer?.times)
  const tracks={submit:returns.length?returns:null,changes:changes??null,layer:presents?.length?presents:null}
  const result={rangeUs:bounds,durationUs:b-a,fullSeconds:Math.floor((b-a)/us),tailUs:(b-a)%us,
    seed,held:changes?returns.length-changes.length-seed:null,
    carryIn:app.rows.filter(([,enter,t])=>enter<a&&inside(t,bounds)).length,
    returnedAfter:app.rows.filter(([,enter,t])=>inside(enter,bounds)&&t>=b).length,
    submit:series(tracks.submit,bounds),changes:series(tracks.changes,bounds),
    layer:series(tracks.layer,bounds,layer)}
  // Each minimum can start at a different instant. Show the other two counts
  // at that exact same instant, without pairing individual frames.
  for(const key of Object.keys(tracks)){
    const worst=result[key]?.exact
    if(!worst)continue
    const span=[worst.fromUs,worst.fromUs+us]
    worst.sameSecond={}
    for(const [name,times] of Object.entries(tracks))
      worst.sameSecond[name]=times?.filter(t=>inside(t,span)).length??null
  }
  return result
}

export function sameWindow(input){
  check(input?.schema==='mono3d-same-window/1','schema')
  const {edgesUs}=input
  check(Array.isArray(edgesUs)&&edgesUs.length===2&&edgesUs.every(time)&&edgesUs[0]<edgesUs[1],'edges')
  const reasons=[]
  const out={schema:'mono3d-same-window-report/1',edgesUs,status:'insufficient',reasons,
    page:null,clock:null,layerChainGapsUs:null,common:null,presentedPoseChanges:null}
  const app=pageStream(input.app,reasons),layer=layerStream(input.layer,out)
  out.observedUs={returns:app?range(app.submits):null,layer:layer?range(layer.times):null}
  if(!app)return out
  // The last return and last present witness coverage. Neither extends
  // observation beyond its timestamp, even if a planned end is available.
  const page=overlap(edgesUs,range(app.submits))
  if(!page){reasons.push('no-page-overlap');return out}
  out.page=summarize(app,page)
  if(!layer)return out
  const common=overlap(page,range(layer.times))
  if(!common){reasons.push('no-layer-overlap');return out}
  const x=out.common=summarize(app,common,layer)
  if(!x.fullSeconds)reasons.push('no-full-second')
  if(!x.submit||!x.layer)reasons.push('empty-common-stream')
  if(!x.changes)reasons.push('no-pose-comparison')
  const usable=!reasons.length
  if(common[0]>edgesUs[0])reasons.push('head-uncovered')
  if(common[1]<edgesUs[1])reasons.push('tail-uncovered')
  if(usable)out.status=reasons.length?'partial':'covered'
  return out
}

function table(out){
  const lines=[['status',out.status,...out.reasons],['requestedUs',...out.edgesUs],
    ['scope','fromUs','toUs','stream','count','Hz','fixed','10ms','exact','firstWorstUs',
      'p95Us','maxUs','>50ms','>100ms']]
  for(const scope of ['page','common']){
    const w=out[scope]
    if(!w)continue
    for(const name of scope==='page'?['submit','changes']:['submit','changes','layer']){
      const s=w[name],g=s?.gapsUs
      lines.push([scope,...w.rangeUs,name,s?.count,s?.hz.toFixed(3),s?.fixed?.count,s?.grid10ms?.count,
        s?.exact?.count,s?.exact?.fromUs,g?.p95,g?.max,g?.over50ms,g?.over100ms])
    }
  }
  const c=out.clock
  if(c)lines.push(['clock','unitUs',c.unitUs,'jumps',c.jumps,'explained',c.explained,'missing',c.missing])
  const layer=out.common?.layer?.gapsUs,model=layer?.refresh?.model
  if(layer)lines.push(['native bounds','>50ms',...layer.nativeBounds.over50ms,'>100ms',...layer.nativeBounds.over100ms])
  if(model)lines.push(['cycles','1',model.one,'2',model.two,'3',model.three,'4+',model.fourPlus,
    'empty in 4+',model.emptyInFourPlus])
  lines.push(['presentedPoseChanges','unknown'])
  return lines.map(row=>row.map(x=>x??'-').join('\t')).join('\n')
}

const entry=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(import.meta.main??(entry&&(entry===import.meta.url||import.meta.resolve(entry)===import.meta.url))){
  const usage='node tools/rg-trace/same-window.mjs [--table] <local.json>'
  try{
    const compact=process.argv[2]==='--table'
    const [file,...more]=process.argv.slice(compact?3:2)
    if(!compact&&file==='--help'&&!more.length){
      console.log(usage+'\nUse one relative mono3d-same-window/1 capture. See tools/rg-trace/SAME-WINDOW.md.')
    }else{
      check(file&&!file.startsWith('-')&&!more.length,'usage')
      const info=statSync(file)
      check(info.isFile()&&info.size<=16*1024*1024,'size')
      const result=sameWindow(JSON.parse(readFileSync(file,'utf8')))
      console.log(compact?table(result):JSON.stringify(result,null,2))
      if(result.status!=='covered')process.exitCode=2
    }
  }catch(error){
    console.error(error instanceof RangeError&&error.message.startsWith('RG window ')?error.message:usage)
    process.exitCode=1
  }
}
