import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync,writeFileSync,existsSync,unlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {gymAssets} from '../../examples/characters/misa-gym/source.mjs'
import {gymTracks} from '../../examples/characters/misa-gym/tracks.js'
import {AssetLoader} from '../../lib/assets.js'
import {inspectLayers} from '../inspect/aix-layers.mjs'
import {inspectAssets} from '../inspect/assets.mjs'
import {buildLayers} from './build.mjs'
import {profiles,planFor,version} from './catalog.mjs'
import {poseWriter} from './poses.js'
import {actionSource} from './source.js'
import {layeredPage} from './pages.mjs'

function instantiate(bytes){
  const w=new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  w.init()
  return w
}
const bytes=(w,at,size)=>Buffer.from(w.memory.buffer,at,size)

for(const [stem,[profile]] of Object.entries(profiles))if(profile!=='gym'){
  test(profile+' preserves every source pose and boundary rasters',()=>{
    const plan=planFor(stem),{pack,clips,kind}=plan
    const full=instantiate(plan.original),small=instantiate(plan.core[plan.name])
    const writer=poseWriter(small,kind,clips),forms=kind==='taichi'
    const pose=(w,k)=>forms?bytes(w,w.sample(k),1296):bytes(w,w.pose(k),648)
    function raster(w,k,angle){
      const a=Math.cos(angle),b=Math.sin(angle)
      const offset=forms?w.render(a,b,121):w.render(k,a,b,1,0,.95,480,352)
      return bytes(w,offset,480*352*4)
    }
    let rows=0
    for(const [index,{start,frames,id}] of clips.entries()){
      if(index){
        const pin=pack.manifest.assets[index-1]
        assert.equal(pin.id,id)
        const body=Buffer.concat(pin.chunks.map(p=>pack.chunks.get(p.sha256)))
        writer.install(index,body)
      }
      assert.equal(writer.current,index)
      for(let k=start;k<start+frames;k++){
        assert(pose(full,k).equals(pose(small,k)),'row '+k)
        if(k===start||k===start+frames-1){
          for(const angle of [0,1.5])assert(raster(full,k,angle).equals(raster(small,k,angle)),'pixels '+k)
        }
        rows++
      }
    }
    assert.equal(rows,forms?9450:1350)
    writer.clear()
    assert.equal(writer.activeBytes,0)
    assert(pose(full,0).equals(pose(small,0)))
    const room=forms?new Uint32Array(small.memory.buffer,1664000,28)[27]:97200
    const size=forms?new Uint32Array(full.memory.buffer,1664000,28)[27]:1350*648
    assert(!bytes(small,1664000+room,size-room).some(Boolean),'discarded pose bytes remain')
  })
}

test('Gym loads all exact external rows without the original motion container',async()=>{
  const {files,meta,pack}=gymAssets()
  const memory=new WebAssembly.Instance(new WebAssembly.Module(files.motion)).exports.memory.buffer
  const source=actionSource({storage:null,read:p=>pack.chunks.get(p.sha256)})
  const tracks=gymTracks(meta,assert.fail,source.assets)
  for(const track of meta.tracks.slice(1)){
    const sample=await tracks.select(track)
    for(let row=0;row<track.frames;row++)
      assert.deepEqual(sample(row),new Float32Array(memory,track.offset+1344*row,336))
  }
  assert.equal(await source.usage(),338688)
  await Promise.all([tracks.pressure(),source.pressure()])
  assert.equal(source.stats().cacheBytes,0)
  await Promise.all([tracks.dispose(),source.dispose()])
})

test('opt-in build is v1 readable and detects damaged, reordered, stale or duplicated content',async t=>{
  const temp=mkdtempSync(join(tmpdir(),'mono3d-action-'))
  t.after(()=>rmSync(temp,{recursive:true,force:true}))
  const root=join(temp,'layers'),actions=join(root,'actions')
  const report=buildLayers(root,{lang:'zh',profile:'stock,r2,taichi,gym',brQuality:3,gzipLevel:4})
  assert.equal(report.projects,4)
  assert.equal(report.assets,40)
  assert.equal(report.chunks,67)
  assert.throws(()=>buildLayers(root,{profile:'gym',lang:'zh'}),{code:'EEXIST'})
  assert.throws(()=>buildLayers(join(temp,'unsafe'),{base:'https://example.invalid/actions'}),/explicit local/)
  const legacy=inspectAssets(actions,version,{http:true})
  assert.equal(legacy.rawBytes,report.rawBytes)
  assert.equal(legacy.brBytes,report.compression.brBytes)
  assert.equal(legacy.gzipBytes,report.compression.gzipBytes)
  const gym=join(root,'projects/Misa-Gym-zh')
  assert(!existsSync(join(gym,'assets/motion.wasm')))
  assert(!JSON.parse(readFileSync(join(gym,'app.json'))).permissions)
  const local=join(root,'projects/Misa-360-zh/assets'),path=join(local,'manifest.json')
  const manifest=JSON.parse(readFileSync(path)),asset=manifest.assets[0]
  const loader=new AssetLoader(manifest,{version,read:p=>readFileSync(join(actions,p.sha256+'.bin'))})
  assert.equal((await loader.load(asset.id)).length,asset.bytes)
  await loader.dispose()
  function reject(file,change){
    const original=readFileSync(file)
    try{
      writeFileSync(file,change(Buffer.from(original)))
      assert.throws(()=>inspectLayers(root))
    }finally{writeFileSync(file,original)}
  }
  for(const change of [
    m=>m.version='stale',m=>m.assets[0].chunks.reverse(),m=>m.assets[0].chunks[1].offset--,
    m=>m.assets[0].chunks[0].wire.br.bytes++,m=>m.core[0].chunks[0].encoding='br'
  ])reject(path,raw=>{const m=JSON.parse(raw);change(m);return JSON.stringify(m)})
  const chunk=join(actions,asset.chunks[0].sha256+'.bin')
  reject(chunk,data=>data.subarray(1))
  reject(chunk+'.br',data=>data.subarray(1))
  // Alter only gzip mtime. Decoding would still give the exact source.
  reject(chunk+'.gz',data=>{data[4]^=1;return data})
  reject(join(local,'misa360.wasm'),data=>{data[data.length-1]^=1;return data})
  reject(join(local,'../pages/index/index.ink'),data=>data.toString().replace(asset.sha256,'0'.repeat(64)))
  const duplicate=join(gym,'assets/motion.wasm')
  writeFileSync(duplicate,gymAssets().files.motion)
  assert.throws(()=>inspectLayers(root))
  unlinkSync(duplicate)
  assert.equal(inspectLayers(root).projects.length,4)
})

test('the deferred module is packaged locally once and pins its exact executable bytes',async t=>{
  const temp=mkdtempSync(join(tmpdir(),'mono3d-local-bank-'))
  t.after(()=>rmSync(temp,{recursive:true,force:true}))
  const output=join(temp,'out')
  buildLayers(output,{lang:'fr',profile:'stock',defer:true,browserCache:true,
    base:'http://127.0.0.1:38923/actions'})
  const project=join(output,'projects/Misa-360-fr')
  const manifest=JSON.parse(readFileSync(join(project,'assets/manifest.json')))
  assert.deepEqual(JSON.parse(readFileSync(join(project,'app.json'))).permissions,['INTERNET'])
  const page=readFileSync(join(project,'pages/index/index.ink'),'utf8')
  assert.deepEqual(page.match(/import\([^)]*\)/g),["import('../../lib/actions.js')"])
  assert(!page.includes('class AssetLoader'))
  assert.throws(()=>layeredPage(page,manifest,'fr',{}),/anchor/)
  const module=join(project,'lib/actions.js')
  const code=readFileSync(module)
  assert.equal(code.length,manifest.runtime.bytes)
  assert.equal(code.toString().match(/class AssetLoader/g).length,1)
  writeFileSync(module,code.subarray(1))
  assert.throws(()=>inspectLayers(output),/Local action module/)
})
