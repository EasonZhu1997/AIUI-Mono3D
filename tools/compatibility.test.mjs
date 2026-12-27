import assert from 'node:assert/strict'
import test from 'node:test'
import {createHash} from 'node:crypto'
import {verifyCompatibility,verifyModule,verifyAsset} from './check-compatibility.mjs'

test('all 0.16.1 package paths load with the original names and built-in assets',async()=>{
  const {modules,assets}=await verifyCompatibility()
  assert.deepEqual([modules,assets],[44,12])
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
