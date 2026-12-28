// Compare a trusted local source snapshot with this checkout. No network,
// writes, package installation or device access. Timings exclude assertions.
import assert from 'node:assert/strict'
import {readFileSync,realpathSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {transform} from '../lib/matrix.js'
import {median,report} from './bench-report.mjs'
import {parseArgs} from 'node:util'

const {positionals:[path,...extra],values:{json,glb:withGLB}}=parseArgs({
  allowPositionals:true,options:{json:{type:'boolean'},glb:{type:'boolean'}}})
if(!path||extra.length)throw Error('node tools/compare-runtime.mjs <baseline directory> [--glb] [--json]')
assert.notEqual(realpathSync(path),realpathSync(new URL('../',import.meta.url)),'Baseline is the current checkout')
if(process.env.BASELINE_SHA)assert.notEqual(process.env.BASELINE_SHA,process.env.GITHUB_SHA,
  'Baseline and current commit must differ')
const results=[]
const roots=[pathToFileURL(resolve(path)+'/'),new URL('../',import.meta.url)]
const read=(file,i=1)=>readFileSync(new URL(file,roots[i]))
const modules=file=>Promise.all(roots.map(root=>import(new URL(file,root))))
const [base,current]=await modules('examples/horse.js')
const sequences=await modules('lib/sequence.js')
const encoded=read('demo.html').toString().match(/const scene=.*?bytes\('([A-Za-z0-9+/=]+)'\)/)[1]
const model=Buffer.from(encoded,'base64')
const rooms=await Promise.all([base,current].map(async (api,i)=>{
  const {instance}=await WebAssembly.instantiate(model,{})
  return api.preparePasture(instance.exports,read('assets/mono3d.wasm',i))
}))
assert.deepEqual(base.stations,current.stations)
const views=['body','shoulder','head','hoof']
const quantile=(a,q)=>a.slice().sort((x,y)=>x-y)[Math.ceil(a.length*q)-1]
const round=x=>Number(x.toFixed(4))
function stats(oldMs,newMs){
  const before=quantile(oldMs,.5),after=quantile(newMs,.5)
  return {before:round(before),after:round(after),percent:round(100*(after/before-1)),
    p95Before:round(quantile(oldMs,.95)),p95After:round(quantile(newMs,.95))}
}
function pair(label,rounds,warm,frames,draw,compare){
  const times=[[],[]],perRound=[]
  for(let r=0;r<rounds;r++){
    const sums=[0,0]
    for(let i=-warm;i<frames;i++){
      const result=[]
      for(const k of ((i+r)%2?[1,0]:[0,1])){
        const start=performance.now()
        const value=draw(k,i)
        const ms=performance.now()-start
        result[k]=value
        if(i>=0){times[k].push(ms);sums[k]+=ms}
      }
      compare(...result)
    }
    perRound.push(sums.map(ms=>round(ms/frames)))
  }
  const row={label,rounds,warm,frames,ms:stats(...times),meanMsByRound:perRound}
  if(json)results.push({...row,medianRoundPercent:round(median(perRound.map(([a,b])=>100*(b/a-1))))})
  else console.log(JSON.stringify(row))
}
if(!json)console.log('Node '+process.version+' '+process.arch+' | paired local measurements in ms | 480 × 352')
for(const [v,index] of [0,1,2,1].entries()){
  const cameras=Array.from({length:84},(_,i)=>{
    const t=i/15
    return transform(0,0,0,(v===3?.303:0)+.032*Math.sin(3*t),.048*Math.cos(t*2),.025*Math.sin(2.1*t))
  })
  for(const scale of [1,2]){
    pair(views[v]+' '+scale+'x',5,12,72,
      (k,i)=>rooms[k].frame(cameras[i+12],current.stations[index],(i+12)/15,scale),
      (a,b)=>{
        assert.equal(a,b)
        assert(a>2500)
        assert.equal(Buffer.compare(rooms[0].renderer.pixels,rooms[1].renderer.pixels),0)
      })
  }
}
for(const [index,station] of current.stations.entries()){
  const camera=transform()
  const source=Array.from({length:40},(_,i)=>{
    rooms[0].frame(camera,station,i/40,1)
    return rooms[0].renderer.pixels.slice()
  })
  const options={count:40,keyInterval:'auto',draw:i=>source[i]}
  let clip
  pair(views[index]+' auto bake',10,0,1,
    k=>sequences[k].bakeSequence(options),
    (a,b)=>{assert.equal(Buffer.compare(a,b),0);clip=b})
  const player=new sequences[1].SequencePlayer(clip)
  for(let i=0;i<=40;i++)assert.equal(Buffer.compare(player.seek(i%40),source[i%40]),0)
  if(!json)console.log(views[index]+' '+clip.length+' bytes, 40 frames and wrap matched')
}
if(withGLB){
  const glb=await modules('tools/glb/scene.mjs')
  for(const file of ['monkey-v3/Honey.glb','misa-360/Misa.glb','misa-eye-v3/Misa-eye-v3.glb']){
    const bytes=read('examples/characters/'+file)
    for(const scale of [1,2]){
      const scenes=await Promise.all(glb.map(async api=>api.createScene(await api.loadModel(bytes),
        {clip:0,fps:40,yaw:0,levels:11,scale})))
      assert.equal(scenes[0].count,scenes[1].count)
      const count=scenes[0].count
      pair(file+' '+scale+'x',5,8,count,
        (k,i)=>scenes[k].draw((i+count)%count),
        (a,b)=>assert.equal(Buffer.compare(a,b),0))
    }
  }
}
if(json)console.log(JSON.stringify(report('paired-runtime',{baselineRevision:process.env.BASELINE_SHA??null,results}),null,2))
