// Exercise the actual offline builder and page bodies in this one process.
import assert from 'node:assert/strict'
import test from 'node:test'
import {createHash} from 'node:crypto'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Clock,plane} from '../playback-fixtures.mjs'
import {fitInkPage} from '../bundle.mjs'
import {instrumentEye} from './eye-probe.mjs'

async function build(root,profile,trace,...flags){
  const id=profile+(trace?'-trace':'')+flags.join('')
  const dir=join(root,id)
  const args=process.argv
  let probeInput
  try{
    process.argv=[...args.slice(0,2),'--eye-v3',dir,'zh',profile,...trace?['--trace']:[],...flags]
    const build=await import('../misa-360.mjs?fixture='+id)
    probeInput=build.probeInput
  }finally{process.argv=args}
  const ink=readFileSync(join(dir,'pages/index/index.ink'),'utf8')
  assert(Buffer.byteLength(ink)<=131072)
  const wasm=readFileSync(join(dir,'assets/misa360.wasm'))
  return {ink,wasm,probeInput}
}
async function start({ink,wasm}){
  const body=ink.split('<script setup>')[1].split('</script>')[0]
    .replace(/^import .+$/gm,'').replace('export default {','return {')
  const launch=Function('wx','model','performance','setTimeout','clearTimeout','console','WebAssembly',body)
  const host=new Clock(),ctx=plane(),make=ctx.createImageData,logs=[]
  const state={attempts:0,completed:0,after:null,before:null}
  const runtime={async instantiate(...args){
    const result=await WebAssembly.instantiate(...args)
    state.digest=createHash('sha256').update(args[0]).digest('hex')
    state.memory=result.instance.exports.memory
    return result
  }}
  const page=launch({createCanvasContext:()=>ctx},{arrayBuffer:()=>wasm},host,
    host.setTimeout.bind(host),host.clearTimeout.bind(host),{log:x=>logs.push(x)},runtime)
  ctx.createImageData=(...args)=>{
    const pic=make(...args),data=pic.data,set=data.set
    const write=function(...args){
      state.attempts++
      if(state.fail)throw Error('injected copy failure')
      set.apply(this,args)
      state.completed++
      state.after?.()
    }
    Object.defineProperty(data,'set',{get(){state.before?.();return write}})
    return pic
  }
  page.setData=delta=>Object.assign(page.data,delta)
  page.onShow()
  if(page.open)await page.open()
  else await page.onReady()
  assert(page.loop&&host.timer)
  return {host,page,ctx,state,logs}
}

test('timed uses the full R2 turn kernel only by explicit request',async t=>{
  const root=mkdtempSync(join(tmpdir(),'eye-turn-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const base=await build(root,'timed',true,'--turn-hz=30')
  const trial=await build(root,'timed',true,'--turn-hz=30','--turn-kernel')
  assert.equal(base.ink,trial.ink)
  assert.match(trial.ink,/hz:44,turnHz:30/)
  const a=await start(base),b=await start(trial)
  try{
    assert.equal(a.state.digest,'5bb6049e28b71df0780952058571de844a4c8fd0a31c249c03c6c586c5cef2cb')
    assert.equal(b.state.digest,'8520554b673e8065808eb4fc067d9cce5cdc59773b93fa7114af1755bf1abd02')
    t.diagnostic(JSON.stringify({base:a.state.digest,optional:b.state.digest,bytes:trial.wasm.length}))
    for(const run of [a,b])run.page.onKeyUp({code:'Enter',preventDefault(){}})
    for(let i=0;i<8;i++){
      for(const run of [a,b])run.host.wake(i*6000+120)
      assert.equal(a.page.data.name,b.page.data.name)
      assert.equal(a.page.yaw,b.page.yaw)
      assert.equal(a.ctx.flushes,b.ctx.flushes)
      assert(Buffer.from(a.ctx.bytes.buffer).equals(Buffer.from(b.ctx.bytes.buffer)))
      for(const offset of [280000,960000]){
        const plane=run=>Buffer.from(run.state.memory.buffer,offset,480*352*4)
        assert(plane(a).equals(plane(b)))
      }
    }
    assert(a.ctx.flushes>=9)
  }finally{a.page.onUnload();b.page.onUnload()}
  await assert.rejects(build(root,'b',false,'--turn-kernel'),/node tools/)
})

test('direct trace preserves turn and duty controls in the generated page',async t=>{
  const root=mkdtempSync(join(tmpdir(),'eye-direct-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  await assert.rejects(build(root,'r2',true,'--turn-hz=41'),/turn-hz/)
  await assert.rejects(build(root,'r2',true,'--duty-limit=1.1'),/duty-limit/)
  for(const profile of ['r2','r2-zoom','b']){
    for(const flags of [['--turn-hz=30'],['--duty-limit=0.8'],['--duty-limit=0.8','--turn-hz=30']]){
      const spec=await build(root,profile,true,...flags)
      const expected='buffered:false,trace:eyeProbe'+(flags.includes('--duty-limit=0.8')?',dutyLimit:0.8':'')+
        (flags.includes('--turn-hz=30')?',turnHz:30,turning:()=>!!this.turn':'')
      assert.equal(spec.ink.split(expected+',host:inkTiming(this,probeTiming())})').length,2)
      const {host,page,ctx}=await start(spec)
      host.wake()
      assert(ctx.flushes&&page.trace)
      page.onUnload()
      assert(!host.timer)
    }
  }
})

for(const profile of ['b','timed'])test('count actual '+profile+' transfers, including guard and hit paths',async t=>{
  const root=mkdtempSync(join(tmpdir(),'eye-copies-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const normal=await build(root,profile,false),trace=await build(root,profile,true)
  const plain=await start(normal),debug=await start(trace)
  assert(!normal.ink.includes('eyeProbe'))
  assert(normal.wasm.equals(trace.wasm))
  let hits=0,misses=0
  for(let i=0;i<240;i++){
    assert.equal(debug.host.timer.at,plain.host.timer.at)
    const n=debug.ctx.flushes,c=debug.state.completed,old=debug.page.trace.snapshot()
    debug.host.wake()
    plain.host.wake()
    const snap=debug.page.trace.snapshot(),copied=debug.state.completed-c
    assert.equal(snap.summary.copy.count,debug.state.attempts,'copy at wake '+i)
    assert.equal(debug.state.completed,plain.state.completed)
    assert.equal(debug.ctx.flushes,plain.ctx.flushes)
    assert(Buffer.from(debug.ctx.bytes.buffer).equals(Buffer.from(plain.ctx.bytes.buffer)))
    if(debug.ctx.flushes===n)continue
    if(snap.hits>old.hits){hits++;assert.equal(copied,0)}
    else{misses++;assert.equal(copied,1)}
  }
  assert(hits>0&&misses>0)
  t.diagnostic(JSON.stringify({profile,hits,misses,copies:debug.state.completed,flushes:debug.ctx.flushes}))
  for(const x of [plain,debug])x.page.onUnload()
  assert.equal(plain.logs.length,0)
  assert.equal(debug.host.timer,null)
  // Mutate the actual input to the probe. The final fitInkPage pass may
  // have removed the indentation that distinguishes the guarded sites.
  assert.equal(fitInkPage(instrumentEye(trace.probeInput,profile==='timed'),profile),trace.ink)
  for(const [label,change] of [
    ['missing',s=>s.replace('          copy.call(data,this.region)','')],
    ['duplicate',s=>s.replace('      copy.call(data,this.pixels)','$&\n$&')],
    ['changed',s=>s.replace('copy.call(data,this.pixels)','copy.call(data, this.pixels)')],
    ['comment',s=>s.replace('    data.set(strip.view,start)','/*\n$&\n*/')],
    ['wrong owner',s=>s.replace('const copy=data.set','const copy=pic.data.set')]
  ]){
    const bad=change(trace.probeInput)
    assert.notEqual(bad,trace.probeInput)
    assert.throws(()=>instrumentEye(bad,profile==='timed'),/eye copy site/,label)
  }
  for(const what of ['pressure-before','pressure-after','grow-after','unload-before','unload-after','throw']){
    const x=await start(trace)
    for(let i=0;i<6;i++)x.host.wake()
    const before=x.state.completed,old=x.state.memory.buffer,attemptsBefore=x.state.attempts
    const recorder=x.page.trace,initial=recorder.snapshot().summary.copy.count
    const trigger=()=>{
      x.state.before=x.state.after=null
      if(what.startsWith('pressure'))x.page.onMemoryWarning()
      else if(what.startsWith('unload'))x.page.onUnload()
      else x.state.memory.grow(0)
    }
    if(what==='throw')x.state.fail=true
    else x.state[what.endsWith('before')?'before':'after']=trigger
    x.host.wake()
    const completed=x.state.completed-before
    const observed=recorder.snapshot().summary.copy.count-initial
    const attempts=x.state.attempts-attemptsBefore
    assert.equal(completed,what.endsWith('before')||what==='throw'?0:1)
    assert.equal(observed,attempts,what)
    if(what.startsWith('grow'))assert.notEqual(x.state.memory.buffer,old)
    if(what.startsWith('unload')){
      assert.equal(x.host.timer,null)
      const end=x.logs.filter(line=>line.startsWith('M3D summary '))
      assert.equal(end.length,1)
      assert.equal(JSON.parse(end[0].slice(12)).summary.copy.count,x.state.attempts)
    }else if(what==='throw'){
      const stats=x.page.loop.stats()
      assert.equal(stats.consecutiveFailures,1)
      assert.equal(stats.lastError.message,'injected copy failure')
      if(profile==='timed')assert.equal(stats.errors,1)
      x.state.fail=false
      x.host.wake()
      assert.equal(x.page.loop.stats().consecutiveFailures,0)
    }else x.host.wake()
    t.diagnostic(JSON.stringify({what,attempts,completed,observed}))
    x.page.onUnload()
    assert.equal(x.host.timer,null)
  }
})
