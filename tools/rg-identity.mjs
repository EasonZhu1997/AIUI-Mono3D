// RG diagnostic projects have their own identities. Never infer them from
// package filenames, VERSION, or an ID synthesized by the packer.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {lstatSync,readFileSync} from 'node:fs'
import {join} from 'node:path'

export const prefix='develop.rokid.agent.'
export const matrix=['Horse','Jog','Open'].flatMap(subject=>
  ['native','direct','buffered','cycle'].map(mode=>({
    subject,mode,key:'rg-'+subject+'-'+mode,name:'RG '+subject+' '+mode
  })))
export const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
export function identity(dir,name){
  const json=file=>{
    const path=join(dir,file)
    assert(lstatSync(path).isFile(),file)
    return JSON.parse(readFileSync(path))
  }
  const agent=json('agent.json'),app=json('app.json')
  assert.equal(agent.name,name,'wrong RG project')
  assert.equal(app.agentName,name)
  assert.equal(agent.version,app.nativeVersion)
  assert.equal(app.engine,'>=0.20.0')
  assert.match(agent.id,/^develop\.rokid\.agent\.[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  return agent.id
}
export function pin(root,expected){
  const ids=Object.fromEntries(matrix.map(({key,name})=>[key,identity(join(root,key),name)]))
  assert.equal(new Set(Object.values(ids)).size,12,'duplicate RG agent')
  const digest=sha(JSON.stringify(ids))
  if(expected!==undefined)assert.equal(digest,expected,'RG identity pin mismatch')
  return {ids,digest}
}
