// Deterministic byte accounting, no timings or memory profiler. Read only the
// pinned local tree. The canvas is a test double and the Misa pack is in RAM.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {bundleModules} from './bundle.mjs'
import {misaPack,version} from '../examples/assets/misa.mjs'
import {transform} from '../lib/matrix.js'

const base='d5ecd1c6e0434b351838d002d15f4b6f971ed172'
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',cwd:new URL('../',import.meta.url),
  env:{...process.env,GIT_NO_LAZY_FETCH:'1'}})
assert.equal(git('rev-parse',base+'^{tree}').trim(),'4871f5abb3964578e97bc131b0408869add8a83a')
const {manifest,chunks}=misaPack(),march=manifest.assets.find(a=>a.id==='March')
const limitBytes=march.bytes
const rect={x:140,y:35,width:200,height:256}
const optional=rect.width*rect.height*4*2

function api(before){
  const files=['lib/asset-io.js','lib/assets.js','lib/host-capabilities.js','lib/mono3d.js','lib/spatial.js']
  if(!before)files.push('lib/resource-budget.js')
  const source=bundleModules(files,[],before?{load:file=>git('show',base+':'+file)}:{})
  return new Function(source+'\nreturn {AssetLoader,memoryStore,createSpatialLayer,createResourceLifecycle,'+
    (before?'':'createResourceBudget')+'}')()
}

async function sample(before){
  const {AssetLoader,memoryStore,createSpatialLayer,createResourceLifecycle,createResourceBudget}=api(before)
  let nested,disabledReads=0
  const close=createResourceLifecycle([{dispose(){nested=close.dispose()}}])
  const done=close.dispose()
  await done
  const joined=done===nested
  const guarded=createSpatialLayer({get createPattern(){disabledReads++;throw Error('forbidden')}},
    rect,{snapshot:false,view:()=>null,surface:()=>({getContext:()=>({putImageData(){}})})})
  guarded.dispose()
  assert.equal(joined,!before)
  assert.equal(disabledReads,before?1:0)
  const store=memoryStore(),read=part=>chunks.get(part.sha256)
  const primary=new AssetLoader(manifest,{version,store,read})
  const peer=new AssetLoader(manifest,{version,store,read:assert.fail})
  const context={clearRect(){},save(){},restore(){},createPattern(){return {}},setTransform(){},fillRect(){}}
  const spatial=createSpatialLayer(context,rect,{view:()=>transform(0,0,0,0,.12),
    surface:()=>({getContext:()=>({putImageData(){},flush(){}})})})
  const life=before?createResourceLifecycle([primary,peer,spatial,store]):createResourceBudget([
    {resource:primary,kind:'loader'},{resource:peer,kind:'loader'},
    {resource:spatial,kind:'spatial'},{resource:store,kind:'store'}
  ],{limitBytes})
  const rows=[]
  function measure(point){
    const cacheBytes=store.stats().bytes,spatialBytes=spatial.stats().bytes
    const bytes=cacheBytes+spatialBytes+primary.resourceStats().bytes+peer.resourceStats().bytes
    if(!before)assert.equal(life.stats().bytes,bytes,point)
    rows.push({point,bytes,cacheBytes,spatialBytes})
  }
  async function warm(){
    const bytes=await primary.load('March')
    assert.deepEqual(await peer.load('March',{offline:true}),bytes)
    spatial.upload({})
    spatial.compose()
    spatial.prepare({},1)
  }
  await warm()
  measure('loaded')
  // Both 0.16.1 loaders expose the same store, so summing their cacheBytes
  // plus store.stats().bytes would report three copies that do not exist.
  const wrongSum=primary.resourceStats().cacheBytes+peer.resourceStats().cacheBytes+store.stats().bytes
  assert.equal(wrongSum,3*march.bytes)
  if(!before)await life.enforce()
  measure('checkpoint')
  assert.deepEqual(await peer.load('March',{offline:true}),await primary.load('March',{offline:true}))
  await life.pressure()
  measure('full pressure')
  await life.resume()
  await warm()
  measure('restored')
  await life.dispose()
  measure('disposed')
  assert.equal(peer.stats.requests,0)
  assert.equal(primary.stats.requests,10)
  const loaded=limitBytes+optional
  assert.deepEqual(rows.map(r=>r.bytes),[loaded,before?loaded:limitBytes,0,loaded,0])
  return {rows,primaryReads:primary.stats.requests,offlineReads:peer.stats.requests,
    incorrectCacheSum:wrongSum,disabledReads,joined}
}
console.log(JSON.stringify({base,limitBytes,source:'Misa March in RAM, simulated canvas, byte units',
  before:await sample(true),after:await sample(false)},null,2))
