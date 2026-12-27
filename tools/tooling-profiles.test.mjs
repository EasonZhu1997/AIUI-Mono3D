import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {projectArgs,readProfiles} from './profiles.mjs'
import {parseJS} from './bundle.mjs'
import {gymEngine} from './gym-bundle.mjs'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
const {version}=JSON.parse(readFileSync(join(root,'package.json')))
const profiles=readProfiles()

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
})

for(const [name,[profile,kernel]] of Object.entries(profiles))test('offline release source '+name,t=>{
  const {config,ink,read}=build(t,name,app=>projectArgs(name,profile,app,'zh'))
  assert.equal(config.nativeVersion,version)
  assert.equal(JSON.parse(read('agent.json')).id,'develop.rokid.agent.'+read('.aix/agent-id').toString().trim())
  if(profile==='gym'){
    assert.ok(ink.includes(gymEngine()))
    assert.equal(kernel,'misa-gym/gym.wasm')
    for(const [key,data] of Object.entries(gymAssets().files))assert.ok(read('assets/'+key+'.wasm').equals(data))
  }else{
    const path=profile==='taichi'?'assets/taichi.wasm':'assets/misa360.wasm'
    assert.ok(read(path).equals(readFileSync(join(root,'examples/characters',kernel))))
  }
})

test('stock stays the default profile and fixed, 3DoF and trajectory entries still build',t=>{
  const {read}=build(t,'default',app=>['tools/misa-360.mjs',app])
  assert.ok(read('assets/misa360.wasm').equals(readFileSync(join(root,'examples/characters/misa-360/misa360.wasm'))))
  for(const opt of ['','--spatial','--trajectory']){
    const {ink}=build(t,'dynamic',app=>['tools/dynamic.mjs',...opt?[opt]:[],app,'zh'])
    assert.equal(ink.includes('function createSpatialLayer('),!!opt)
  }
})
