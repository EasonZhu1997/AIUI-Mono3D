import test from 'node:test'
import assert from 'node:assert/strict'
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {runInNewContext} from 'node:vm'
import {bundleModules} from './bundle.mjs'

test('multiline imports keep live aliases, reject missing exports and forbid writes',()=>{
  function bundle(source){
    const files={'entry.js':source,'state.js':
      'export let sum=1; export {sum as total}; export var delta=2; export function step(){sum+=delta}'}
    return bundleModules(Object.keys(files),[],{load:file=>files[file]})
  }
  const header="import {\n  total as n,\n  step as advance,\n} from './state.js'\n"
  const code=bundle(header+'export function read(){advance();return n}')
  assert.equal(runInNewContext(code+'\n[read(),read()].join()'),'3,5')
  for(const [bad,message] of [[header.replace('total','typo'),/unresolved import: typo/],
    [header+'n++',/assignment/],[header.replace('as advance','as n'),/already been declared/],
    [header+"const lazy=()=>import('./state.js')",/dynamic import/]]){
    assert.throws(()=>bundle(bad),error=>{
      assert.match(error.message,/entry\.js/)
      assert.match(error.message,message)
      return true
    })
  }
})

test('the demo builder rejects unsupported or missing imports before replacing any output',t=>{
  const cwd=mkdtempSync(join(tmpdir(),'mono3d-demo-'))
  t.after(()=>rmSync(cwd,{recursive:true,force:true}))
  for(const name of ['assets','assets/brand','tools','examples'])mkdirSync(join(cwd,name))
  for(const name of ['lib','examples/characters','tools/vendor'])
    symlinkSync(new URL('../'+name,import.meta.url),join(cwd,name),'junction')
  for(const file of ['tools/demo.mjs','tools/bundle.mjs','tools/gym-bundle.mjs','tools/gym-entry.mjs','assets/mono3d.wasm','tools/horse-kernel.mjs',
    'package.json','tools/profiles.mjs','tools/profiles.json','tools/quality-input.mjs','assets/brand/mark.svg','assets/brand/mono3d-dark.svg','demo.html',
    'examples/replay.js','examples/replay.ink.in','examples/lab.html.in','examples/orbit.js',
    'examples/tubes.js']){
    const src=new URL('../'+file,import.meta.url)
    if(existsSync(src))copyFileSync(src,join(cwd,file))
  }
  const run=()=>spawnSync(process.execPath,['tools/demo.mjs'],{cwd,encoding:'utf8'})
  const initial=run()
  assert.equal(initial.status,0,initial.stderr)
  const replay=join(cwd,'examples/replay.js')
  const source=readFileSync(replay,'utf8')
  const outputs=['index.html','recording.html','recording.ink','gym-engine.js','gym-engine.js.map',
    'gym-data.js','gym-assets.js','gym-legacy.js','gym-viewer.js'].map(f=>join(cwd,f))
  for(const file of outputs)assert.ok(existsSync(file),file)
  for(const file of outputs)writeFileSync(file,'previous')
  for(const statement of ["import T from '../lib/matrix.js'",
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
