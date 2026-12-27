// Same views, timing boundaries and quantiles as bench.mjs. Rotate all six
// orders of the pristine, default and enabled paths on the very same pose.
import assert from 'node:assert/strict'
import {cpus,loadavg} from 'node:os'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {report,median} from '../bench-report.mjs'
import {preparePasture} from '../../examples/horse.js'
import {createStudy,effects,views} from '../../examples/shading-lab/scene.js'
import {camera,horse} from './horse.mjs'
import {kernel} from './fixture.mjs'

const source=process.argv[2]?pathToFileURL(resolve(process.argv[2])+'/'):new URL('../../',import.meta.url)
const baseline=await import(new URL('examples/horse.js',source))
const instance=async()=> (await WebAssembly.instantiate(horse,{})).instance.exports
const base=await baseline.preparePasture(await instance(),readFileSync(new URL('assets/mono3d.wasm',source)))
const scene=await instance(),room=await preparePasture(scene,kernel)
const rgba=new Uint8Array(480*352*4),depth=new Uint8Array(rgba.length*4)
assert.deepEqual(baseline.stations,views.slice(0,3))
const memory=()=>{
  global.gc?.()
  const {arrayBuffers,heapUsed}=process.memoryUsage()
  return {wasm:scene.memory.buffer.byteLength,arrayBuffers,heapUsed}
}
const before=memory(),study=createStudy(scene,room),after=memory()
const orders=[[0,1,2],[1,2,0],[2,0,1],[2,1,0],[1,0,2],[0,2,1]]
const round=x=>+x.toFixed(4)
function stats(a){
  a.sort((a,b)=>a-b)
  const pick=p=>round(a[Math.ceil(a.length*p)-1])
  return {p50:pick(.5),p95:pick(.95)}
}
function render(view,s,t,c,k){
  if(k===0)return base.frame(c,baseline.stations[view===3?1:view],t,s)
  if(k===1)return room.frame(c,views[view],t,s)
  return study.frame(c,view,t,s,effects)
}
const z=r=>new Uint8Array(r.memory.buffer,r.scratch,480*352*4*r.scale*r.scale)
function measure(run,view){
  const times=()=>({wall:[],cpu:[]})
  const group=()=>[times(),times(),times()],data=[group(),group()],count=[]
  const load=loadavg()
  for(let i=-12;i<72;i++){
    const t=(i+12)/15,c=camera(view,t)
    for(const s of (i%2===0?[1,2]:[2,1])){
      const row=data[s-1]
      for(const k of orders[(i+12+run)%6]){
        const cpu=process.threadCpuUsage?.(),start=performance.now()
        count[k]=render(view,s,t,c,k)
        const wall=performance.now()-start,used=cpu&&process.threadCpuUsage(cpu)
        assert(count[k]>2500)
        // Snapshot the default path outside timing, before the next draw.
        if(k===1){rgba.set(room.renderer.pixels);depth.set(z(room.renderer))}
        if(i>=0){
          row[k].wall.push(wall)
          if(used)row[k].cpu.push((used.system+used.user)/1000)
        }
      }
      assert.equal(count[0],count[1])
      assert.equal(Buffer.compare(base.renderer.pixels,rgba),0)
      assert.equal(Buffer.compare(z(base.renderer),depth.subarray(0,rgba.length*s*s)),0)
    }
  }
  return data.map((paths,index)=>{
    const [old,stock,on]=paths
    const delta=(x,y)=>stats(x.wall.map((n,i)=>n-y.wall[i]))
    const row={view:['body','shoulder','head','hoof'][view],scale:index+1,load,
      defaultDelta:delta(stock,old),effectDelta:delta(on,stock)}
    for(const [j,name] of ['base','stock','enabled'].entries()){
      row[name]=stats(paths[j].wall)
      if(paths[j].cpu.length)row[name].threadCpu=stats(paths[j].cpu)
    }
    return row
  })
}
const rounds=[0,1,2].map(r=>[0,1,2,3].flatMap(view=>measure(r,view)))
const rows=rounds[0].map(({view,scale},i)=>{
  const row={view,scale}
  for(const name of ['base','stock','enabled','defaultDelta','effectDelta']){
    const path=rounds.map(r=>r[i][name]),p95=path.map(x=>x.p95)
    row[name]={p50:median(path.map(x=>x.p50)),p95:median(p95),p95Range:[Math.min(...p95),Math.max(...p95)]}
    if(path[0].threadCpu)row[name].threadP95=median(path.map(x=>x.threadCpu.p95))
  }
  return row
})
console.log(JSON.stringify(report('shading-cpu',{baseline:process.env.BASELINE_SHA??null,
  width:480,height:352,vertices:room.mesh.count,triangles:room.mesh.length/3,warm:12,frames:72,
  units:'ms',logicalCpus:cpus().length,loadEnd:loadavg(),normalBytes:study.normalBytes,
  memory:{gc:!!global.gc,before,after,end:memory()},rows,rounds}),null,2))
