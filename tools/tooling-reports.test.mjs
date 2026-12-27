import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Script} from 'node:vm'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {buildAssets,writeAssets} from './assets.mjs'
import {inspectAssets} from './inspect/assets.mjs'
import {readTrace} from './rg-trace/analyze.mjs'
import {timeline,timelineHTML} from './rg-trace/timeline.mjs'
import {median,report} from './bench-report.mjs'

function temporary(t){
  const dir=mkdtempSync(join(tmpdir(),'mono3d-reports-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return dir
}
test('invalid levels, modified manifests and mutated chunks fail before creating the output',t=>{
  const output=join(temporary(t),'assets')
  const make=()=>buildAssets({version:'r1',chunkBytes:2,assets:{run:Buffer.from('abcdef')}})
  for(const options of [{brQuality:12},{gzipLevel:-1},{brQuality:2.5}])
    assert.throws(()=>writeAssets(output,make(),options),/quality/)
  for(const corrupt of [
    pack=>pack.chunks.set('../extra',Buffer.of(1)),
    pack=>pack.chunks.values().next().value.fill(0),
    pack=>pack.manifest.assets[0].chunks.reverse(),
    pack=>pack.manifest.assets[0].bytes++
  ]){
    const pack=make()
    corrupt(pack)
    assert.throws(()=>writeAssets(output,pack),/Unreferenced|SHA-256|length/)
    assert.equal(existsSync(output),false)
  }
})
test('HTTP report matches independent decode, including reused chunks and short source boundaries',t=>{
  const dir=temporary(t),spec=join(dir,'in.json'),output=join(dir,'pack')
  writeFileSync(spec,JSON.stringify({version:'r1',chunkBytes:3,assets:{a:['short','long'],b:'long'}}))
  writeFileSync(join(dir,'short'),'hi')
  writeFileSync(join(dir,'long'),'test')
  const result=JSON.parse(execFileSync(process.execPath,[fileURLToPath(new URL('./assets.mjs',import.meta.url)),
    spec,output,'--http','--report','--br-quality','1','--gzip-level','9']))
  const {brBytes,gzipBytes,brQuality,gzipLevel}=result.compression
  assert.deepEqual([brQuality,gzipLevel],[1,9])
  assert.deepEqual(inspectAssets(output,'r1',{http:true}),{version:'r1',assets:2,chunks:3,rawBytes:6,brBytes,gzipBytes})
  assert.throws(()=>inspectAssets(output,'r2'),/version/)
  const {chunks}=JSON.parse(readFileSync(join(output,'manifest.json'))).assets[0]
  const file=join(output,chunks[0].sha256+'.bin')
  writeFileSync(file+'.br',Buffer.of(0))
  assert.throws(()=>inspectAssets(output,'r1',{http:true}))
  writeFileSync(file,'HI')
  assert.throws(()=>inspectAssets(output,'r1'),/SHA-256/)
})
test('RG 91 historical return totals, late change, worst rolling second and p95 survive aggregation',()=>{
  const trace=readTrace(new URL('rg-trace/data/continuous-91.json.gz',import.meta.url))
  const data=timeline(trace)
  assert.deepEqual([data.submitted,data.changes,data.late,data.hits,data.p95GapUs],[42415,42354,1,28194,61381])
  assert.deepEqual(data.worst1s,{fromUs:453590253,count:13})
  assert.equal(data.bins.length,1260)
  for(const key of ['hits','changes','submitted'])
    assert.equal(data.bins.reduce((sum,b)=>sum+b[key],0),data[key])
  const html=timelineHTML({...data,sha256:'</script><script>throw 0</script>'})
  assert.doesNotMatch(html,/throw 0<\/script>|https?:\/\/(?!www.w3.org)|fetch\(/)
  new Script(html.split('<script>')[1].split('</script>')[0])
})
test('benchmarks report host context and medians without hard-coded time budgets',()=>{
  assert.equal(median([100,1,3]),3)
  assert.equal(median([100,1,4,2]),3)
  const row=report('sample',{value:12})
  assert.equal(row.node,process.version)
  assert.equal(row.platform,process.platform)
  assert.ok(Number.isFinite(Date.parse(row.at)))
})
