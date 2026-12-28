import {samePose,rememberPose} from './playback-metrics.js'
import {bindContext,submitContext} from './host-capabilities.js'

// A bounded, local observer. No logging, host polling, sorting or file writes
// in the loop. Nested spans overlap (e.g. draw includes the canvas upload).
const playbackSpans=['schedule','displayWait','wake','sample','draw','warm','allocate','copy','upload',
  'flush','callback','submitGap','poseGap','pressure']

export function createPlaybackTrace({now=()=>performance.now(),capacity=256,thresholdMs=50,
                                      seconds=0,originMs=now()}={}){
  if(typeof now!=='function'||!Number.isFinite(originMs)||!Number.isInteger(capacity)||
     capacity<1||capacity>16384||!Number.isFinite(thresholdMs)||thresholdMs<0||
     !Number.isInteger(seconds)||seconds<0||seconds>15300)throw RangeError('Invalid trace bounds')
  const phases=Object.create(null)
  for(const [id,name] of playbackSpans.entries())phases[name]={id,count:0,totalMs:0,maxMs:0,maxAtMs:null}
  const events=new Float64Array(capacity*3)
  const bins=new Uint16Array(seconds*2)
  let n=0,dropped=0,invalid=0,missedBins=0,submits=0,changes=0,hits=0,lookups=0,unknown=0
  let previous=null,last=null,pose=null,enabled=true,stoppedAt=null
  function clock(){
    if(enabled)try{return now()}catch{}
    return NaN
  }
  function span(name,start,end=clock()){
    if(!enabled)return
    const phase=phases[name]
    if(!phase||!Number.isFinite(start)||!Number.isFinite(end)||end<start){invalid++;return}
    const duration=end-start
    phase.count++
    phase.totalMs+=duration
    if(duration>phase.maxMs){
      phase.maxMs=duration
      phase.maxAtMs=start-originMs
    }
    if(duration<thresholdMs)return
    if(n>=capacity){dropped++;return}
    const i=n++*3
    events[i]=phase.id
    events[i+1]=start-originMs
    events[i+2]=end-originMs
  }
  function submit(at,key,hit){
    if(!enabled)return
    if(!Number.isFinite(at)||at<originMs||last!=null&&at<last){invalid++;return}
    if(last!=null)span('submitGap',last,at)
    last=at
    submits++
    if(typeof hit==='boolean'){lookups++;if(hit)hits++}
    let changed=false
    try{
      if(key==null||ArrayBuffer.isView(key)&&!key.byteLength){unknown++;previous=null}
      else{
        changed=previous!=null&&!samePose(previous,key)
        previous=rememberPose(key,previous)
      }
    }catch{invalid++;unknown++;previous=null;changed=false}
    if(changed){
      if(pose!=null)span('poseGap',pose,at)
      pose=at
      changes++
    }
    if(!seconds)return
    const index=Math.floor((at-originMs)/1000)*2
    if(index>=bins.length||bins[index]===65535){missedBins++;return}
    bins[index]++
    if(changed)bins[index+1]++
  }
  // Diagnostic page only. Do not patch sealed native objects or replace
  // their pixel buffers. The facade is for the basic eye-v3 canvas path.
  function surface(ctx,trackFlush=true,mask){
    const result={}
    for(const [method,name] of [['createImageData','allocate'],['putImageData','upload']]){
      if(mask?.[method]===false||typeof ctx[method]!=='function')continue
      result[method]=function(){
        const start=clock()
        try{return ctx[method].apply(ctx,arguments)}finally{span(name,start)}
      }
    }
    const {submit}=bindContext(ctx,globalThis,{flush:mask?.flush,createPattern:false,putImageData:false,desynchronized:false,
      setTransform:false,beginPath:false,fillRect:false,drawImage:false})
    if(submit)result.flush=trackFlush?()=>{
      const start=clock()
      try{return submitContext(ctx)}finally{span('flush',start)}
    }:submit
    try{
      const clear=mask?.clearRect===false?null:ctx.clearRect
      if(typeof clear==='function')result.clearRect=clear.bind(ctx)
    }catch{}
    return result
  }
  function snapshot(){
    const slow=[]
    for(let i=0;i<n*3;i+=3)slow.push({phase:playbackSpans[events[i]],startMs:events[i+1],endMs:events[i+2]})
    const summary={}
    for(const name of playbackSpans){
      const {count,totalMs,maxMs,maxAtMs}=phases[name]
      summary[name]={count,totalMs,maxMs,maxAtMs}
    }
    const durationMs=(stoppedAt??clock())-originMs
    return {schema:'mono3d-stalls/1',durationMs,thresholdMs,capacity,events:n,dropped,invalid,missedBins,
      submits,changes:unknown?null:changes,unknown,hits,lookups,summary,slow,
      // Coverage is supplied by the host. A zero in an unobserved bin is
      // not a measured zero. Never export the previous pose or wall time.
      perSecond:Array.from(bins)}
  }
  return Object.freeze({now:clock,span,submit,surface,snapshot,
    copy(dest,src,offset=0){
      const start=clock()
      try{return dest.set(src,offset)}finally{span('copy',start)}
    },
    stop(){if(enabled)stoppedAt=clock();enabled=false;previous=null;now=null}})
}
