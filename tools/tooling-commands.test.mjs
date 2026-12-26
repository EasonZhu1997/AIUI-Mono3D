import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {existsSync,mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {buildAssets,writeAssets} from './assets.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
const read=path=>JSON.parse(readFileSync(path))
const {scripts}=read(join(root,'package.json'))
function workspace(t){
  const cwd=mkdtempSync(join(tmpdir(),'mono3d local cli-'))
  t.after(()=>rmSync(cwd,{recursive:true,force:true}))
  const path=name=>join(cwd,name)
  const run=(name,...args)=>{
    const [,file]=scripts[name].match(/^node (tools\/[\w./-]+\.mjs)$/)
    return execFileSync(process.execPath,[join(root,file),...args],{
      cwd,encoding:'utf8',stdio:'pipe',env:{...process.env,AIX_CLI:path('absent')}
    })
  }
  return {run,path,cwd}
}

test('four local entry points validate arguments before creating anything',t=>{
  const {run,cwd}=workspace(t)
  for(const [name,args] of Object.entries({
    'bench:all':['out'],'trace:analyze':['trace','0'],'inspect:all':['out','pack','v1'],'dist:local':['out','unknown']
  })){
    assert(run(name,'--help').includes('npm run '+name))
    assert.throws(()=>run(name,...args),new RegExp('npm run '+name))
    assert.throws(()=>run(name,'--unexpected'),new RegExp('npm run '+name))
  }
  assert.throws(()=>run('bench:all','out','missing-source'),/ENOENT/)
  assert.deepEqual(readdirSync(cwd),[])
  writeFileSync(join(cwd,'keep'),'unchanged')
  assert.throws(()=>run('dist:local','.'),/EEXIST/)
  assert.deepEqual(readdirSync(cwd),['keep'])
  assert.equal(readFileSync(join(cwd,'keep'),'utf8'),'unchanged')
})

test('inspect:all checks pack pins and sidecars before an explicit, separate local review',t=>{
  const {run,path}=workspace(t)
  const pack=buildAssets({version:'v1',assets:{clip:new Uint8Array([7,8,9])}})
  writeAssets(path('pack'),pack,{http:true})
  const inspect=(out='out',v='v1')=>run('inspect:all',out,'pack',v,'--sample','--http')
  assert.throws(()=>inspect('out','v2'),/version mismatch/)
  assert(!existsSync(path('out')))
  const summary=JSON.parse(inspect())
  assert.deepEqual(read(path('out/assets.json')),summary)
  assert.equal(summary.assets.rawBytes,3)
  assert(summary.assets.brBytes&&summary.assets.gzipBytes&&summary.at&&summary.cpu)
  assert.equal(summary.review.source,'sample')
  assert.equal(read(path('out/report.json')).length,2)
  for(const name of ['index.html','report.csv','LICENSE'])assert(readFileSync(path('out/'+name)).length>0)
  assert.throws(()=>inspect(),/new output/)
  const [hash]=pack.chunks.keys()
  writeFileSync(path('pack/'+hash+'.bin'),Buffer.from([7,8,1]))
  assert.throws(()=>inspect('bad'),/Invalid sidecar/)
  assert.throws(()=>run('inspect:all','bad','pack','v1','--sample'),/SHA-256 mismatch/)
  assert(!existsSync(path('bad')))
  assert.deepEqual(read(path('out/assets.json')),summary)
})

test('trace:analyze preserves historical counts and refuses to replace an existing output',t=>{
  const {run,path}=workspace(t)
  const file=join(root,'tools/rg-trace/data/fixed30.json.gz')
  const trace=()=>run('trace:analyze','--report','old.json','historic-fixed30','--work',file,'120','180')
  const result=JSON.parse(trace()),record=read(path('old.json'))
  assert.deepEqual(record.analysis,result)
  assert.equal(record.sha256,createHash('sha256').update(readFileSync(file)).digest('hex'))
  assert(record.at&&record.cpu&&record.label==='historic-fixed30')
  assert.deepEqual([result.full.changes,result.ranges[0].changes,result.ranges[0].submitted],[5565,1500,1800])
  assert.throws(trace,/EEXIST/)
  assert.throws(()=>run('trace:analyze',file,'bad','x'),/npm run trace:analyze/)
  assert.deepEqual(read(path('old.json')),record)
})
