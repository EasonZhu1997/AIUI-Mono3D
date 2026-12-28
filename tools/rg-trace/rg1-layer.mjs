// The v2.3.8 export floors each interval to microseconds. A chain with N
// gaps can therefore be up to N*999 ns longer. Use the first present as
// origin. Mapped page time is a different, less precise clock.
import {cadence} from './rg1-window.mjs'

const second=1e9,loss=999
const check=ok=>{if(!ok)throw RangeError('Invalid relative presentation window')}
function first(a,t,l=0){
  let r=a.length
  while(l<r){
    const m=(l+r)>>1
    if(a[m]<t)l=m+1
    else r=m
  }
  return l
}

// Condition on i being the first present in/after a. The residual at i
// is bounded by that at i-1. At the right edge the two extremal paths
// either lose 999 ns at every interval or lose nothing.
function counts(lo,hi,a,b){
  let min=lo.length,max=0
  for(let i=first(hi,a),end=first(lo,a);i<=end;i++){
    if(i===lo.length){min=0;break}
    const low=Math.max(0,a-lo[i]),high=i?Math.min(i*loss,a-1-lo[i-1]+loss):0
    if(low>high)continue
    min=Math.min(min,first(hi,b+i*loss-high,i)-i)
    max=Math.max(max,first(lo,b-low,i)-i)
  }
  return [min,max]
}

// A candidate minimum has to hold on ONE chain across every bin.
// Starting with latest allowed times, tighten the last required event,
// then propagate residual constraints backwards and forwards.
function possible(lo,hi,step,end,n){
  const cap=hi.slice()
  for(;;){
    let changed=false
    for(let a=0;a<=end-second;a+=step){
      const j=first(cap,a)+n-1
      if(j>=cap.length)return false
      if(cap[j]>=a+second){cap[j]=a+second-1;changed=true}
    }
    if(!changed)return true
    const r=cap.map((x,i)=>x-lo[i])
    for(let j=r.length-2;j>=0;j--)r[j]=Math.min(r[j],r[j+1])
    if(r[0]<0)return false
    for(let j=1;j<r.length;j++)r[j]=Math.min(r[j],r[j-1]+loss)
    for(let j=0;j<cap.length;j++)cap[j]=lo[j]+r[j]
  }
}
function worst(lo,hi,step,end){
  let low=lo.length,high=lo.length
  for(let a=0;a<=end-second;a+=step){
    const [min,max]=counts(lo,hi,a,a+second)
    low=Math.min(low,min)
    high=Math.min(high,max)
  }
  while(high>low&&!possible(lo,hi,step,end,high))high--
  return [low,high]
}

// Accept one previously validated, numeric projection. Fail closed if a
// missing ring, wrong column or unverified mapping is still possible.
export function layerWindow({phase,clockErrMs,presentRelMs:times,intervalsUs:gaps},evidence){
  check(evidence?.column===2&&evidence.sentinelsDropped===true&&evidence.mapped===true&&
    evidence.overlapLost===false&&evidence.strictChain===true)
  check(phase==='side'||phase==='turn')
  check(Number.isFinite(clockErrMs)&&clockErrMs>=0&&clockErrMs<=500)
  check(Array.isArray(times)&&Array.isArray(gaps)&&times.length===gaps.length+1&&times.length<=2400&&gaps.length>0)
  const start=phase==='side'?10000:52000,lo=[0]
  for(let i=0;i<times.length;i++){
    const t=times[i]
    check(Number.isSafeInteger(t)&&t>=start&&t<=start+30000)
    if(i){
      const gap=gaps[i-1]
      check(t>times[i-1]&&Number.isInteger(gap)&&gap>=5000&&gap<=2000000&&
        Math.abs(1000*(t-times[i-1])-gap)<=2000*clockErrMs+1002)
      lo.push(lo[i-1]+gap*1000)
    }
  }
  const hi=lo.map((x,i)=>x+i*loss),seconds=Math.floor(lo.at(-1)/second)
  check(seconds>0&&Math.floor(hi.at(-1)/second)===seconds)
  const end=seconds*second,from=times[0]*1000,to=from+end/1000
  const mapped=cadence(times.map(t=>t*1000),from,to)
  return {phase,seconds,intervals:gaps.length,events:[first(hi,end),first(lo,end)],
    fixed:worst(lo,hi,second,end),sliding:worst(lo,hi,second/100,end),
    mapped:{fromUs:from,toUs:to,fixed:mapped.fixedMin,sliding:mapped.worstSliding,reportedClockErrMs:clockErrMs}}
}
