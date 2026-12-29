import assert from 'node:assert/strict'
import test from 'node:test'
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
import {memoryStore} from '../../lib/asset-io.js'
import {buildAssets} from '../assets.mjs'
import {inspectLayers} from '../inspect/aix-layers.mjs'
import {buildLayers} from './build.mjs'
import {planFor,clientPins} from './catalog.mjs'
import {bankModule,bankSource,gymSources} from './pages.mjs'

const transport=/\bwx\??\.request\b|\b(?:motionReader|checkedReader)\b|\bfetch\s*\(/
const base='http://127.0.0.1:38923/actions'
function scratch(t){
  const root=mkdtempSync(join(tmpdir(),'mono3d-cache-only-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  return root
}

test('deferred action modules match the CLI 1.0.0 generator spelling before pinning',()=>{
  for(const network of [false,true]){
    const code=bankModule(network).toString()
    assert.match(code,/function\*read\(/)
    assert.match(code,/function\*pendingParts\(/)
    assert.match(code,/yield\*parts\.values\(\)/)
  }
})

test('cache-only bank keeps real pins, avoids transport and never reuses online module bytes',async t=>{
  const plan=planFor('Misa-360'),pins=clientPins({...plan.pack.manifest,kind:plan.kind,clips:plan.clips})
  const online=bankModule(true),offline=bankModule(false)
  assert.notDeepEqual(offline,online)
  assert.match(online.toString(),transport)
  assert.doesNotMatch(offline.toString(),transport)
  assert.deepEqual(bankModule(true),online)
  assert.deepEqual(bankModule(false),offline)
  const path=join(scratch(t),'actions.mjs')
  writeFileSync(path,offline)
  const deferred=await import(pathToFileURL(path))
  const embedded=Function(bankSource(false)+'\nreturn {actionBank}')()
  for(const {actionBank} of [embedded,deferred]){
    const store=memoryStore()
    const wasm=new WebAssembly.Instance(new WebAssembly.Module(plan.core[plan.name])).exports
    wasm.init()
    let attempts=0
    const bank=actionBank(wasm,pins,{hostCache:{store,dispose(){}},
      read(){attempts++;throw Error('forbidden')},base,offline:false})
    assert(await bank.select(0))
    await assert.rejects(bank.select(1),/offline cache miss/)
    for(const p of pins.assets[0].chunks)await store.put(p.sha256,plan.pack.chunks.get(p.sha256))
    assert(await bank.select(1))
    assert.equal(bank.stats().hits,pins.assets[0].chunks.length)
    const other=pins.assets[1].chunks[0]
    await store.put(other.sha256,new Uint8Array(other.bytes))
    await assert.rejects(bank.select(2),/offline cache miss/)
    assert(bank.stats().invalid>0)
    assert.equal(bank.stats().current,1)
    assert.equal(bank.stats().requests,0)
    assert.equal(attempts,0)
    await bank.dispose()
    assert.equal(bank.stats().bytes,0)
    assert(store.resourceStats().disposed)
  }
})

test('cache-only Gym selects pinned chunks without opening the removed motion container',async()=>{
  const {layered}=gymSources(false)
  assert.doesNotMatch(layered,transport)
  const {gymTracks,actionSource}=Function(layered+'\nreturn {gymTracks,actionSource}')()
  const version='test',box=new Uint8Array(2*1344)
  box[0]=1
  const {manifest,chunks}=buildAssets({version,assets:{boxing:box}})
  const track={id:'boxing',offset:0,frames:2,fps:60}
  const meta={manifest,version,tracks:[{},track],files:{motion:{bytes:box.length}}}
  const store=memoryStore(),source=actionSource({hostCache:{store,dispose(){}}})
  const tracks=gymTracks(meta,assert.fail,source.assets)
  await assert.rejects(tracks.select(track),/offline cache miss/)
  for(const [hash,bytes] of chunks)await store.put(hash,bytes)
  assert.equal((await tracks.select(track))(0)[0],new Float32Array(box.buffer)[0])
  assert.equal(tracks.stats().requests,0)
  assert.equal(tracks.stats().hits,1)
  await tracks.dispose()
  await source.dispose()
})

test('layer inspection rejects swapped permissions, inline code, and a repinned wrong-mode module',t=>{
  const root=scratch(t)
  function project(name,network,defer){
    const out=join(root,name)
    buildLayers(out,{profile:'stock',lang:'zh',defer,base:network?base:undefined})
    const path=f=>join(out,'projects/Misa-360-zh',f)
    return {out,path,read:f=>readFileSync(path(f))}
  }
  const cache=project('local',false,true),live=project('live',true,true)
  const inline=project('inline',false,false),online=project('online',true,false)
  const app='app.json',page='pages/index/index.ink',module='lib/actions.js',pins='assets/manifest.json'
  for(const [project,other] of [[cache,live],[live,cache],[inline,online],[online,inline]]){
    const original=project.read(app)
    writeFileSync(project.path(app),other.read(app))
    assert.throws(()=>inspectLayers(project.out),/Action permissions/)
    writeFileSync(project.path(app),original)
  }
  writeFileSync(cache.path(module),live.read(module))
  writeFileSync(cache.path(pins),live.read(pins))
  assert.throws(()=>inspectLayers(cache.out),/Local action module/)
  writeFileSync(inline.path(page),inline.read(page).toString().replace(bankSource(false),bankSource(true)))
  assert.throws(()=>inspectLayers(inline.out),/Action loader/)
})
