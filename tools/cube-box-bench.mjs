// Desktop-only paired timing of the cube scene: 2x default, 2x box clear with
// banded upload, and 1x. Relative numbers only. RG1 is memory bound, so the
// device ratio can differ a lot from the desktop ratio (see REVIEW N6).
// Usage: nice -n 10 node tools/cube-box-bench.mjs [rounds=10]
import os from 'node:os'
import {performance} from 'node:perf_hooks'
import {Clock,plane} from './playback-fixtures.mjs'
import {kernel,turns} from '../examples/cube-lab/compare.mjs'
import {openCube} from '../examples/cube-lab/scene.js'

const arms={x2:{},box:{box:true},x1:{scale:1}}
const rounds=Number(process.argv[2]??10)
async function once(options){
  const host=new Clock(),ctx=plane()
  const player=await openCube(ctx,kernel,{host,surface:{exclusive:true,retained:true},...options})
  player.show()
  const start=performance.now()
  for(let i=0;i<turns.length;i++){player.simulate(turns[i]);host.wake()}
  const ms=performance.now()-start
  player.dispose()
  return ms*1000/turns.length
}
const samples=Object.fromEntries(Object.keys(arms).map(k=>[k,[]])),load=[os.loadavg()[0]]
for(const k of Object.keys(arms))await once(arms[k]) // warm up
for(let r=0;r<rounds;r++){
  const order=Object.keys(arms);if(r%2)order.reverse()
  for(const k of order){samples[k].push(await once(arms[k]));load.push(os.loadavg()[0])}
}
const stat=a=>{const s=[...a].sort((x,y)=>x-y);return {median:+s[s.length>>1].toFixed(1),min:+s[0].toFixed(1),max:+s.at(-1).toFixed(1)}}
const result=Object.fromEntries(Object.keys(arms).map(k=>[k,stat(samples[k])]))
console.log(JSON.stringify({node:process.version,rounds,framesPerRound:turns.length,order:'rotating, alternating direction',
  loadAvg1m:{first:load[0],last:load.at(-1),max:Math.max(...load)},usPerFrame:result,
  boxVsX2Pct:+((result.box.median/result.x2.median-1)*100).toFixed(1),
  x1VsX2Pct:+((result.x1.median/result.x2.median-1)*100).toFixed(1)},null,1))
