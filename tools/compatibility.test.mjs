import assert from 'node:assert/strict'
import test from 'node:test'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {verifyCompatibility,verifyModule,verifyAsset} from './check-compatibility.mjs'

test('all 0.16.1 package paths load with the original names and built-in assets',async()=>{
  const {modules,assets}=await verifyCompatibility()
  assert.deepEqual([modules,assets],[44,12])
})

test('the 2x renderer has its own export and retains the original module interface',()=>{
  const bytes=name=>readFileSync(new URL(import.meta.resolve('aiui-mono3d/'+name)))
  const prior=bytes('mono3d.wasm'),current=bytes('mono3d-2x.wasm')
  assert(current.equals(readFileSync(new URL('../assets/mono3d.wasm',import.meta.url))))
  assert(!current.equals(prior))
  const next=new WebAssembly.Module(current),old=new WebAssembly.Module(prior)
  for(const fn of [WebAssembly.Module.exports,WebAssembly.Module.imports])assert.deepEqual(fn(next),fn(old))
})

test('additions pass, missing methods, renamed exports and changed assets fail',()=>{
  const contract={Host:['show','hide'],make:'function'}
  class Host{show(){}hide(){}}
  const api={Host,make(){},newAPI(){}}
  verifyModule('.',contract,api)
  assert.throws(()=>verifyModule('.',contract,{Host}),/Missing export/)
  assert.throws(()=>verifyModule('.',contract,{...api,make:{}}),/changed kind/)
  assert.throws(()=>verifyModule('.',contract,{...api,Host:class{show(){}}}),/Missing .*hide/)
  const bytes=Uint8Array.of(0,97,115,109,1,0,0,0)
  const expected={sha256:createHash('sha256').update(bytes).digest('hex')}
  verifyAsset('example.wasm',expected,bytes)
  bytes[7]=1
  assert.throws(()=>verifyAsset('example.wasm',expected,bytes),/Asset mismatch/)
  expected.sha256=createHash('sha256').update(bytes).digest('hex')
  assert.throws(()=>verifyAsset('example.wasm',expected,bytes),/Invalid Wasm/)
})
