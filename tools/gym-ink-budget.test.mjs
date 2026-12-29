import test from 'node:test'
import assert from 'node:assert/strict'
import {parse} from './vendor/acorn/acorn.mjs'
import {gymEngine,gymInkEngine} from './gym-bundle.mjs'
import {gymSources} from './aix-layers/pages.mjs'

test('packaged Gym differs from cache-capable Ink only by unused storage declarations',()=>{
  const files=[],fullFiles=[]
  const page=gymInkEngine(file=>files.push(file))
  const full=gymInkEngine(file=>fullFiles.push(file),{storage:true})
  assert.deepEqual(files,fullFiles)
  for(const file of ['lib/playback-checkpoint.js','examples/characters/misa-gym/checkpoint.js'])
    assert(files.includes(file))
  const removed=new Set(['chunkLimit','binary','digestMismatch','scanStep','checkScan',
    'runSnapshot','opfsStore','openAssetStore'])
  const body=source=>parse(source,{ecmaVersion:'latest'}).body
  const syntax=nodes=>JSON.stringify(nodes,(k,v)=>k==='start'||k==='end'?undefined:v)
  const expected=body(full).filter(n=>n.type!=='FunctionDeclaration'||!removed.delete(n.id.name))
  assert.equal(removed.size,0)
  assert(syntax(body(page))===syntax(expected))
  assert(Buffer.byteLength(full)-Buffer.byteLength(page)>8192)
  assert.match(page,/function memoryStore\(/)
  assert.match(page,/function verifiedAssetStore\(/)
  assert.match(page,/class AssetLoader\b/)
  assert.match(gymEngine(),/function opfsStore\(/)
  for(const network of [false,true]){
    const {offline,layered}=gymSources(network)
    assert(offline===page)
    assert.equal(layered.match(/function openAssetStore\(/g)?.length,1)
    assert.equal(layered.match(/function opfsStore\(/g)?.length,1)
    assert.equal(layered.includes('function checkedReader('),network)
  }
})
