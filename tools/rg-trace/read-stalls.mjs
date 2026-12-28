// Decode the diagnostic page's explicit console payloads. Never copy log
// prefixes, hardware IDs or arbitrary messages to the cadence document.
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {alignSpans} from './cadence.mjs'

const check=ok=>{if(!ok)throw RangeError('Incomplete or invalid stall capture')}
const count=n=>Number.isSafeInteger(n)&&n>=0
export function readStalls(text){
  let header,started=false
  const slow=[],per=[]
  for(const line of text.split(/\r?\n/)){
    const match=line.match(/(?:^|\s)M3D (begin|summary|spans|seconds)(?: (.*))?$/)
    if(!match)continue
    const [,kind,payload]=match
    if(kind==='begin'){check(!started);started=true;continue}
    check(started)
    let value
    try{value=JSON.parse(payload)}catch{check(false)}
    if(kind==='summary'){
      check(!header&&value?.schema==='mono3d-stalls/1')
      header=value
    }else{
      check(header&&Array.isArray(value)&&value.length===2&&Array.isArray(value[1]))
      const out=kind==='seconds'?per:slow
      check(value[0]*(kind==='seconds'?2:1)===out.length&&value[1].length>0&&
        value[1].length<=(kind==='seconds'?120:8))
      out.push(...value[1])
    }
  }
  check(header)
  const {durationMs,submits,changes,unknown,invalid,dropped,missedBins,capacity,events}=header
  check(Number.isFinite(durationMs)&&durationMs>0&&durationMs<=15300000&&
    capacity<=16384&&capacity>0&&unknown<=submits&&
    [submits,unknown,invalid,dropped,missedBins,capacity,events].every(count)&&!invalid&&!missedBins&&
    Number.isFinite(header.thresholdMs)&&header.thresholdMs>=0&&slow.length===events&&events<=capacity&&!dropped&&per.every(count)&&
    per.length===2*Math.min(15300,Math.floor(durationMs/1000)+1))
  let n=0,c=0
  for(let i=0;i<per.length;i+=2){
    check(per[i]>=per[i+1]&&per[i]<=65535)
    n+=per[i];c+=per[i+1]
  }
  check(n===submits&&(unknown?changes===null:changes===c))
  const spans=alignSpans(slow).map(({phase,startMs,endMs})=>({phase,startMs,endMs}))
  check(spans.every(row=>row.endMs<=durationMs))
  const minutes=[]
  for(let i=1;i*60000<=durationMs;i++){
    let total=0,poses=0,worst=Infinity,over50=0,max=null
    for(let j=(i-1)*120;j<i*120;j+=2){
      total+=per[j]
      poses+=per[j+1]
      worst=Math.min(worst,per[j+1])
    }
    for(const row of spans){
      if(row.phase!=='poseGap'||row.endMs<(i-1)*60000||row.endMs>=i*60000)continue
      const ms=row.endMs-row.startMs
      if(ms>50)over50++
      max=Math.max(max??0,ms)
    }
    // Sparse spans cannot recover p95 or a maximum below the threshold.
    minutes.push([i,i*60000,total,unknown?null:poses,unknown?null:worst,null,
      unknown?null:max,unknown||!(header.thresholdMs<=50)?null:over50,null,null])
  }
  return {schema:'mono3d-cadence/1',kind:'long',sessions:[{durationMs,minutes,slow:spans}]}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{console.log(JSON.stringify(readStalls(readFileSync(process.argv[2],'utf8'))))}
  catch{console.error('Expected one complete, bounded local M3D trace.');process.exitCode=1}
}
