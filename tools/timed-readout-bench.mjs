// Desktop-only A/B of the product timed page. The fake setData is a plain
// Object.assign, so this shows the JS cost of the readout path and the write
// count, never the host UI cost that matters on RG1.
// Usage: nice -n 10 node tools/timed-readout-bench.mjs [rounds=6] [seconds=10]
import os from 'node:os'
import {buildTimed,turnFor} from './timed-readout.mjs'

const rounds=Number(process.argv[2]??6),seconds=Number(process.argv[3]??10)
const arms={default:buildTimed(),step5:buildTimed('--angle-step=5')}
const samples={default:[],step5:[]},counts={}
const order=[]
for(let i=0;i<rounds;i++)order.push(...(i%2?['step5','default']:['default','step5']))
const load=[os.loadavg()[0]]
await turnFor(arms.default,2);await turnFor(arms.step5,2) // warm up
for(const name of order){
  const r=await turnFor(arms[name],seconds)
  samples[name].push(r.wallNs/r.submits/1000)
  counts[name]={setData:r.setData,submits:r.submits}
  load.push(os.loadavg()[0])
}
const stat=a=>{const s=[...a].sort((x,y)=>x-y);return {median:s[s.length>>1],min:s[0],max:s.at(-1)}}
console.log(JSON.stringify({node:process.version,rounds,seconds,order:'ABBA alternating',loadAvg1m:{start:load[0],max:Math.max(...load)},
  counts,usPerSubmit:{default:stat(samples.default),step5:stat(samples.step5)}},null,1))
for(const a of Object.values(arms))a.dispose()
