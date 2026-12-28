// Compare the generated eye-v3 page with its diagnostic twin. Offline Node
// timings include the real Wasm paint and a simulated 480×352 upload. They
// exclude page creation, verification, log drainage and any host compositor.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Clock,plane} from '../playback-fixtures.mjs'
import {compare} from '../gym-stats-bench.mjs'

const [profile='r2',frames='240',pairs='12',...extra]=process.argv.slice(2)
const count=Number(frames),rounds=Number(pairs)
if(!['timed','r2'].includes(profile)||!Number.isInteger(count)||count<30||count>1000||
   !Number.isInteger(rounds)||rounds<2||rounds%2||rounds>100||extra.length)
  throw Error('Expected [timed|r2] [30..1000 frames] [2,4,...100 pairs]')
const digest=data=>createHash('sha256').update(data).digest('hex')
const root=mkdtempSync(join(tmpdir(),'mono3d-stalls-'))
function build(mode){
  const dir=join(root,mode)
  execFileSync(process.execPath,['tools/misa-360.mjs','--eye-v3',dir,'zh',profile,...mode==='on'?['--trace']:[]])
  const page=readFileSync(join(dir,'pages/index/index.ink'),'utf8')
  assert.equal(page.includes('M3D summary'),mode==='on')
  const script=page.split('<script setup>')[1].split('</script>')[0]
    .replace(/^import .+$/gm,'').replace('export default {','return {')
  const launch=Function('wx','model','performance','setTimeout','clearTimeout','console',script)
  const bytes=readFileSync(join(dir,'assets/misa360.wasm'))
  return {wasm:digest(bytes),ink:digest(page),launch,bytes}
}
async function measure({launch,bytes},verify){
  const host=new Clock(),ctx=plane(),hash=verify&&createHash('sha256')
  // Charge a real clock read, but advance source time deterministically.
  const clock={now(){performance.now();return host.now()}}
  const app=launch({createCanvasContext:()=>ctx},{arrayBuffer:()=>bytes},clock,
    host.setTimeout.bind(host),host.clearTimeout.bind(host),{log(){}})
  app.setData=data=>Object.assign(app.data,data)
  app.onShow()
  if(app.open)await app.open()
  else await app.onReady()
  try{
    const prior=ctx.flushes
    const start=performance.now()
    for(let i=0;i<count;i++){
      host.wake()
      if(verify)hash.update(String(host.now())+'|').update(ctx.bytes)
    }
    const ms=performance.now()-start
    const submits=ctx.flushes-prior
    assert(submits>0&&host.timer)
    if(app.trace){
      const report=app.trace.snapshot()
      assert.equal(report.submits,ctx.flushes)
      assert.equal(report.invalid+report.unknown+report.dropped,0)
    }
    return {msPerSubmit:ms/submits,elapsedMs:host.now(),submits,...verify&&{pixelTimeSha256:hash.digest('hex')}}
  }finally{app.onUnload();assert(!host.timer)}
}
try{
  const inputs={off:build('off'),on:build('on')}
  assert.equal(inputs.off.wasm,inputs.on.wasm)
  const control=await measure(inputs.off,true)
  const probe=await measure(inputs.on,true)
  assert.equal(probe.pixelTimeSha256,control.pixelTimeSha256)
  const results=[]
  for(let i=0;i<rounds;i++){
    const order=i%2?['on','off']:['off','on']
    const result={first:order[0]}
    for(const mode of order){
      const row=await measure(inputs[mode],false)
      assert.equal(row.submits,control.submits)
      assert.equal(row.elapsedMs,control.elapsedMs)
      result[mode]=row.msPerSubmit
    }
    results.push(result)
  }
  const {submits,elapsedMs,pixelTimeSha256}=control
  console.log(JSON.stringify({schema:'mono3d-stalls-bench/1',node:process.version,arch:process.arch,
    profile,rounds,count,submits,elapsedMs,pixelTimeSha256,wasmSha256:inputs.off.wasm,
    pageSha256:[inputs.off.ink,inputs.on.ink],mockDisplay:true,
    msPerSubmit:compare(results,x=>x),pairs:results},null,2))
}finally{rmSync(root,{recursive:true,force:true})}
