// Run against an independent stock tree. One Node thread, no display or
// real-time pacing. Each requested source time must produce one full upload.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {loadavg,availableParallelism} from 'node:os'
import {groups} from '../examples/characters/misa-eye-v3/model.mjs'
import {trainingPair} from '../examples/stage-mesh/scene.js'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'
import {eyeWorldPoses} from './character-lod-preview.mjs'
import {transferStage,view} from './raster-transfer-fixtures.mjs'
import {Clock} from './playback-fixtures.mjs'
import {report,median} from './bench-report.mjs'
import {transform} from '../lib/matrix.js'

const [dir,flag,...extra]=process.argv.slice(2)
if(!dir||flag&&!['--smoke','--verify','--split'].includes(flag)||extra.length||!process.threadCpuUsage)
  throw Error('Use Node 24: node tools/stage-mixed-bench.mjs STOCK_TREE [--verify|--smoke|--split]')
const here=new URL('../',import.meta.url),stock=pathToFileURL(resolve(dir)+'/')
assert.notEqual(here.href,stock.href)
const load=(root,name)=>import(new URL('lib/'+name+'.js',root))
const kernel=root=>readFileSync(new URL('assets/mono3d.wasm',root))
assert(kernel(here).equals(kernel(stock)),'use the identical kernel')
const mod=new WebAssembly.Module(kernel(stock))
const versions=[]
for(const root of [stock,here])versions.push({...await load(root,'mono3d'),...await load(root,'stage-mesh'),
  ...await load(root,'depth-pass'),...await load(root,'quality')})
const smoke=flag==='--smoke',verifyOnly=flag==='--verify'
const warm=smoke?1:12,frames=smoke?5:72,rounds=verifyOnly?0:smoke?2:6
const motion=n=>{const b=eyeWorldPoses(n);return new Float32Array(b.buffer,b.byteOffset,b.length/4)}
const hello=motion(0),jog=motion(900)
const cases=flag==='--split'?['twins','different']:['hold','small','turn','both','lights','twins','different']
const cpu=()=>{const {user,system}=process.threadCpuUsage();return (user+system)/1000}
const now=()=>performance.now()
const startedAt=new Date().toISOString()

async function open(name,scale,variant,assets,trace){
  const api=versions[variant],ctx=transferStage(trace)
  if(name==='twins'||name==='different'){
    const {meta,files}=assets,host=new Clock()
    const layers=[0,240].map(x=>({asset:'original',clip:x&&name==='different'?'boxing':'jog',
      crop:{x,y:0,width:240,height:352},transform:{x:x+120}}))
    const stage=api.createQualityStage(ctx,{host,meta,read:id=>files[id],scene:{layers},profile:{scale,hz:40},
      ...variant&&scale===2&&{splitCopy:true}})
    return {ctx,start:stage.show,step:i=>host.wake(i*25),stats(){
      const s=stage.stats()
      assert.equal(s.errors,0)
      return {frames:s.submissions,draws:s.renderCalls,rows:s.layers.map(l=>l.row)}
    },dispose:stage.dispose}
  }
  const scratch=65536,out=scratch+api.workBytes(scale),pages=Math.ceil((out+api.pixelBytes)/65536)
  const renderer=await api.loadMono3D(mod,new WebAssembly.Memory({initial:pages,maximum:pages}),scratch,out)
  const {camera,layers}=trainingPair(groups,hello,jog,{distance:.17})
  if(name!=='both'){
    const first=layers[0].track
    layers[0].track={...first,sample:()=>first.sample(0)}
  }
  if(name==='small'){
    const mesh={vertices:new Float32Array([-.04,-.04,0,166,.04,-.04,0,166,0,.04,0,166]),
      slots:new Uint8Array(3),indices:new Uint16Array([0,1,2])}
    const p=new Float32Array(336)
    p.set([1,0,0,0,0,1,0,1,0,0,1,.43])
    layers[1]={mesh,track:{count:150,fps:60,sample(i){p[3]=.42*Math.sin(i*.12);return p}}}
  }
  const lighting=name==='lights'?{ambient:.5,space:'eye',lights:[[0,1,1,.6]]}:null
  const pass=lighting?api.createDepthPass(renderer,{capacity:1738}):renderer
  const stage=api.createMeshStage(ctx,{renderer,pass,lighting,start:4096,end:scratch,scale,camera,layers,
    ...variant&&{prefixCache:{layers:1}}})
  function step(i){
    if(name==='turn')camera.matrix=transform(0,-1,-5.6,0,.4*Math.sin(i*.058))
    if(lighting)lighting.lights[0][0]=Math.sin(i*.09)
    return stage.draw({elapsedMs:25*i})
  }
  const planes=Buffer.from(renderer.memory.buffer,scratch,scale===2?api.workBytes(scale):api.pixelBytes+1088)
  return {ctx,start:()=>step(0),step,planes,stats(){
    const {frames,batch,rows,prefix}=stage.stats()
    return {frames,draws:batch.draws,rows,prefix}
  },dispose(){stage.dispose();if(lighting)pass.dispose()}}
}

function finish(p,count){
  const s=p.stats()
  assert.equal(s.frames,count)
  assert.equal(p.ctx.traffic.flushes,count)
  return s
}
async function verify(name,scale,assets){
  const a=await open(name,scale,0,assets,true),b=await open(name,scale,1,assets,true)
  try{
    for(let i=0;i<frames;i++){
      for(const p of [a,b])if(i)p.step(i);else assert(await p.start())
      assert(view(a.ctx.pixels).equals(view(b.ctx.pixels)),'color '+i)
      if(a.planes){
        assert(a.planes.equals(b.planes),'samples '+i)
        assert(a.stats().rows.every(row=>row===Math.floor(1.5*i)%150))
      }
      assert.deepEqual(a.stats().rows,b.stats().rows)
    }
    const results=[a,b].map(p=>finish(p,frames))
    assert.deepEqual(a.ctx.traffic,b.ctx.traffic)
    assert.equal(a.ctx.traffic.putBytes,frames*480*352*4)
    const hits=['hold','small'].includes(name)?frames-3:0
    assert.equal(results[1].prefix?.hits??0,hits)
    assert.equal(results[0].draws,frames*(name==='twins'?1:2))
    assert.equal(results[1].draws,results[0].draws-hits)
    return {results,traffic:a.ctx.traffic}
  }finally{await a.dispose();await b.dispose()}
}

async function measure(name,scale,variant,assets){
  const begin=now(),p=await open(name,scale,variant,assets,false)
  try{
    const firstTick=cpu(),first=now()
    assert(await p.start())
    const setupMs=first-begin,firstMs=now()-first,firstThread=cpu()-firstTick
    for(let i=1;i<=warm;i++)p.step(i)
    const times=[],tick=cpu(),start=now()
    for(let i=warm+1;i<=warm+frames;i++){
      const at=now()
      p.step(i)
      times.push(now()-at)
    }
    const wall=(now()-start)/frames,thread=(cpu()-tick)/frames
    const work=finish(p,1+warm+frames)
    times.sort((a,b)=>a-b)
    return {setupMs,firstMs,firstThread,wall,thread,p50:median(times),p95:times[Math.ceil(.95*frames)-1],work}
  }finally{await p.dispose()}
}
const results=[]
for(const scale of [1,2]){
  const assets=gymAssets(undefined,scale)
  for(const name of cases){
    const load=[loadavg()],check=await verify(name,scale,assets),pairs=[]
    for(let n=0;n<rounds;n++){
      const pair=[]
      for(const v of n%2?[1,0]:[0,1])pair[v]=await measure(name,scale,v,assets)
      pairs.push(pair)
      load.push(loadavg())
    }
    const summary={}
    if(rounds)for(const k of ['setupMs','firstMs','firstThread','thread','wall','p50','p95']){
      const changes=pairs.map(([a,b])=>100*(b[k]/a[k]-1))
      summary[k]={medians:[0,1].map(v=>median(pairs.map(p=>p[v][k]))),
        change:median(changes),byOrder:[0,1].map(v=>median(changes.filter((_,i)=>i%2===v)))}
    }
    results.push({name,scale,load,check,pairs,summary})
  }
}
console.log(JSON.stringify(report('stage-mixed',{startedAt,warm,frames,rounds,smoke,logicalCpus:availableParallelism(),
  hz:40,width:480,height:352,concurrency:1,results})))
