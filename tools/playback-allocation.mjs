// Local, in-process V8 profiler. Never start an inspector server or persist
// call frames with machine paths. Collected objects are part of churn.
import {Session} from 'node:inspector/promises'
import {writeSync} from 'node:fs'
import {setImmediate} from 'node:timers/promises'

const interval=512

export async function sample(run){
  const session=new Session()
  session.connect()
  try{
    await session.post('HeapProfiler.enable')
    await session.post('HeapProfiler.startSampling',{samplingInterval:interval,
      includeObjectsCollectedByMinorGC:true,includeObjectsCollectedByMajorGC:true})
    run()
    const {profile}=await session.post('HeapProfiler.stopSampling')
    const sites={}
    let bytes=0
    function visit({selfSize,callFrame,children}){
      const {url,functionName,lineNumber}=callFrame
      const source=url.match(/\/(lib|examples)\/([^/]+\/)*([^/]+\.js)$/)
      const key=source?source[1]+'/'+source[3]+':'+(lineNumber+1)+' '+functionName:'other'
      if(selfSize)sites[key]=(sites[key]??0)+selfSize
      bytes+=selfSize
      for(const child of children)visit(child)
    }
    visit(profile.head)
    return {interval,samples:profile.samples.length,bytes,sites}
  }finally{session.disconnect()}
}

// Separate --trace-gc-nvp run. Sum V8's "allocated" deltas *between*
// boundaries, including the closing GC. Never infer churn from heapUsed.
export async function allocation(label,run){
  if(!global.gc||!process.execArgv.includes('--trace-gc-nvp')||
     !process.execArgv.includes('--no-concurrent-array-buffer-sweeping'))throw Error('Missing GC flags')
  const start='BEGIN '+label+'\n',stop='END '+label+'\n'
  await setImmediate()
  global.gc()
  writeSync(1,start)
  run()
  global.gc()
  writeSync(1,stop)
}

export function parseAllocations(log){
  const records={}
  let active
  for(const line of log.split('\n')){
    if(line.startsWith('BEGIN ')){
      const key=line.slice(6)
      if(!key||active||Object.hasOwn(records,key))throw Error('Duplicate/open GC segment')
      active=key
      records[key]={collections:0,bytes:0}
    }else if(line.startsWith('END ')){
      if(!active||active!==line.slice(4)||!records[active].collections)throw Error('Missing GC data')
      active=null
    }else if(active&&/\bgc=/.test(line)){
      const value=line.match(/\ballocated=(\d+)\b/)
      if(!value)throw Error('Missing allocation delta')
      const row=records[active]
      row.collections++
      // NVP prints an unsigned 64-bit heap delta. A quiet control can
      // shrink slightly between samples. Preserve both the signed estimate
      // and any wrapped counter instead of claiming exabytes or clamping.
      const raw=BigInt(value[1]),delta=BigInt.asIntN(64,raw)
      if(raw>=2n**64n||!Number.isSafeInteger(Number(delta)))throw Error('Invalid GC delta')
      if(delta<0n)(row.wrapped??=[]).push(value[1])
      row.bytes+=Number(delta)
      if(!Number.isSafeInteger(row.bytes))throw Error('Invalid allocation counter')
    }
  }
  if(active||!Object.keys(records).length)throw Error('Incomplete allocation trace')
  return records
}

// Keep the last 64 objects externally visible. Payload is a lower bound,
// excluding array headers and allocator overhead. No typed-array backing.
export function control(count,positive){
  const ring=new Array(64).fill(null)
  const stable=new Array(32).fill(0)
  return {ring,run(){
    for(let i=0;i<count;i++)ring[i%64]=positive?new Array(32).fill(i):stable
  }}
}
