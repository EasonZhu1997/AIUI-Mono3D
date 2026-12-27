// Run existing benchmarks serially against a trusted local source snapshot.
// Only publish an archive manifest after all outputs pass readback.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {lstatSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {loadavg} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {report} from './bench-report.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
const series=[
  ['horse.json','horse-cpu','bench.mjs'],
  ['paired.json','paired-runtime','tools/compare-runtime.mjs'],
  ['reuse.json','eye-reuse','tools/reuse-bench.mjs'],
  ['sequence.json','sequence','tools/sequence-bench.mjs'],
  ['playback/summary.json','eye-playback','tools/playback-bench.mjs']
]

export function readBenchmarks(dir){
  const files=[]
  const read=file=>{
    const path=join(dir,file)
    assert.ok(lstatSync(path).isFile(),'Expected a regular benchmark file '+file)
    const data=readFileSync(path)
    files.push({file,bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')})
    return JSON.parse(data)
  }
  assert.ok(lstatSync(dir).isDirectory()&&lstatSync(join(dir,'playback')).isDirectory())
  const records=series.map(([file,benchmark])=>{
    const row=read(file)
    assert.equal(row.format,1,file)
    assert.equal(row.benchmark,benchmark,file)
    assert.ok(Number.isFinite(Date.parse(row.at)),file)
    return row
  })
  const [horse,paired,reuse,sequence,playback]=records
  const environment={}
  for(const key of ['version','platform','release','arch','node','cpu','revision']){
    assert.ok(Object.hasOwn(horse,key)&&((key==='revision'&&horse[key]===null)||horse[key]),key)
    for(const row of records)assert.equal(row[key],horse[key],key)
    environment[key]=horse[key]
  }
  for(const rows of [horse.rows,paired.results,reuse.results,sequence.rows])
    assert.ok(Array.isArray(rows)&&rows.length,'Missing benchmark rows')
  for(const item of reuse.results)
    assert.ok(item.rgbaDiff===0&&item.depthDiff===0&&item.verifiedFramesPerMode>0)
  for(const scene of ['switch','turn','original']){
    const frames=read('playback/'+scene+'-frames.json'),pairs=read('playback/'+scene+'-pairs.json')
    assert.ok(Array.isArray(frames)&&frames.length&&Array.isArray(pairs)&&pairs.length,scene)
    assert.equal(playback.fixed[scene].rgbaCompared,2*frames.length)
    assert.equal(playback.fixed[scene].rgbaDiff,0)
  }
  for(const mode of ['r2','b']){
    const timers=read('playback/'+mode+'-node-timers.json')
    assert.ok(Array.isArray(timers)&&timers.length,mode)
    assert.equal(playback.wall[mode].stats.submit.count,timers.length)
    assert.equal(playback.wall[mode].stats.overflow,false)
  }
  return {environment,baselineRevision:paired.baselineRevision,files}
}

export function checkArchive(dir){
  const entry=join(dir,'manifest.json')
  assert(lstatSync(entry).isFile())
  const manifest=JSON.parse(readFileSync(entry))
  assert.equal(manifest.format,1)
  assert.equal(manifest.benchmark,'mono3d-local')
  assert.deepEqual(manifest.inputs,readBenchmarks(dir),'Benchmark archive changed')
  for(const [key,value] of Object.entries(manifest.inputs.environment))assert.equal(manifest[key],value,key)
  return manifest
}

function collect(dir,baseline){
  const source=resolve(baseline)
  if(!lstatSync(join(source,'examples/horse.js')).isFile())throw Error('Expected trusted local baseline')
  mkdirSync(dir)
  const loads=[]
  for(const [file,benchmark,script] of series){
    loads.push({benchmark,load:loadavg()})
    console.error('Running',benchmark)
    const playback=benchmark==='eye-playback'
    const args=playback?[join(dir,'playback')]:benchmark==='paired-runtime'?[source,'--json']:['--json']
    const data=execFileSync(process.execPath,[script,...args],{cwd:root,
      stdio:['ignore',playback?'ignore':'pipe','inherit'],maxBuffer:8*1024*1024})
    if(!playback)writeFileSync(join(dir,file),data,{flag:'wx'})
  }
  const inputs=readBenchmarks(dir)
  const manifest=report('mono3d-local',{loads,loadEnd:loadavg(),inputs})
  writeFileSync(join(dir,'manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'})
  return checkArchive(dir)
}

// Early Node 22 lacks import.meta.main. argv keeps links that ESM resolves.
const entryURL=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(import.meta.main??(entryURL&&(entryURL===import.meta.url||import.meta.resolve(entryURL)===import.meta.url))){
  const [first,second,...rest]=process.argv.slice(2)
  const usage='npm run bench:all -- <new directory> <trusted local source> | --check <archive directory>'
  if(first==='--help'&&second===undefined){
    console.log(usage+'\nRuns five serial benchmarks, executing the supplied baseline. --check reads a finished archive only.')
    process.exit(0)
  }
  if(!first?.trim()||!second?.trim()||second.startsWith('-')||rest.length||first.startsWith('-')&&first!=='--check')
    throw Error(usage)
  const result=first==='--check'?checkArchive(resolve(second)):collect(resolve(first),second)
  console.log(JSON.stringify(result,null,2))
}
