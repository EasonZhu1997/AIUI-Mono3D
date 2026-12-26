import test from 'node:test'
import assert from 'node:assert/strict'
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'

test('the demo builder rejects unsupported or missing imports before replacing any output',t=>{
  const cwd=mkdtempSync(join(tmpdir(),'mono3d-demo-'))
  t.after(()=>rmSync(cwd,{recursive:true,force:true}))
  for(const name of ['assets','assets/brand','tools','examples','lib'])mkdirSync(join(cwd,name))
  symlinkSync(new URL('../examples/characters',import.meta.url),join(cwd,'examples/characters'),'junction')
  for(const file of ['tools/demo.mjs','tools/bundle.mjs','assets/mono3d.wasm','tools/horse-kernel.mjs',
    'package.json','assets/brand/mark.svg','assets/brand/mono3d-dark.svg','demo.html',
    'examples/replay.js','examples/replay.ink.in','examples/lab.html.in','examples/orbit.js',
    'examples/tubes.js','lib/mono3d.js','lib/matrix.js','lib/pacing.js','lib/tubes.js']){
    const src=new URL('../'+file,import.meta.url)
    if(existsSync(src))copyFileSync(src,join(cwd,file))
  }
  const run=()=>spawnSync(process.execPath,['tools/demo.mjs'],{cwd,encoding:'utf8'})
  const initial=run()
  assert.equal(initial.status,0,initial.stderr)
  const replay=join(cwd,'examples/replay.js')
  const source=readFileSync(replay,'utf8')
  const outputs=['index.html','recording.html','recording.ink'].map(f=>join(cwd,f))
  for(const file of outputs)writeFileSync(file,'previous')
  for(const statement of ["import {transform as T} from '../lib/matrix.js'",
    "import {transform} from './missing.js'","import {renamed} from '../lib/matrix.js'"]){
    writeFileSync(replay,statement+'\n'+source)
    const result=run()
    assert.notEqual(result.status,0)
    assert.match(result.stderr,/examples\/replay\.js/)
    for(const file of outputs)assert.equal(readFileSync(file,'utf8'),'previous')
  }
  writeFileSync(replay,source)
  writeFileSync(join(cwd,'demo.html'),'missing horse kernel')
  const result=run()
  assert.notEqual(result.status,0)
  assert.match(result.stderr,/Expected one horse kernel/)
  for(const file of outputs)assert.equal(readFileSync(file,'utf8'),'previous')
})
