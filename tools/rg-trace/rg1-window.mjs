// Offline short Eye M3RG1 records only. No transport, original log or identity fields in the result.
import {readFileSync,writeFileSync,statSync,realpathSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {dirname,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {shortSeries} from './cadence.mjs'
import {timeBuckets} from './analyze.mjs'
import {quantiles} from './short.mjs'

const us=1e6,turn=42*us,end=84*us
const int=n=>Number.isSafeInteger(n)&&n>=0
const valid=n=>Number.isFinite(n)&&n>=0
const sha=data=>createHash('sha256').update(data).digest('hex')
const check=(ok,code)=>{if(!ok)throw new RangeError('RG1 '+code)}
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const known=/^(R248CORE[567]|R2CORE[567]|R248|R2|STOCK48|STOCK|BMASK)([BC])([1-9][0-9]*)(T?)$/
const plan=[[10000,40000],[52000,82000]]
const phases=['side','turn']
const fit=(t,a,b)=>t>=a&&t<b
const round=n=>Number(n.toFixed(2))
const read=path=>{
  const f=statSync(path)
  check(f.isFile()&&f.size<=4*1024*1024,'file size')
  return readFileSync(path)
}

// Require the independently supplied manifest digest. A scene profile alone
// does not distinguish the 44 Hz and 48 Hz variants of R2.
export function identity(manifest,pin,tag){
  const data=read(manifest),parts=known.exec(tag)
  check(sha(data)===pin&&parts,'binding')
  const m=JSON.parse(data),p=m.pages[tag],[,id,arm,seq,t]=parts
  const scene=m.scenes[id],input=scene?.[arm]?.input
  const alias=id.startsWith('STOCK')?'stock':id==='BMASK'?'b':'r2'
  const profile=(alias==='b'?'bmask':alias)+'-84',hz=id.endsWith('48')||id.startsWith('R248CORE')?48:44
  if(/CORE[67]$/.test(id))check(!t&&(arm==='B'?seq==='1'||seq==='4':seq==='2'||seq==='3'),'binding')
  check(m.tagPrefix==='M3RG1_'&&m.debugOnly===true&&m.limit===131072&&
    equal(m.columns,['frameUs','beforeDrawUs','afterDrawUs','submitUs','elapsedUs','pose','yawE4','hit']),'protocol')
  check(p?.id===id&&p.tag===tag&&p.variant===arm&&p.seq===+seq&&int(p.seq)&&p.trace===!!t&&
    p.file===arm+'/'+tag+'.ink'&&(p.profile??profile)===profile&&scene?.profile===p.profile,'page')
  check(scene.actor&&scene.seconds===84&&!scene.long&&scene.prepareSeconds===0&&scene.yaw===90&&
    scene.turnAt===42&&scene.degPerSec===24&&scene.zoom===(hz===44?1.025:.95)&&equal(scene.windowsSeconds,[[10,40],[52,82]]),'scene')
  check(/^[a-f0-9]{40}$/.test(m[arm]?.commit)&&/^[a-f0-9]{64}$/.test(input?.module)&&
    input?.hz===hz&&input.sourceHz===60&&input.frames===150&&input.action==='Jog'&&
    input.profile===alias&&scene.B.clockPoseYaw===scene.C.clockPoseYaw,'frequency')
  const page=read(join(dirname(manifest),p.file)),text=page.toString(),label='M3RG1_'+tag+' '
  check(page.length===p.size&&p.size<=131072&&p.sha256===sha(page)&&text.split(label).length===2&&
    sha(text.replace(label,'M3RG1_TAG '))===p.normalized,'page bytes')
  const file=alias==='stock'?'misa-eye-v3':alias
  const binary=readFileSync(new URL('../../examples/characters/misa-eye-v3/'+file+'.wasm',import.meta.url))
  check(sha(binary)===input.original,'asset')
  const {pose,memory}=new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
  const keys=Array.from({length:150},(_,i)=>Buffer.from(memory.buffer,pose(900+i),648))
  check(sha(Buffer.concat(keys))===input.motion&&new Set(keys.map(sha)).size===150,'pose table')
  return {tag,hz,zoom:scene.zoom,trace:p.trace,profile,manifest:pin,page:p.sha256,commit:m[arm].commit,
    module:input.module,motion:input.motion,syntheticEpochMs:m.syntheticEpochMs}
}

export function decodeCapture(text,binding){
  const {tag,trace}=binding,rows=[],messages=[]
  // A saved page stream represents a single accepted sequence of returns.
  // Do not silently deduplicate rows from a second dump or another session.
  for(const line of text.trim().split(/\r?\n/)){
    const split=line.match(/^M3RG1_([A-Z0-9]+) (\[.*\])\s*$/)
    check(split&&split[1]===tag,'foreign or untagged line')
    const m=JSON.parse(split[2])
    check(Array.isArray(m),'packet')
    messages.push(m)
  }
  check(equal(messages[0],['ready',84,+trace,1]),'ready')
  const start=messages[1],side=messages[2],rotate=messages[3],finish=messages.at(-1)
  check(start?.length===3&&start[0]==='start'&&valid(start[1])&&int(start[2]),'start')
  for(const [i,m] of [side,rotate].entries())
    check(m?.length===4&&m[0]==='seg'&&m[1]===i&&m[2]===phases[i]&&int(m[3]),'segment')
  const markers=[side[3]-start[2],rotate[3]-start[2]]
  check(fit(markers[0],0,42000)&&fit(markers[1],42000,84000),'segment range')
  check(finish?.length===4&&finish[0]==='finish'&&int(finish[1])&&finish[1]>0&&finish[1]<=8192&&
    finish[2]==='complete'&&valid(finish[3])&&finish[3]>=84000,'finish')
  for(const m of messages.slice(4,-1)){
    check(m[0]==='rows'&&m.length===3&&int(m[1]),'row block')
    const offset=m[1],flat=m[2]
    check(offset===rows.length,offset<rows.length?'duplicate or reordered rows':rows.length?'middle gap':'head gap')
    check(Array.isArray(flat)&&flat.length===8*Math.min(10,finish[1]-offset)&&flat.length>0,'block length')
    for(let i=0;i<flat.length;i+=8){
      const [enter,a,b,submit,elapsed,key,yaw,hit]=flat.slice(i,i+8),prior=rows.at(-1)
      check([enter,submit,elapsed,key,yaw].every(int)&&enter<=submit&&submit<end&&
        (!prior?enter===0:prior.submit<=enter&&prior.submit<submit),'clock order')
      check(trace?int(a)&&int(b)&&enter<=a&&a<=b&&b<=submit:a===null&&b===null,'trace clock')
      check(Math.abs(elapsed-(prior?enter-rows[0].submit:0))<=1,'elapsed clock')
      check(key>=900&&key<1050&&(hit===null||hit===0||hit===1),'pose or hit')
      // The source selects floor(time*60+1e-6); the wire rounds time to us.
      const position=elapsed*60/us+1e-6
      check([-.00003001,.00003001].some(k=>900+Math.floor(Math.max(0,position+k))%150===key),'source row')
      check(Math.abs(yaw-(900000+Math.max(0,elapsed-turn)*.24))<=1,'yaw clock')
      const gap=prior?submit-prior.submit:null,idle=prior?enter-prior.submit:null
      rows.push({enter,submit,elapsed,key,hit,changed:!!prior&&prior.key!==key,
        gap,idle,entryGap:prior?enter-prior.enter:null,work:submit-enter,
        draw:trace?b-a:null,before:trace?a-enter:null,after:trace?submit-b:null})
    }
  }
  check(finish[1]===rows.length,'tail gap')
  const firstTurn=rows.find(r=>r.elapsed>=turn)
  check(firstTurn,'turn missing')
  return {rows,markers,blocks:messages.length-5,firstTurnUs:firstTurn.enter,
    markerLagUs:firstTurn.enter-markers[1]*1000,finishMs:finish[3],
    fixture:binding.syntheticEpochMs!=null&&binding.syntheticEpochMs===start[2]}
}

export function cadence(times,from,to){
  check(int(from)&&int(to)&&to-from>=us&&to<=end,'window')
  const x=shortSeries(times,from,to),{bins,rolling}=timeBuckets(times,to,from,us)
  const min=Math.min(...bins)
  // Keep worstSliding/fromUs on the collector's 10 ms grid for independent-count.
  return {...x,exactSliding:{fromUs:rolling.from,count:rolling.count},
    bins,fixedMin:min,fixedFromUs:from+bins.indexOf(min)*us,partialUs:to-from-bins.length*us,
    lowFixedUs:bins.flatMap((n,i)=>n<40?[from+i*us]:[])}
}

export function windowStats(rows,from,to,hz){
  check(hz===44||hz===48,'frequency')
  const selected=rows.filter(r=>fit(r.submit,from,to))
  const changes=selected.filter(r=>r.changed),steps=selected.filter(r=>r.gap!==null)
  const q=key=>quantiles(selected.map(x=>x[key]).filter(Number.isFinite))
  const gapInfo=r=>({fromUs:r.submit-r.gap,toUs:r.submit,entryGapUs:r.entryGap,
    betweenUs:r.idle,workUs:r.work,drawUs:r.draw,beforeUs:r.before,afterUs:r.after,
    hit:r.hit,changed:r.changed,carry:r.submit-r.gap<from})
  const spans=steps.filter(r=>r.gap>50000).map(gapInfo)
  const top=steps.toSorted((x,y)=>y.gap-x.gap).slice(0,5).map(gapInfo)
  const known=selected.filter(r=>r.hit!=null)
  const pose=cadence(changes.map(r=>r.submit),from,to)
  const worst=selected.filter(r=>fit(r.submit,pose.fromUs,pose.fromUs+us))
  const low={startUs:pose.fromUs,submits:worst.length,pose:pose.worstSliding,
    workUs:quantiles(worst.map(r=>r.work)),betweenUs:quantiles(worst.map(r=>r.idle).filter(Number.isFinite))}
  return {rangeUs:[from,to],submit:cadence(selected.map(r=>r.submit),from,to),pose,
    worstPoseSecond:low,largestGapsByReturn:top,held:selected.length-changes.length-(selected.includes(rows[0])?1:0),
    hits:known.length?known.filter(r=>r.hit===1).length:null,hitSamples:known.length,
    carryIn:selected.filter(r=>r.enter<from).length,
    returnedAfter:rows.filter(r=>fit(r.enter,from,to)&&r.submit>=to).length,
    workUs:q('work'),entryGapUs:q('entryGap'),betweenUs:q('idle'),drawUs:q('draw'),beforeUs:q('before'),afterUs:q('after'),
    overPeriod:selected.filter(r=>r.work*hz>us).length,
    entryOverTwoPeriods:steps.filter(r=>r.entryGap*hz>2*us).length,
    gapsOver50ByReturn:spans}
}

// If only per-second layer counts survive, their origin relative to page
// returns is unknown. Bound possible matches over all integer-us offsets
// within the enclosing probes, never assign a whole-second bin to a frame.
export function possibleCounts(times,left,right){
  check(int(left)&&int(right)&&left<=right&&right+us<=end,'origin range')
  const inside=t=>fit(t,left,left+us)
  let count=times.filter(inside).length,min=count,max=count
  const changes=new Map()
  const edge=(at,d)=>{if(at>left&&at<=right)changes.set(at,(changes.get(at)??0)+d)}
  for(const t of times){edge(t+1,-1);edge(t-us+1,1)}
  for(const [,d] of [...changes].sort((a,b)=>a[0]-b[0])){
    count+=d;min=Math.min(count,min);max=Math.max(count,max)
  }
  return [min,max]
}

function hostWindow(w,i,capture,binding,markers){
  check(w?.name===phases[i],'window identity')
  const label=w.name,reasons=[]
  if(w.error)return {label,admissible:false,reasons:['window-unavailable'],comparison:null}
  check(Array.isArray(w.edgesMs)&&w.edgesMs.length===2&&w.edgesMs.every(int)&&valid(w.cpuPct)&&
    valid(w.clockErrMs)&&w.plannedFromMs===plan[i][0]&&w.anchor==='start','window fields')
  const [lo,hi]=w.edgesMs
  check(hi-lo>=1000&&hi<=84000&&w.startErrorMs===lo-w.plannedFromMs,'window range')
  const fail=(ok,name)=>{if(!ok)reasons.push(name)}
  fail(w.qualified===true,'collector-rejected')
  fail(valid(w.submitHz)&&valid(w.poseHz)&&w.poseHz<=w.submitHz&&w.pose?.sourceHz===60&&
    int(w.pose.fixed1s)&&int(w.pose.sliding1s)&&w.pose.sliding1s<=w.pose.fixed1s,'bad-page-counts')
  fail((i===0?hi<=markers[1]:lo>=markers[1]),'cross-phase')
  fail(lo>=plan[i][0]-250&&hi<=plan[i][1]+250&&w.edgesInsidePlan!==false,'outside-plan')
  fail(Math.abs(w.startErrorMs)<1000,'start-offset')
  fail(w.rowsGapInWindow?.length===0,'unknown-or-missing-rows')
  const L=w.layer??{},bins=L.perSecond,n=L.coveredS??bins?.length
  const hasBins=int(n)&&n>0&&n<=30&&Array.isArray(bins)&&bins.length===n&&bins.every(int)
  fail(hasBins&&!L.error&&valid(L.fps)&&valid(L.p95Ms)&&valid(L.maxMs)&&
    int(L.sliding1s)&&int(L.fixed1s)&&L.fixed1s===Math.min(...bins)&&L.sliding1s<=L.fixed1s,'bad-layer')
  fail(L.overlapLost===false,'ring-overlap')
  fail(L.truncatedAtEnd===false,'truncated')
  fail(hasBins&&n>=24&&n*1000<=hi-lo&&
    (L.coveredS==null?n===30:L.plannedS===30&&L.trimmedS===30-n),'coverage')
  const app=capture?windowStats(capture.rows,lo*1000,hi*1000,binding.hz):null
  if(app)fail(round(app.submit.hz)===w.submitHz&&round(app.pose.hz)===w.poseHz&&
    app.pose.fixedMin===w.pose?.fixed1s&&app.pose.worstSliding===w.pose?.sliding1s,'independent-count')
  const overhead=w.overheadPct
  const metric=n=>valid(n)?n:null
  const admissible=!reasons.length
  const low=[]
  if(admissible&&app){
    const t=capture.rows.map(r=>r.submit)
    for(let j=0;j<n;j++)if(bins[j]<40){
      const first=lo*1000+j*us,last=hi*1000-(n-j)*us
      low.push({index:j,layer:bins[j],possibleStartUs:[first,last],possibleSubmits:possibleCounts(t,first,last)})
    }
  }
  return {label,edgesMs:[lo,hi],durationMs:hi-lo,clockErrMs:w.clockErrMs,admissible,reasons,
    cpuPct:w.cpuPct,adbdPct:valid(overhead?.adbd)?overhead.adbd:null,logdPct:valid(overhead?.logd)?overhead.logd:null,
    submitHz:valid(w.submitHz)?w.submitHz:null,poseHz:valid(w.poseHz)?w.poseHz:null,
    fixedPose:int(w.pose?.fixed1s)?w.pose.fixed1s:null,slidingPose:int(w.pose?.sliding1s)?w.pose.sliding1s:null,
    layer:hasBins?{observedS:n,missingS:30-n,intervalHz:valid(L.fps)?L.fps:null,
      events:bins.reduce((a,b)=>a+b,0),fixedMin:Math.min(...bins),slidingMin:metric(L.sliding1s),
      maxMs:metric(L.maxMs),p95Ms:metric(L.p95Ms),ringLost:L.overlapLost===true,
      pollGapMs:metric(L.maxPollGapMs),ringSpanMs:metric(L.ringSpanMs),
      lowIndices:bins.flatMap((v,i)=>v<40?[i]:[])}:null,
    app,comparison:admissible&&app?{originKnown:false,frameMatch:null,low,
      windowLevel:{returnHz:w.submitHz,layerIntervalHz:L.fps,aboveCpuGate:w.cpuPct>80,belowLayerGate:L.fps<40}}:null}
}

export function digest(binding,capture,summary){
  const {syntheticEpochMs,...source}=binding
  const out={schema:'mono3d-rg1-windows/1',source,page:null,host:null,completeForComparison:false}
  if(capture){
    const {rows,markers,blocks,firstTurnUs,markerLagUs,finishMs,fixture}=capture
    out.page={submits:rows.length,blocks,markersMs:markers,firstTurnUs,markerLagUs,finishMs,fixture,
      firstReturnUs:rows[0].submit,lastReturnUs:rows.at(-1).submit,
      nominal:plan.map(([a,b])=>windowStats(rows,a*1000,b*1000,binding.hz)),
      phases:[[0,turn],[turn,end]].map(([a,b])=>windowStats(rows,a,b,binding.hz))}
  }
  if(!summary)return out
  const {profile,kind,hostEvidence,windows,rows:r,segments,start,traceability}=summary
  check(profile===binding.profile&&kind==='character'&&hostEvidence==='device'&&!capture?.fixture,'evidence domain')
  check(windows?.length===2&&segments?.length===2&&segments.every((s,i)=>s.i===i&&s.name===phases[i]&&int(s.relMs)),'segment summary')
  const markers=segments.map(s=>s.relMs)
  check(markers[0]<42000&&fit(markers[1],42000,84000),'summary phase range')
  const reasons=[]
  if(summary.structureComplete!==true)reasons.push('collector-incomplete')
  if(summary.endReason!=='page-complete')reasons.push('interrupted')
  if(r?.provided!==true||!int(r.frames)||!r.frames||r.frames!==r.finishFrames||r.problems?.length!==0||
    r.blocks!==Math.ceil(r.frames/10))reasons.push('invalid-rows')
  if(!capture)reasons.push('no-return-stream')
  else check(r?.frames===capture.rows.length&&r.blocks===capture.blocks&&equal(markers,capture.markers),'sample mismatch')
  if(capture&&r?.problems?.length===0&&summary.frameCrossCheck?.problems?.length)reasons.push('frame-mismatch')
  const observed=windows.map((w,i)=>hostWindow(w,i,capture,binding,markers))
  if(observed.some(w=>!w.admissible))reasons.push('window-rejected')
  const cost=k=>{
    const v=traceability?.overhead?.[k]
    return v&&int(v.calls)&&int(v.bytes)&&valid(v.ms)&&int(v.failed)?{calls:v.calls,ms:v.ms,bytes:v.bytes,failed:v.failed}:null
  }
  out.host={markersMs:markers,rows:int(r?.frames)?r.frames:null,blocks:int(r?.blocks)?r.blocks:null,
    startProbeLagMs:valid(start?.startProbeLagMs)?start.startProbeLagMs:null,
    clockErrMs:valid(start?.clockErrMs)?start.clockErrMs:null,
    overhead:{layer:cost('layer'),pagelog:cost('pagelog'),window:cost('window')},
    collectorComplete:summary.structureComplete===true,collectorAllGatesMet:summary.allGatesMet===true,
    observed,reasons}
  out.completeForComparison=!reasons.length
  return out
}

// The reporting tool never declares hardware acceptance or compares captures
// obtained with different collection contracts. A protocol name alone is not a pin.
export function checkPair(a,b,protocolA,protocolB){
  check(a.completeForComparison&&b.completeForComparison,'incomplete pair')
  check(typeof protocolA==='string'&&/^[a-f0-9]{64}$/.test(protocolA)&&protocolA===protocolB,'collector revisions')
  const x=a.source,y=b.source
  check(x.tag!==y.tag&&known.test(x.tag)&&known.test(y.tag)&&known.exec(x.tag)[1]===known.exec(y.tag)[1]&&
    known.exec(x.tag)[2]!==known.exec(y.tag)[2]&&
    ['hz','zoom','profile','trace','manifest','motion'].every(k=>x[k]===y[k]),'different series')
  return true
}

if(import.meta.main??(process.argv[1]&&import.meta.url===pathToFileURL(realpathSync(process.argv[1])).href)){
  try{
    const [manifest,pin,tag,events,summary,output,...more]=process.argv.slice(2)
    check(!more.length&&output?.endsWith('.json')&&(events!=='-'||summary!=='-'),'usage')
    const binding=identity(manifest,pin,tag)
    const capture=events==='-'?null:decodeCapture(read(events).toString('utf8'),binding)
    const result=digest(binding,capture,summary==='-'?null:JSON.parse(read(summary)))
    writeFileSync(output,JSON.stringify(result,null,2)+'\n',{flag:'wx',mode:0o600})
    console.log(JSON.stringify({tag,returns:result.page?.submits??null,completeForComparison:result.completeForComparison}))
    if(summary!=='-'&&!result.completeForComparison)process.exitCode=2
  }catch(e){
    console.error(e instanceof RangeError&&e.message.startsWith('RG1 ')?e.message:'Invalid RG1 input or non-empty output path')
    process.exitCode=1
  }
}
