import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,renameSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {verifyFiles,verifySingle} from './check-gym-offline.mjs'
import {checkInlinePage} from './bundle.mjs'

const env={...process.env}
delete env.MONO3D_LOCAL_GYM
const run=(tool,...args)=>execFileSync(process.execPath,
  [fileURLToPath(new URL(tool,import.meta.url)),...args],{encoding:'utf8',stdio:'pipe',env})

test('single-page reports omit local directories without weakening byte checks',t=>{
  const root=mkdtempSync(join(tmpdir(),'mono3d local # '))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const file=join(root,'体操 1.html'),bytes=Buffer.from('abc')
  writeFileSync(file,bytes)
  assert.deepEqual(verifySingle(file,bytes),[{file:'体操 1.html',bytes:3,
    sha256:'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'}])
  assert.throws(()=>verifySingle(file,Buffer.from('abd')),/Wrong SHA-256/)
  assert.throws(()=>verifySingle(file,Buffer.from('abcd')),/Wrong byte length/)
  assert.deepEqual(readFileSync(file),bytes)
})

test('standalone gym and starter CLIs reject a colliding viewer before writing anything',t=>{
  const root=mkdtempSync(join(tmpdir(),'mono3d inline '))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const src=file=>new URL('../'+file,import.meta.url)
  const path=file=>join(root,file)
  for(const dir of ['tools','examples/characters/misa-gym'])mkdirSync(path(dir),{recursive:true})
  for(const dir of ['tools/vendor','skills','examples/cube-lab','examples/characters/misa-taichi'])
    symlinkSync(src(dir),path(dir),'junction')
  for(const file of ['LICENSE','package.json','examples/characters/THREE-LICENSE.txt','tools/gym.mjs',
    'tools/bundle.mjs','tools/starter-projects.mjs','tools/create-starters.mjs'])copyFileSync(src(file),path(file))
  const bad='<script>function p95(){}\nlet p95=0</script>'
  writeFileSync(path('examples/characters/misa-gym/generate.mjs'),
    'export function gymProject(){}\nexport const gymOffline=()=>'+JSON.stringify(bad))
  const page=path('one.html'),out=path('starter')
  assert.throws(()=>run(path('tools/gym.mjs'),'--html',page),/p95.*already been declared/)
  assert.throws(()=>run(path('tools/create-starters.mjs'),out),/p95.*already been declared/)
  assert.ok(!existsSync(page)&&!existsSync(out))
  for(const input of ['','<script></script>','<script src="index.js"></script>',bad+bad])
    assert.throws(()=>checkInlinePage('fixture',input),/expected one inline/)
  assert.throws(()=>checkInlinePage('fixture','<script>import("x")</script>'),/dynamic import/)
})

test('copied gym builds verify against the current sources without repairing stale files',t=>{
  const root=mkdtempSync(join(tmpdir(),'mono3d verify '))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const dir=join(root,'dev'),page=join(root,'gym.html')
  const generated=JSON.parse(run('demo.mjs','--split',dir,'--manifest'))
  run('gym.mjs','--html',page,'ja')
  const report=JSON.parse(run('check-gym-offline.mjs','--split',dir,'--single',page,'--lang','ja'))
  assert.deepEqual(report.split,generated.files)
  assert.equal(report.single[0].file,'gym.html')
  assert.equal(report.single[0].bytes,readFileSync(page).length)
  assert.throws(()=>run('check-gym-offline.mjs','--single',page,'--lang','fr'),/Wrong (SHA-256|byte length)/)
  for(const file of ['index.html','engine.js','engine.js.map','index.js']){
    const path=join(dir,file),data=readFileSync(path)
    const changed=Buffer.from(data)
    changed[0]^=1
    writeFileSync(path,changed)
    assert.throws(()=>verifyFiles(dir,report.split),/Wrong SHA-256/)
    assert.deepEqual(readFileSync(path),changed)
    writeFileSync(path,data)
  }
  const entry=join(dir,'index.html'),copy=join(root,'shell.html')
  renameSync(entry,copy)
  assert.throws(()=>verifyFiles(dir,report.split),/Expected regular file/)
  if(process.platform!=='win32'){
    symlinkSync(copy,entry)
    assert.throws(()=>verifyFiles(dir,report.split),/Expected regular file/)
  }
})
