import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {readBenchmarks,checkArchive} from './bench-all.mjs'
import {report} from './bench-report.mjs'

test('archive verifies host metadata, timed rows and all referenced payloads without repairing drift',t=>{
  const dir=mkdtempSync(join(tmpdir(),'mono3d archive-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const path=file=>join(dir,file)
  const put=(file,data)=>writeFileSync(path(file),JSON.stringify(data))
  mkdirSync(path('playback'))
  const shot=(benchmark,fields)=>report(benchmark,{...fields,revision:'head'})
  const horse=shot('horse-cpu',{rows:[1]})
  put('horse.json',horse)
  put('paired.json',shot('paired-runtime',{results:[1],baselineRevision:'base'}))
  put('sequence.json',shot('sequence',{rows:[1]}))
  put('reuse.json',shot('eye-reuse',{results:[{rgbaDiff:0,depthDiff:0,verifiedFramesPerMode:1}]}))
  const fixed={},wall={}
  for(const scene of ['switch','turn','original']){
    fixed[scene]={rgbaCompared:2,rgbaDiff:0}
    put('playback/'+scene+'-frames.json',[1])
    put('playback/'+scene+'-pairs.json',[2])
  }
  for(const mode of ['r2','b']){
    wall[mode]={stats:{submit:{count:1},overflow:false}}
    put('playback/'+mode+'-node-timers.json',[3])
  }
  put('playback/summary.json',shot('eye-playback',{fixed,wall}))
  const inputs=readBenchmarks(dir)
  assert.equal(inputs.files.length,13)
  assert.equal(inputs.baselineRevision,'base')
  put('manifest.json',shot('mono3d-local',{inputs}))
  assert.deepEqual(checkArchive(dir).inputs,inputs)
  const cli=fileURLToPath(new URL('./bench-all.mjs',import.meta.url))
  assert.deepEqual(JSON.parse(execFileSync(process.execPath,[cli,'--check',dir])).inputs,inputs)
  put('horse.json',{...horse,cpu:'other CPU'})
  assert.throws(()=>checkArchive(dir),/cpu/)
  put('horse.json',horse)
  const timer='playback/b-node-timers.json'
  put(timer,[3,4])
  assert.throws(()=>readBenchmarks(dir))
  put(timer,[4])
  assert.throws(()=>checkArchive(dir),/archive changed/)
  assert.equal(readFileSync(path(timer),'utf8'),'[4]')
  rmSync(path(timer))
  assert.throws(()=>checkArchive(dir),/ENOENT/)
})
