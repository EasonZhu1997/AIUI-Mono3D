import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {trend} from './perf-trend.mjs'

const host={format:1,node:'24',platform:'linux',arch:'x64',cpu:'test',release:'1'}
const horse=p95=>({...host,benchmark:'horse-cpu',width:480,height:352,vertices:27458,triangles:53080,
  rows:[{view:'body',sample:'1x1',frames:72,median_ms:1,p95_ms:p95}]})

test('relative trends enforce only strictly over 20%, and only on request',t=>{
  for(const [value,status] of [[110,'ok'],[111,'warn'],[120,'warn'],[121,'fail'],[50,'ok']])
    assert.equal(trend(horse(100),horse(value)).status,status)
  // Decimal milliseconds can be a few floating-point units above an exact boundary.
  assert.equal(trend(horse(1),horse(1.1)).status,'ok')
  assert.equal(trend(horse(1.5),horse(1.8)).status,'warn')
  assert.equal(trend(horse(1.5),horse(1.800001)).status,'fail')
  const dir=mkdtempSync(join(tmpdir(),'mono3d-trend-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  for(const n of [100,120,121])writeFileSync(join(dir,String(n)),JSON.stringify(horse(n)))
  const run=(...args)=>spawnSync(process.execPath,[fileURLToPath(new URL('./perf-trend.mjs',import.meta.url)),
    '100',...args],{cwd:dir,encoding:'utf8'})
  const advisory=run('121')
  assert.equal(advisory.status,0,advisory.stderr)
  assert.equal(JSON.parse(advisory.stdout).status,'fail')
  assert.equal(run('120','--enforce').status,0)
  assert.equal(run('121','--enforce').status,1)
})
test('discard malformed and incomparable workloads instead of reporting a pass',()=>{
  for(const other of [horse(NaN),horse(0),{...horse(1),cpu:'different'},{...horse(1),width:320},
    {...horse(1),rows:[]},{...horse(1),rows:horse(1).rows.concat(horse(1).rows)}])
    assert.throws(()=>trend(horse(1),other))
  const both={cpuMs:3,wallMs:4}
  const reuse=(rgbaDiff=0)=>({...host,benchmark:'eye-reuse',pairs:6,results:[
    {scene:'orbit',verifiedFramesPerMode:384,rgbaDiff,depthDiff:0,on:both,off:both}]})
  assert.equal(trend(reuse(),reuse()).metrics.length,4)
  assert.throws(()=>trend(reuse(),reuse(1)),/RGBA/)
})
test('submission rate comes from elapsed wall time, with the opposite direction to gap and draw cost',()=>{
  function wall(count,spanMs,overflow=false){
    const mode={stats:{overflow,spanMs,submit:{count,p95GapMs:25},p95DrawMs:1}}
    return {...host,benchmark:'eye-playback',width:480,height:352,hz:44,sourceHz:60,kernels:{r2:'a',b:'b'},
      wall:{r2:mode,b:mode}}
  }
  const a=wall(220,5000)
  assert.equal(trend(a,wall(110,2500)).status,'ok')
  const m=trend(a,wall(110,5000)).metrics[0]
  assert.deepEqual([m.before,m.after,m.changePercent,m.status],[44,22,-50,'fail'])
  assert.throws(()=>trend(a,wall(220,5000,true)),/Truncated/)
  assert.throws(()=>trend(a,wall(220,0)),/spanMs/)
})
