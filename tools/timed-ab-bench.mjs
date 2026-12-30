// Desktop-only paired timing of two builds of the product timed page.
// Arms are flag lists for tools/misa-360.mjs. A fake 0.22 host and an aliasing
// ImageData are presented so a --borrow-view page really takes its view path.
// Numbers are relative only: no host UI, no display, no device memory system.
// Usage: nice -n 10 node tools/timed-ab-bench.mjs "<flags A>" "<flags B>" [rounds=6] [seconds=10]
import os from 'node:os'
import {buildTimed,turnFor,withHost} from './timed-readout.mjs'
import {transferStage} from './raster-transfer-fixtures.mjs'

class Alias{constructor(data,w,h){Object.assign(this,{data,w,h,width:w,height:h})}}
const [fa='',fb='',rounds0='6',seconds0='10']=process.argv.slice(2)
const rounds=Number(rounds0),seconds=Number(seconds0)
const flags=f=>f.split(/\s+/).filter(Boolean)
const arms={A:buildTimed(...flags(fa)),B:buildTimed(...flags(fb))}
const samples={A:[],B:[]},counts={},load=[os.loadavg()[0]]
const one=async name=>{
  const ctx=transferStage()
  const r=await withHost('0.22.0',Alias,()=>turnFor(arms[name],seconds,1000/60,{ctx}))
  return {...r,traffic:{...ctx.traffic}}
}
await one('A');await one('B')
for(let i=0;i<rounds;i++)for(const name of i%2?['B','A']:['A','B']){
  const r=await one(name)
  samples[name].push(r.wallNs/r.submits/1000)
  counts[name]={setData:r.setData,submits:r.submits,copyBytesPerSubmit:Math.round(r.traffic.setBytes/r.submits),
    putBytesPerSubmit:Math.round(r.traffic.putBytes/r.submits)}
  load.push(os.loadavg()[0])
}
const stat=a=>{const s=[...a].sort((x,y)=>x-y);return {median:+s[s.length>>1].toFixed(1),min:+s[0].toFixed(1),max:+s.at(-1).toFixed(1)}}
console.log(JSON.stringify({node:process.version,rounds,seconds,order:'A,B then B,A alternating',flags:{A:fa,B:fb},
  loadAvg1m:{first:load[0],last:load.at(-1),max:Math.max(...load)},counts,
  usPerSubmit:{A:stat(samples.A),B:stat(samples.B)},
  deltaMedianPct:+((stat(samples.B).median/stat(samples.A).median-1)*100).toFixed(2)},null,1))
for(const a of Object.values(arms))a.dispose()
