import assert from 'node:assert/strict'
import {cpus,loadavg,platform,arch} from 'node:os'
import {performance} from 'node:perf_hooks'
import {comparison,turns} from './compare.mjs'

const rounds=24,warmup=2
const quantile=(xs,p)=>xs.toSorted((a,b)=>a-b)[Math.ceil(xs.length*p)-1]
const median=xs=>{
  const a=xs.toSorted((x,y)=>x-y)
  return (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2
}
// Descriptive uncertainty of the paired median (fixed seed for replay).
function interval(values){
  let seed=104729
  const resampled=Array.from({length:5000},()=>median(values.map(()=>{
    seed=(Math.imul(1664525,seed)+1013904223)>>>0
    return values[Math.floor(seed/4294967296*values.length)]
  })))
  return [quantile(resampled,.025),quantile(resampled,.975)]
}
const block=process.argv.includes('--interleave')?24:turns.length
async function prepare(kind){
  const {player,host,ctx}=await comparison(kind),costs=new Float64Array(turns.length)
  let totalUs=0,totalCpu=0
  return {
    measure(from){
      const cpu=process.cpuUsage(),start=performance.now()
      for(let i=from;i<from+block;i++){
        const before=performance.now()
        player.simulate(turns[i])
        host.wake()
        costs[i]=(performance.now()-before)*1000
      }
      totalUs+=1000*(performance.now()-start)
      const usage=process.cpuUsage(cpu)
      totalCpu+=usage.user+usage.system
    },
    result(){
      assert.equal(host.now(),turns.length*25)
      assert.equal(player.stats().errors,0)
      assert.equal(player.stats().submissions,turns.length+1)
      assert.equal(ctx.flushes,turns.length+1)
      player.dispose()
      return {meanUs:totalUs/turns.length,cpuUs:totalCpu/turns.length,p95Us:quantile(costs,.95)}
    }
  }
}
async function run(kind){
  const side=await prepare(kind)
  side.measure(0)
  return side.result()
}
async function interleaved(first,other){
  const a=await prepare(first),b=await prepare(other)
  for(let i=0;i<turns.length;i+=block){
    if((i/block)%2){b.measure(i);a.measure(i)}
    else{a.measure(i);b.measure(i)}
  }
  return {first,[first]:a.result(),[other]:b.result()}
}
const meta={node:process.version,platform:platform(),arch:arch(),cpu:cpus()[0].model,
  cores:cpus().length,loadStart:loadavg(),warmup,rounds,block,framesPerLeg:turns.length,
  cadenceHz:40,scale:2,width:480,height:352}
const pairs=[]
for(let i=-warmup;i<rounds;i++){
  const first=i%2?'scene':'direct',other=first==='scene'?'direct':'scene'
  const row=block<turns.length?await interleaved(first,other):{first,[first]:await run(first),[other]:await run(other)}
  row.deltaPct=100*(row.scene.meanUs/row.direct.meanUs-1)
  if(i>=0)pairs.push(row)
}
const delta=pairs.map(p=>p.deltaPct),center=median(delta)
const cpuDelta=pairs.map(p=>100*(p.scene.cpuUs/p.direct.cpuUs-1))
const summary={cpuMedianPct:median(cpuDelta),cpuBootstrap95Pct:interval(cpuDelta),pairedMedianPct:center,madPct:median(delta.map(d=>Math.abs(d-center))),
  bootstrap95Pct:interval(delta),loadEnd:loadavg()}
for(const k of ['direct','scene']){
  summary[k]={medianMeanUs:median(pairs.map(p=>p[k].meanUs)),medianP95Us:median(pairs.map(p=>p[k].p95Us)),
    medianCpuUs:median(pairs.map(p=>p[k].cpuUs)),
    firstMedianDeltaPct:median(pairs.filter(p=>p.first===k).map(p=>p.deltaPct))}
}
console.log(JSON.stringify({meta,summary,pairs},null,2))
