import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {cpSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {languages,projectArgs,readProfiles} from './profiles.mjs'
import {checkPlayer,compareFiles,inventory} from './dist-check.mjs'
import {bindReleaseId,indexIdentities,releaseIds} from './dist-identity.mjs'
import {parseJS} from './bundle.mjs'
import {gymInkEngine} from './gym-bundle.mjs'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
const {version}=JSON.parse(readFileSync(join(root,'package.json')))
const profiles=readProfiles()

test('release identity selection is one-to-one by name, language, profile and kernel',()=>{
  const records=Object.entries(profiles).flatMap(([stem,[profile,kernel]],i)=>
    languages.map((lang,j)=>({name:stem+'-'+lang+'.aix',profile,kernel,lang,version:'0.16.1',
      agent:'develop.rokid.agent.10000000-0000-4000-8000-'+String(i*languages.length+j).padStart(12,'0')})))
  const ids=indexIdentities(records.slice().reverse(),profiles)
  assert.equal(ids.size,32)
  for(const {name,agent} of records)assert.equal(ids.get(name),agent)
  assert.throws(()=>indexIdentities(records.slice(1),profiles),/complete release/)
  assert.throws(()=>indexIdentities([...records,records[0]],profiles),/complete release/)
  for(const patch of [records[1],{name:'Other-zh.aix'},{lang:'ja'},{version:'0.15.1'},
    {profile:'gym'},{kernel:'other.wasm'},{agent:records[1].agent},{agent:'other.app'}])
    assert.throws(()=>indexIdentities([{...records[0],...patch},...records.slice(1)],profiles),
      /mismatched release target|invalid agent identity/)
})

test('only an explicitly pinned complete public build can retain identities',t=>{
  const dir=mkdtempSync(join(tmpdir(),'mono3d-identity-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const file=join(dir,'AIX.json'),out=join(dir,'out')
  writeFileSync(file,'[]')
  assert.throws(()=>releaseIds(file,profiles),/SHA-256 mismatch/)
  for(const [group,local,reason] of [['all','','SHA-256 mismatch'],['gym','','dist:local'],['all','local','Local inputs']]){
    assert.throws(()=>execFileSync(process.execPath,['tools/distribute.mjs',out,group,'--identity-from',file,'--no-preview'],
      {cwd:root,env:{...process.env,MONO3D_LOCAL_GYM:local},stdio:'pipe'}),new RegExp(reason))
    assert.deepEqual(inventory(dir),['AIX.json'])
  }
  const project=join(dir,'test'),generate=path=>execFileSync(process.execPath,
    projectArgs('Misa-360','stock',path,'en'),{cwd:root})
  generate(project)
  const original=JSON.parse(readFileSync(join(project,'agent.json')))
  const agent='develop.rokid.agent.10000000-0000-4000-8000-000000000000'
  bindReleaseId(project,agent)
  assert.deepEqual(JSON.parse(readFileSync(join(project,'agent.json'))),{...original,id:agent})
  assert.equal(readFileSync(join(project,'.aix/agent-id'),'utf8').trim(),agent.slice('develop.rokid.agent.'.length))
  const isolated=join(dir,'isolated')
  generate(isolated)
  compareFiles(project,isolated,true)
  const fresh=JSON.parse(readFileSync(join(isolated,'agent.json'))).id
  assert.notEqual(fresh,agent)
  assert.notEqual(fresh,original.id)
})

function build(t,name,args){
  const dir=mkdtempSync(join(tmpdir(),'mono3d-profile-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const app=join(dir,name),env={...process.env}
  delete env.MONO3D_LOCAL_GYM
  execFileSync(process.execPath,args(app),{cwd:root,env})
  const read=file=>readFileSync(join(app,file))
  const config=JSON.parse(read('app.json'))
  assert.deepEqual(config.pages,['pages/index/index'])
  assert.ok(!config.permissions?.includes('INTERNET'))
  const ink=read('pages/index/index.ink').toString()
  JSON.parse(ink.match(/<script def>(.*?)<\/script>/s)[1])
  const {body}=parseJS(ink.match(/<script setup>(.*?)<\/script>/s)[1],name+'.ink')
  assert.ok(body.some(n=>n.type==='ExportDefaultDeclaration'))
  for(const node of body.filter(n=>n.type==='ImportDeclaration')){
    const path=node.source.value
    if(path==='wx')continue
    assert.match(path,/^\.\.\/\.\.\/assets\/[\w.-]+\.wasm$/)
    assert.ok(WebAssembly.validate(read(path.slice(6))),path)
  }
  return {config,ink,read}
}

test('release profiles include legacy variants and reject duplicate or escaping paths',()=>{
  const names=Object.values(profiles).map(([entry])=>entry)
  for(const name of ['stock','buffered','r2','r2-zoom','b','taichi','gym','timed'])assert.ok(names.includes(name),name)
  assert.throws(()=>readProfiles({'../bad':profiles['Misa-360']}),/Invalid profile/)
  assert.throws(()=>readProfiles({...profiles,other:profiles['Misa-360']}),/Duplicate/)
  assert.throws(()=>readProfiles({x:['stock','../kernel.wasm']}),/invalid kernel/)
  assert.deepEqual(languages,['zh','en','ja','fr'])
  assert.equal(Object.keys(profiles).length*languages.length,32)
  assert.throws(()=>readProfiles({'Misa-360':profiles['Misa-360']}),/Missing/)
  assert.throws(()=>readProfiles({...profiles,'Misa-Gym':['gym','misa-eye-v3/r2.wasm']}),/Mismatched/)
  const r2='Misa-eye-v3-R2',zoom=r2+'-zoom'
  assert.throws(()=>readProfiles({...profiles,[r2]:profiles[zoom],[zoom]:profiles[r2]}),/Mismatched/)
  assert.throws(()=>projectArgs(r2,'r2-zoom','out','zh'),/Invalid release target/)
  assert.throws(()=>projectArgs(zoom,'r2-zoom','out','de'),/Invalid release target/)
})

for(const [name,[profile,kernel]] of Object.entries(profiles))
for(const lang of languages)test('offline release source '+name+' '+lang,t=>{
  const {config,ink,read}=build(t,name,app=>projectArgs(name,profile,app,lang))
  assert.equal(config.nativeVersion,version)
  assert.equal(JSON.parse(read('agent.json')).id,'develop.rokid.agent.'+read('.aix/agent-id').toString().trim())
  if(profile==='gym'){
    assert.ok(ink.includes(gymInkEngine()))
    assert(Buffer.byteLength(ink)<=131072)
    assert.equal(kernel,'misa-gym/gym.wasm')
    const {files}=gymAssets()
    checkPlayer(ink,profile,lang,Object.keys(files))
    if(lang==='zh'){
      const padded=ink+' '.repeat(131072-Buffer.byteLength(ink))
      checkPlayer(padded,profile,lang,Object.keys(files))
      assert.throws(()=>checkPlayer(padded.slice(0,-1)+'字',profile,lang,Object.keys(files)),/128 KiB/)
    }
    for(const [key,data] of Object.entries(files))assert.ok(read('assets/'+key+'.wasm').equals(data))
  }else{
    const id=profile==='taichi'?'taichi':'misa360',path='assets/'+id+'.wasm'
    checkPlayer(ink,profile,lang,[id])
    if(['stock','buffered'].includes(profile)&&lang==='zh'){
      const wrong=ink.replace('},{buffered:'+(profile==='buffered'), '},{buffered:'+(profile!=='buffered'))
      assert.throws(()=>checkPlayer(wrong,profile,lang,[id]),/Wrong buffer mode/)
    }
    if(profile==='r2'&&lang==='zh'){
      assert.throws(()=>checkPlayer(ink,'r2-zoom',lang,[id]),/Wrong view/)
      assert.throws(()=>checkPlayer(ink,profile,'fr',[id]),/Wrong locale/)
    }
    assert.ok(read(path).equals(readFileSync(join(root,'examples/characters',kernel))))
  }
})

test('release readback rejects changed scripts, missing files and symlinked inputs without repair',t=>{
  const parent=mkdtempSync(join(tmpdir(),'mono3d dist-'))
  t.after(()=>rmSync(parent,{recursive:true,force:true}))
  const original=join(parent,'source'),copy=join(parent,'copy')
  execFileSync(process.execPath,projectArgs('Misa-360','stock',original,'zh'),{cwd:root})
  cpSync(original,copy,{recursive:true})
  compareFiles(original,copy,true)
  const page=join(copy,'pages/index/index.ink')
  writeFileSync(page,'changed')
  assert.throws(()=>compareFiles(original,copy,true),/Stale/)
  assert.equal(readFileSync(page,'utf8'),'changed')
  rmSync(page)
  assert.throws(()=>compareFiles(original,copy),/Unexpected files/)
  symlinkSync(original,join(copy,'linked'),'junction')
  assert.throws(()=>inventory(copy),/regular file/)
  assert.throws(()=>execFileSync(process.execPath,['tools/distribute.mjs',copy,'legacy','--no-preview','--check'],
    {cwd:root,stdio:'pipe',env:{...process.env,MONO3D_LOCAL_GYM:'',AIX_CLI:join(parent,'missing')}}),/regular file/)
})

test('stock stays the default profile and fixed, 3DoF and trajectory entries still build',t=>{
  const {read}=build(t,'default',app=>['tools/misa-360.mjs',app])
  assert.ok(read('assets/misa360.wasm').equals(readFileSync(join(root,'examples/characters/misa-360/misa360.wasm'))))
  for(const opt of ['','--spatial','--trajectory']){
    const {ink}=build(t,'dynamic',app=>['tools/dynamic.mjs',...opt?[opt]:[],app,'zh'])
    assert.equal(ink.includes('function createSpatialLayer('),!!opt)
  }
})
