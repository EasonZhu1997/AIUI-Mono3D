import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {identity,matrix,pin,prefix} from './rg-identity.mjs'

function temp(t){
  const dir=mkdtempSync(join(tmpdir(),'rg-id-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return dir
}
test('a fresh diagnostic retains its generator identity and can rebuild from that original',t=>{
  const root=temp(t),base=join(root,'base'),next=join(root,'next')
  const build=(dir,...args)=>execFileSync(process.execPath,['tools/rg-realtime.mjs',dir,'Jog','cycle',...args])
  build(base)
  const saved=identity(base,'RG Jog cycle')
  build(next,'--identity-from',base)
  for(const dir of [base,next]){
    assert.equal(identity(dir,'RG Jog cycle'),saved)
    assert.equal(readFileSync(join(dir,'.aix/agent-id'),'utf8'),saved.slice(prefix.length)+'\n')
  }
})
test('pin is ordered by project, never by package ID or Reader version',t=>{
  const root=temp(t)
  assert.equal(matrix.length,12)
  const put=(key,agent)=>writeFileSync(join(root,key,'agent.json'),JSON.stringify(agent))
  for(const {key,name} of matrix){
    mkdirSync(join(root,key))
    put(key,{name,id:prefix+randomUUID(),version:'1'})
    writeFileSync(join(root,key,'app.json'),JSON.stringify({agentName:name,engine:'>=0.20.0',nativeVersion:'1'}))
  }
  const {ids,digest}=pin(root)
  const [a,b]=matrix
  const replace=(name,id)=>put(a.key,{name,id,version:'1'})
  replace(b.name,ids[a.key])
  assert.throws(()=>pin(root,digest),/wrong RG project/)
  replace(a.name,prefix+'1')
  assert.throws(()=>pin(root,digest),/match/)
  replace(a.name,ids[b.key])
  assert.throws(()=>pin(root,digest),/duplicate RG agent/)
  replace(a.name,prefix+randomUUID())
  assert.throws(()=>pin(root,digest),/pin mismatch/)
  rmSync(join(root,a.key,'agent.json'))
  assert.throws(()=>pin(root,digest),{code:'ENOENT'})
})
