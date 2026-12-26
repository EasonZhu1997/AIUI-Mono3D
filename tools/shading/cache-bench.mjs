// Fixed camera and pose only. Do not mix these 2x hits into bench.mjs.
import assert from 'node:assert/strict'
import {loadavg} from 'node:os'
import {report} from '../bench-report.mjs'
import {renderSamplePose2x} from '../../lib/lighting-cache.js'
import {RasterCache} from '../../lib/raster-cache.js'
import {workBytes} from '../../lib/mono3d.js'
import {effects} from '../../examples/shading-lab/scene.js'
import {camera,setup} from './horse.mjs'

const study=await setup(),r=study.room.renderer,t=.8,rows=[]
const samples=()=>new Uint8Array(r.memory.buffer,r.scratch,workBytes(2))
function stats(a){
  a.sort((a,b)=>a-b)
  const q=p=>+a[Math.ceil(p*a.length)-1].toFixed(4)
  return {p50:q(.5),p95:q(.95)}
}
for(const [view,label] of ['body','shoulder','head','hoof'].entries()){
  const c=camera(view,t),cache=new RasterCache()
  const frame={serial:0,poseKey:new Float64Array([t])}
  const state={camera:c,geometry:1,material:1,lighting:1,depthState:1,generation:1}
  const draw=()=>study.draw(c,view,t,effects)
  const render=owner=>renderSamplePose2x(r,owner,frame,state,draw)
  assert(!render(cache).hit)
  const pixels=r.pixels.slice(),raw=samples().slice(),load=loadavg()
  const hit=[],live=[]
  for(let i=-12;i<72;i++)for(const use of (i%2?[true,false]:[false,true])){
    const start=performance.now()
    const result=render(use?cache:null)
    const ms=performance.now()-start
    assert.equal(result.hit,use)
    assert.equal(Buffer.compare(pixels,r.pixels),0)
    assert.equal(Buffer.compare(raw,samples()),0)
    if(i>=0)(use?hit:live).push(ms)
  }
  rows.push({view:label,load,bytes:cache.bytes,hit:stats(hit),live:stats(live)})
}
console.log(JSON.stringify(report('shading-static-2x',{units:'ms',warm:12,frames:72,rows}),null,2))
