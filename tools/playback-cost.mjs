// node --expose-gc --no-concurrent-array-buffer-sweeping tools/playback-cost.mjs
//   OUT.json time|draw|audit|sample|alloc side|turn COUNT BASELINE_DIR
// "alloc" also needs --trace-gc-nvp > log. Parse with "OUT.json parse log".
// MONO3D_DIRECT=1 uses the plain page's RAF + timer route. The default
// uses createEyePlayback. MONO3D_PERF_LOCK is an optional shared directory.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdirSync,rmdirSync,readFileSync,writeFileSync} from 'node:fs'
import {setImmediate,setTimeout} from 'node:timers/promises'
import {countViews,traffic} from './playback-cost-fixture.mjs'
import {allocation,control,parseAllocations,sample} from './playback-allocation.mjs'

const [file,mode,scene,count,root]=process.argv.slice(2)
const lock=process.env.MONO3D_PERF_LOCK
const direct=process.env.MONO3D_DIRECT==='1'
const {loadEye,replay}=await import(direct?'./direct-cost-fixture.mjs':'./playback-cost-fixture.mjs')
const n=Number(count),warmup=600
const save=data=>writeFileSync(file,JSON.stringify(data,null,2)+'\n',{flag:'wx'})
const report={mode,scene,n,warmup,direct,node:process.version,v8:process.versions.v8,
  platform:process.platform,arch:process.arch,hz:48,id:6,zoom:.95,width:480,height:352,
  order:['baseline','current'],hostNative:null}
const pairs=scene==='turn'?250:1000

async function exclusive(run){
  if(!lock)return run()
  for(let i=0;;i++){
    try{mkdirSync(lock);break}
    catch(error){
      if(error.code!=='EEXIST'||i>=600)throw error
      await setTimeout(500)
    }
  }
  try{return await run()}
  finally{rmdirSync(lock)}
}

function stats(array){
  const sorted=array.slice().sort(),at=p=>sorted[Math.ceil(array.length*p)-1]
  return {mean:array.reduce((a,b)=>a+b,0)/array.length,p50:at(.5),p95:at(.95),p99:at(.99),max:at(1)}
}
function loop(p,size){for(let i=0;i<size;i++)p.step()}
function measure(p,durations,start,end){
  const cpu=process.threadCpuUsage(),begin=performance.now()
  for(let i=start;i<end;i++){
    const t=performance.now()
    p.step()
    durations[i]=(performance.now()-t)*1000
  }
  const wallMs=performance.now()-begin,{user,system}=process.threadCpuUsage(cpu)
  return {wallMs,cpuUs:user+system,user,system}
}
function drawMeter(){
  const wall=new Float64Array(n),cpu=new Float64Array(n)
  let t,c,index=0
  const trace={now:()=>performance.now(),submit(){},span(key){
    if(key==='sample'){c=process.threadCpuUsage();t=performance.now()}
    if(key==='draw'){
      wall[index]=(performance.now()-t)*1000
      const {user,system}=process.threadCpuUsage(c)
      cpu[index++]=user+system
    }
  }}
  return {trace,reset(){index=0},report(){
    assert.equal(index,n,'Missing draw spans')
    return {wallUs:stats(wall),threadUs:stats(cpu)}
  }}
}
async function memory(){
  await setImmediate()
  global.gc()
  const {heapUsed,arrayBuffers}=process.memoryUsage()
  return {heapUsed,arrayBuffers}
}

async function timed(arms){
  assert.ok(process.execArgv.includes('--no-concurrent-array-buffer-sweeping')&&global.gc)
  const spans=mode==='draw',meters=arms.map(()=>spans?drawMeter():null)
  const durations=arms.map(()=>new Float64Array(n)),blocks=[]
  const before=await exclusive(memory)
  let players=await exclusive(()=>arms.map((arm,i)=>replay(arm,scene,{trace:meters[i]?.trace})))
  for(let start=0;start<warmup;start+=pairs){
    await exclusive(()=>{for(const p of players)loop(p,Math.min(pairs,warmup-start))})
  }
  report.initial=players.map(p=>p.check())
  for(const meter of meters)meter?.reset()
  for(let start=0;start<n;start+=pairs){
    const end=Math.min(n,start+pairs),first=blocks.length%2,ab=[]
    await exclusive(()=>{
      for(const i of [first,1-first])ab[i]=measure(players[i],durations[i],start,end)
    })
    blocks.push({start,end,first,ab})
    if(lock)await setTimeout(80)
  }
  report.final=players.map(p=>p.check())
  report.cacheBytesAfterDispose=players.map(p=>p.dispose())
  players=null
  const after=await exclusive(memory)
  report.pairRetention={before,after,heapUsed:after.heapUsed-before.heapUsed,
    arrayBuffers:after.arrayBuffers-before.arrayBuffers}
  report.blocks=blocks
  report.stepUs=durations.map(stats)
  if(spans){
    report.draw=meters.map(m=>m.report())
    const blank=drawMeter()
    for(let i=0;i<n;i++){blank.trace.span('sample');blank.trace.span('draw')}
    report.readOverhead=blank.report()
  }
}

async function audit(arms){
  // Hash the selected raw pose, unrounded camera and time, bounds and actual
  // packed receipts. These observers never run in timed/allocation passes.
  report.audit=[]
  for(const arm of arms){
    const counts=traffic(),input=createHash('sha256'),output=createHash('sha256')
    const row=new Float64Array(6),bounds=new Int32Array(4)
    let index=0
    const p=replay(arm,scene,{counts,observe(f,r,ctx){
      const t=index?index*1000/48+.001:0
      assert.equal(f.elapsedMs,t)
      assert.equal(f.row,Math.floor(t*60/1000+1e-6)%150)
      const expected=scene==='turn'?t*(Math.PI*24/180)/1000:0
      // The plain page advances in seconds and wraps degrees every turn.
      if(direct)assert.ok(Math.abs(Math.sin((f.yaw-Math.PI/2-expected)/2))<1e-7)
      else assert.equal(f.yaw,Math.PI/2+expected)
      index++
      row[0]=f.elapsedMs;row[1]=f.row;row[2]=f.yaw;row[3]=f.pitch;row[4]=f.zoom;row[5]=f.clip.id
      input.update(row).update(f.poseKey)
      bounds.set(ctx.bounds())
      output.update(bounds).update(ctx.upload)
    }})
    const cold=await exclusive(()=>countViews(()=>loop(p,warmup)))
    const initial=p.check(),coldTraffic={...counts},views={}
    for(let i=0;i<n;i+=pairs){
      const result=await exclusive(()=>countViews(()=>loop(p,Math.min(n-i,pairs))))
      for(const [key,total] of Object.entries(result))views[key]=(views[key]??0)+total
      if(lock)await setTimeout(80)
    }
    const final=p.check()
    assert.equal(final.hits,counts.hits)
    const steady=Object.fromEntries(Object.entries(counts).map(([k,v])=>[k,v-coldTraffic[k]]))
    report.audit.push({initial,final,cold,coldTraffic,views,steady,input:input.digest('hex'),
      receipts:output.digest('hex'),cacheBytesAfterDispose:p.dispose()})
  }
}
async function profile(arms){
  report.runs=[]
  const probe=async(label,run)=>mode==='sample'?sample(run):allocation(label,run)
  for(let rep=0;rep<3;rep++){
    const row={}
    for(const positive of [false,true]){
      const c=control(n,positive),name=positive?'array32':'shared'
      row[name]=await exclusive(()=>probe(rep+'-'+name,c.run))
      assert.equal(c.ring[(n-1)%64][0],positive?n-1:0)
    }
    for(const i of [rep%2,1-rep%2]){
      const p=replay(arms[i],scene)
      await exclusive(()=>loop(p,warmup))
      const label=report.order[i]
      const result=await exclusive(()=>probe(rep+'-'+label,()=>loop(p,n)))
      row[label]={...p.check(),cacheBytesAfterDispose:p.dispose(),result}
      if(lock)await setTimeout(80)
    }
    report.runs.push(row)
  }
}
if(mode==='parse')save(parseAllocations(readFileSync(scene,'utf8')))
else{
  assert.ok(['time','draw','sample','alloc','audit'].includes(mode))
  assert.ok(Number.isSafeInteger(n)&&n>=1&&root)
  const arms=await exclusive(async()=>[await loadEye(root),await loadEye('.')])
  assert.equal(arms[0].hash,arms[1].hash,'R2 kernels must match')
  report.r2=arms[0].hash
  if(mode==='time'||mode==='draw')await timed(arms)
  else if(mode==='audit')await audit(arms)
  else await profile(arms)
  save(report)
  if(mode==='audit')assert.deepEqual(report.audit[1],report.audit[0])
  if(report.final)assert.deepEqual(report.final[1],report.final[0])
}
