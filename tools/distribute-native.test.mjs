import test from 'node:test'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {existsSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {distributeNative,inspectNativeModel} from './distribute-native.mjs'
import {parseGlb} from './glb-audit.mjs'

function temporary(t){
  const dir=mkdtempSync(join(tmpdir(),'mono3d-native-test-'))
  t.after(()=>rmSync(dir,{force:true,recursive:true}))
  return dir
}
const source=()=>readFileSync(new URL('../examples/characters/misa-4062/Misa.glb',import.meta.url))
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')

test('the repository dynamic model has real indexed geometry and named motion',()=>{
  const bytes=source(),proof=inspectNativeModel(bytes)
  assert.equal(proof.sha256,sha(bytes))
  assert.equal(proof.bytes,bytes.length)
  assert.equal(proof.triangles,4062)
  assert.deepEqual(proof.clips,['Hello','March','Target','Knee','Curl','Open','Jog','Easy'])
})
test('reject renamed text, truncated GLB and bad indices inside a valid container',()=>{
  assert.throws(()=>inspectNativeModel(Buffer.from('This is not a model.glb')),/GLB/)
  assert.throws(()=>inspectNativeModel(source().subarray(0,120)),/length/)
  const bytes=source(),{json,bin}=parseGlb(bytes)
  const a=json.accessors[json.meshes[0].primitives[0].indices]
  bin.writeUInt16LE(65535,(json.bufferViews[a.bufferView].byteOffset??0)+(a.byteOffset??0))
  assert.throws(()=>inspectNativeModel(bytes),/index out of range/)
})
test('private Gym environment is rejected before creating any project',async t=>{
  const root=temporary(t),out=join(root,'out')
  const previous=process.env.MONO3D_LOCAL_GYM
  try{
    process.env.MONO3D_LOCAL_GYM=join(root,'private-input')
    await assert.rejects(distributeNative(out,'zh'),/MONO3D_LOCAL_GYM/)
    assert.equal(existsSync(out),false)
  }finally{
    if(previous===undefined)delete process.env.MONO3D_LOCAL_GYM
    else process.env.MONO3D_LOCAL_GYM=previous
  }
})
test('distribution accepts only locale selection and never imports legacy identities',async t=>{
  const out=join(temporary(t),'output')
  for(const args of [['de'],['all','--identity-from','AIX.json'],['zh','--glb=actor.glb'],
    ['model'],['en',{local:'private'}],['ja','--scene=dynamic']])
    await assert.rejects(distributeNative(out,...args),/distribute-native/)
  assert.equal(existsSync(out),false)
})
test('refuse existing directories and symlinks without changing old identities',async t=>{
  const root=temporary(t),link=join(root,'alias'),file=join(root,'AIX.json')
  writeFileSync(file,'prior identities')
  symlinkSync(root,link,'dir')
  for(const path of [root,link])await assert.rejects(distributeNative(path,'fr'),/EEXIST|MONO3D_LOCAL_GYM/)
  assert.equal(readFileSync(file,'utf8'),'prior identities')
})

// Opt in with the official CLI. Mutate only a private fixture. Exercise
// both the retained project and the compressed file independently of JSON.
if(process.env.MONO3D_TEST_AIX==='1')test('native dist:local --check verifies all identities and exact package bytes',t=>{
  const out=join(temporary(t),'batch')
  const run=(...extra)=>execFileSync(process.execPath,['tools/distribute.mjs',out,'taichi',
    '--renderer=auto','--no-preview',...extra],{stdio:'pipe'})
  run()
  const index=join(out,'AIX.json'),original=readFileSync(index)
  const records=JSON.parse(original)
  assert.equal(records.length,4)
  run('--check')
  assert.deepEqual(readFileSync(index),original)
  for(const key of ['agent','uuid','package_id']){
    const altered=JSON.parse(original)
    altered[0].readback[key]=records[1][key]
    writeFileSync(index,JSON.stringify(altered,null,2)+'\n')
    assert.throws(()=>run('--check'),/Stale AIX.json/)
    writeFileSync(index,original)
  }
  const id=join(out,records[0].project,'.aix/agent-id'),saved=readFileSync(id)
  writeFileSync(id,readFileSync(join(out,records[1].project,'.aix/agent-id')))
  assert.throws(()=>run('--check'))
  writeFileSync(id,saved)
  const file=join(out,records[0].file),bytes=readFileSync(file)
  writeFileSync(file,bytes.subarray(0,64))
  assert.throws(()=>run('--check'))
  writeFileSync(file,bytes)
  run('--check')
})

// Opt in with a completed distribution. No rebuild, CLI or changes to its files.
if(process.env.MONO3D_TEST_NATIVE_DIST)test('verify the generated index and retained Reader outputs',()=>{
  const root=process.env.MONO3D_TEST_NATIVE_DIST
  const read=name=>readFileSync(join(root,name))
  const manifest=read('AIX.json'),records=JSON.parse(manifest)
  const sums=records.map(r=>sha(read(r.file))+'  '+r.file).concat(sha(manifest)+'  AIX.json')
  assert.equal(read('SHA256SUMS').toString(),sums.join('\n')+'\n')
  assert([6,24].includes(records.length))
  for(const key of ['agent','uuid','package_id','sha256','file'])
    assert.equal(new Set(records.map(r=>r[key])).size,records.length)
  for(const lang of new Set(records.map(r=>r.lang))){
    const group=records.filter(r=>r.lang===lang)
    assert.deepEqual(group.map(r=>r.scene),['geometry','eye','360','gym','taichi','dynamic'])
    for(const r of group){
      assert.equal(r.renderer,'native')
      assert.equal(r.file,lang+'/'+r.name)
      assert.equal(r.bytes,read(r.file).length)
      assert.equal(r.sha256,sha(read(r.file)))
      assert.equal(r.uuid,read(r.extracted+'/VERSION').toString())
      for(const key of ['agent','uuid','package_id'])assert.equal(r.readback[key],r[key])
      assert.equal(r.agent,JSON.parse(read(r.extracted+'/agent.json')).id)
      assert.equal(r.readback.files.some(f=>f.endsWith('.wasm')),false)
      assert.equal(Object.keys(r.models).length,r.scene==='geometry'?0:1)
      for(const [path,model] of Object.entries(r.models))
        assert.deepEqual(inspectNativeModel(read(r.extracted+'/'+path)),model)
    }
  }
})
