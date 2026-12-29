import assert from 'node:assert/strict'
import test from 'node:test'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {verifyCompatibility,verifyModule,verifyAsset} from './check-compatibility.mjs'
import {loadCharacter} from '../lib/character.js'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'
import {gymTracks} from '../examples/characters/misa-gym/tracks.js'

test('all 0.16.1 package paths load with the original names and built-in assets',async()=>{
  const {modules,assets}=await verifyCompatibility()
  assert.deepEqual([modules,assets],[44,12])
})

// The published v0.16.1 tag precedes the same-version d5ecd1c API baseline.
// Reuse the bytes already in the repository only after matching the tag's
// catalog. The reference poses were decoded by the original tagged reader.
test('released Gym catalog, character ABI and every pose survive whole and chunk reads',async()=>{
  const {meta,poses}=JSON.parse(readFileSync(new URL('./fixtures/gym-0161.json',import.meta.url)))
  assert.equal(meta.version,'0.16.1')
  const {files,pack}=gymAssets()
  for(const [id,pin] of Object.entries(meta.files))verifyAsset(id+'.wasm',pin,files[id])
  for(const descriptor of meta.cast){
    const actor=await loadCharacter(descriptor,files[descriptor.id])
    actor.dispose()
  }
  for(const chunked of [false,true]){
    const reads=[]
    const reader=gymTracks(meta,id=>{
      assert.ok(!chunked||id==='taichi','unexpected whole motion fallback')
      return files[id]
    },chunked?{readChunk:({sha256})=>{
      reads.push(sha256)
      return pack.chunks.get(sha256)
    }}:{})
    try{
      for(const track of meta.tracks){
        const sample=await reader.select(track),hash=createHash('sha256')
        for(let row=0;row<track.frames;row++)hash.update(sample(row))
        assert.equal(hash.digest('hex'),poses[track.id],track.id)
      }
      const expected=meta.manifest.assets.flatMap(asset=>asset.chunks.map(chunk=>chunk.sha256))
      assert.deepEqual(reads.sort(),chunked?expected.sort():[])
    }finally{await reader.dispose()}
  }
})

test('the 2x renderer has its own export and retains the original module interface',()=>{
  const bytes=name=>readFileSync(new URL(import.meta.resolve('aiui-mono3d/'+name)))
  const prior=bytes('mono3d.wasm'),current=bytes('mono3d-2x.wasm')
  assert(current.equals(readFileSync(new URL('../assets/mono3d.wasm',import.meta.url))))
  assert(!current.equals(prior))
  const next=new WebAssembly.Module(current),old=new WebAssembly.Module(prior)
  for(const fn of [WebAssembly.Module.exports,WebAssembly.Module.imports])assert.deepEqual(fn(next),fn(old))
})

test('the 0.21 renderer changes only the MoonBit module name from 0.20',()=>{
  const bytes=readFileSync(new URL('../assets/mono3d.wasm',import.meta.url))
  const current='airider/mono3d@0.21.0'
  const at=bytes.indexOf(current)
  assert(at>0&&at===bytes.lastIndexOf(current))
  bytes.write('airider/mono3d@0.20.0',at)
  verifyAsset('0.20/mono3d-2x.wasm',{sha256:'df7b7862a660ec3debbbd2a789f6d2bed08c5236965895d034cae6a1c22db5a1'},bytes)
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
