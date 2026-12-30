import {samePose,rememberPose} from './playback-metrics.js'
import {probeRuntime022} from './host-capabilities.js'

// Debug builds and debug pages only. No release generator bundles this
// module. It wraps a playback trace (createPlaybackTrace) and adds the pieces
// the one-second stall and presentation questions need:
//  - every submit gap above `gapMs` is recorded with the spans that ran in
//    it and a coarse cause;
//  - pose changes are matched with display pulses (a RAF proxy, not proof
//    that the layer showed the pose);
//  - optional User Timing marks and a PerformanceObserver on 0.22 hosts;
//  - cache, resource and memory records, taken on submits so no timer exists;
//  - an optional frame sequence stamp for matching layer captures.
// Nothing here changes what is drawn unless `stamp` is requested.
const causes=['wake','draw','flush','callback','displayWait','schedule','sample','upload','copy','allocate','warm','pressure']

export function createDebugProbe(trace,{gapMs=500,intervalMs=30000,visible,sources,host=globalThis,
                                         userTiming=true,measureMinMs=2,keep=32}={}){
  if(!trace||typeof trace.span!=='function'||typeof trace.submit!=='function'||typeof trace.now!=='function'||
     !Number.isFinite(gapMs)||gapMs<=0||!Number.isFinite(intervalMs)||intervalMs<1000||
     !Number.isFinite(measureMinMs)||measureMinMs<0||!Number.isInteger(keep)||keep<1||keep>256)throw RangeError('Invalid debug probe')
  const gaps=[],accounts=[]
  let since=Object.create(null),lastSubmit=null,lastAccount=null,previous=null
  let submits=0,poseChanges=0,pulses=0,presented=0,overwritten=0,pending=false,gapCount=0,measured=0,observed=0
  let stamped=0,unstamped=0,errors=0,stopped=false,uncleared=0
  const entries=Object.create(null)
  const features=userTiming?probeRuntime022(host):{userTiming:false,performanceObserver:false}
  let perf=null
  if(features.userTiming)try{perf=host.performance??(host===globalThis?performance:null)}catch{}
  let measureOptions=!!perf,observer=null
  if(features.performanceObserver&&perf)try{
    observer=new host.PerformanceObserver(list=>{
      for(const entry of list.getEntries()){
        if(!String(entry.name).startsWith('m3d.'))continue
        const e=entries[entry.name]??={count:0,totalMs:0,maxMs:0}
        e.count++;e.totalMs+=entry.duration;e.maxMs=Math.max(e.maxMs,entry.duration)
        observed++
      }
    })
    observer.observe({entryTypes:['measure']})
  }catch{observer=null}
  function push(list,value){
    list.push(value)
    if(list.length>keep)list.shift()
  }
  function span(name,start,end=trace.now()){
    trace.span(name,start,end)
    if(stopped||!Number.isFinite(start)||!Number.isFinite(end)||end<start)return
    const s=since[name]??=(since[name]={n:0,totalMs:0,maxMs:0,endMs:0})
    s.n++;s.totalMs+=end-start;s.maxMs=Math.max(s.maxMs,end-start);s.endMs=end
    if(name==='displayWait'){
      pulses++
      if(pending){presented++;pending=false}
    }
    if(measureOptions&&end-start>=measureMinMs)try{
      perf.measure('m3d.'+name,{start,end})
      measured++
      // The host keeps every measure until cleared. Keep that list short.
      if(++uncleared>=256){uncleared=0;perf.clearMeasures?.()}
    }catch{measureOptions=false}
  }
  function classify(gap){
    if(visible&&visible()===false)return 'hidden'
    let best=null,most=0,total=0
    for(const name of causes){
      const s=since[name]
      if(!s)continue
      // Nested spans overlap, so these totals are an upper bound, never a sum.
      total=Math.max(total,s.totalMs)
      if(s.totalMs>most){most=s.totalMs;best=name}
    }
    // Time with no recorded span: the loop was not running (timer throttled,
    // host suspended or the page was not scheduled).
    if(most<gap*.3)return 'unaccounted'
    return best==='wake'?'late-wake':best==='draw'||best==='sample'?'slow-draw':best==='flush'||best==='upload'?
      'slow-submit':best==='displayWait'?'display-wait':best==='callback'?'slow-callback':'other:'+best
  }
  function submit(at,key,hit){
    if(stopped){trace.submit(at,key,hit);return}
    if(lastSubmit!=null&&at-lastSubmit>gapMs){
      const gap=at-lastSubmit,spans={}
      for(const name of Object.keys(since)){
        const s=since[name]
        spans[name]={n:s.n,totalMs:+s.totalMs.toFixed(3),maxMs:+s.maxMs.toFixed(3)}
      }
      gapCount++
      push(gaps,{atMs:+at.toFixed(3),gapMs:+gap.toFixed(3),cause:classify(gap),spans})
    }
    since=Object.create(null)
    if(pending)overwritten++
    pending=false
    try{
      if(key!=null&&!(ArrayBuffer.isView(key)&&!key.byteLength)){
        if(previous!=null&&!samePose(previous,key)){poseChanges++;pending=true}
        previous=rememberPose(key,previous)
      }else previous=null
    }catch{previous=null;errors++}
    submits++
    lastSubmit=at
    trace.submit(at,key,hit)
    if(sources&&(lastAccount==null||at-lastAccount>=intervalMs)){
      lastAccount=at
      account(at)
    }
  }
  function account(at){
    const record={atMs:+at.toFixed(3),submits}
    for(const [name,read] of Object.entries(sources??{}))try{record[name]=read()}catch{record[name]=null;errors++}
    try{
      const memory=host.performance?.memory
      if(memory&&typeof memory.usedJSHeapSize==='number')record.jsHeapBytes=memory.usedJSHeapSize
    }catch{}
    push(accounts,record)
    return record
  }
  // Frame sequence stamp: 12 pixels on the last row, x=0..11, green 255 for a
  // set bit and 0 for a clear bit (alpha 255), most significant bit first.
  // Only a full 480 x 352 upload carries it.
  function stamp(image,x=0,y=0){
    const data=image?.data,w=image?.width??image?.w,h=image?.height??image?.h
    if(!data||w!==480||h!==352||x!==0||y!==0){unstamped++;return false}
    stampSequence(data,submits+1)
    stamped++
    return true
  }
  function snapshot(){
    const base=trace.snapshot()
    return {...base,debug:{schema:'mono3d-debug/1',gapMs,submits,gaps:gapCount,recentGaps:gaps.slice(),
      poses:{changes:poseChanges,displayPulses:pulses,shownBeforeNextSubmit:presented,replacedBeforeShown:overwritten,
        proxy:'RAF pulse after the submit, not layer scanout'},
      userTiming:{available:features.userTiming,observer:!!observer,measures:measured,observed,entries:{...entries}},
      stamps:{stamped,unstamped},accounts:accounts.slice(),errors}}
  }
  function dispose(){
    stopped=true
    try{observer?.disconnect()}catch{}
    observer=null
  }
  return Object.freeze({...trace,span,submit,snapshot,stamp,account:()=>account(trace.now()),
    stop(){dispose();trace.stop()}})
}

export function stampSequence(rgba,sequence){
  const row=(352-1)*480*4
  for(let i=0;i<12;i++){
    const at=row+i*4,on=(sequence>>(11-i))&1
    rgba[at]=0;rgba[at+1]=on?255:0;rgba[at+2]=0;rgba[at+3]=255
  }
}

// For capture analysis: returns the stamped sequence modulo 4096 or -1.
export function readSequence(rgba){
  const row=(352-1)*480*4
  let value=0
  for(let i=0;i<12;i++){
    const at=row+i*4,g=rgba[at+1]
    if(rgba[at]||rgba[at+2]||rgba[at+3]!==255||g!==0&&g!==255)return -1
    value=value<<1|(g?1:0)
  }
  return value
}
