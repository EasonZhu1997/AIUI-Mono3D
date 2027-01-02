import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdirSync,mkdtempSync,readFileSync,existsSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {runInNewContext} from 'node:vm'
import {setImmediate} from 'node:timers/promises'
import {PNG} from 'pngjs'
import {SequencePlayer} from '../../../lib/sequence.js'
import {turntable} from '../../../examples/glb-preview/turntable.js'
import {sample} from './sample.mjs'
import {convert} from './mesh.mjs'
import {run} from './cli.mjs'

const honey=fileURLToPath(new URL('../../../examples/characters/monkey-v3/Honey.glb',import.meta.url))
const kernel=readFileSync(new URL('../../../assets/mono3d.wasm',import.meta.url))
const settings={preset:'prop',budget:300}
const read=(dir,file)=>readFileSync(join(dir,file))
function temp(t){
  const dir=mkdtempSync(join(tmpdir(),'mono3d-convert-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return dir
}
function edit(change,source=sample()){
  const start=source.readUInt32LE(12)+20
  const doc=JSON.parse(source.toString('utf8',20,start))
  const tail=Buffer.from(source.subarray(start))
  change(doc,tail.subarray(8))
  const raw=Buffer.from(JSON.stringify(doc))
  const json=Buffer.concat([raw,Buffer.alloc((4-raw.length%4)%4,32)])
  const result=Buffer.concat([source.subarray(0,20),json,tail])
  result.writeUInt32LE(result.length,8)
  result.writeUInt32LE(json.length,12)
  return result
}

test('the CLI does not print untrusted metadata from loader warnings',t=>{
  const dir=temp(t),input=join(dir,'robot.glb')
  writeFileSync(input,edit(d=>{d.nodes[0].extras='private-model-metadata'}))
  const cli=fileURLToPath(new URL('./cli.mjs',import.meta.url))
  const result=spawnSync(process.execPath,[cli,'import',input,join(dir,'preview')],{encoding:'utf8'})
  assert.equal(result.status,0)
  assert.equal(JSON.parse(result.stdout).faces,268)
  assert.doesNotMatch(result.stdout+result.stderr,/private-model-metadata/)
})

test('offline sample becomes a reusable mesh and a real 480 × 352 green orbit with padding',async t=>{
  const dir=temp(t),file=join(dir,'robot.glb'),out=join(dir,'result')
  await run(['sample',file])
  const input=readFileSync(file)
  const report=await run(['import',file,out])
  assert.deepEqual(report,JSON.parse(read(out,'mesh.json')))
  assert.equal(report.faces,268)
  assert.equal(report.vertices,504)
  assert.equal(report.budget,300)
  assert.equal(report.overBudget,false)
  assert.equal(report.orbit,'live')
  assert(Math.abs(report.center[0]-2)<1e-5)
  assert.deepEqual(report.green,[76,255])
  const bytes=read(out,'mesh.bin')
  assert.equal(bytes.length,report.vertices*16+report.faces*6)
  assert.deepEqual(read(out,'aiui/assets/mesh.wasm').subarray(16),bytes)
  assert.deepEqual(read(out,'aiui/assets/mono3d.wasm'),kernel)
  const orbit=await turntable(kernel,bytes,report)
  const poster=PNG.sync.read(read(out,'poster.png'))
  assert.deepEqual([poster.width,poster.height],[480,352])
  assert.equal(Buffer.compare(poster.data,orbit.frame(report.posterYaw/360)),0)
  const poses=new Set()
  for(let i=0;i<16;i++){
    const frame=orbit.frame(i/16)
    let lit=0
    for(let j=0;j<frame.length;j+=4){
      const g=frame[j+1]
      if(!g)continue
      const x=(j/4)%480,y=Math.floor(j/1920)
      assert(x>=20&&x<460&&y>=18&&y<334)
      assert.equal(frame[j],Math.round(g*64/255))
      assert.equal(frame[j+2],Math.round(g*94/255))
      lit++
    }
    assert.equal(lit,report.litPixels[i])
    assert(lit>20000)
    poses.add(lit)
  }
  assert(poses.size>8)
  assert.doesNotMatch(read(out,'preview.html').toString(),/fetch\(|https?:\/\/|Bearer|RODIN_API_KEY/)
  await assert.rejects(run(['sample',file]),{code:'EEXIST'})
  await assert.rejects(run(['import',file,out]),{code:'EEXIST'})
  assert.deepEqual(readFileSync(file),input)
  assert.deepEqual(read(out,'mesh.bin'),bytes)
})

test('nested TRS, matrix reflection, non-indexed triangles and source metadata isolation',async()=>{
  const bytes=edit(d=>{
    d.nodes[0].children=[1]
    d.nodes[0].scale=[2,1,3]
    d.nodes[1]={mesh:0,matrix:[-1,0,0,0,0,1,0,0,0,0,1,0,4,2,1,1]}
    d.accessors[0].count=3
    delete d.meshes[0].primitives[0].indices
    d.nodes[1].name='</script><script>throw 123</script>'
  })
  const {mesh,report}=await convert(bytes,settings)
  assert.equal(report.faces,1)
  assert(Math.abs(report.center[0]-10)<.4&&report.center[1]>2&&Math.abs(report.center[2]-1.53)<.01)
  assert.equal(mesh.readUInt16LE(48),0)
  assert.equal(mesh.readUInt16LE(50),2)
  assert.equal(mesh.readUInt16LE(52),1)
  assert(!JSON.stringify(report).includes('script'))
})

test('the actual destination is used consistently across symlinks and parent segments',async t=>{
  const dir=temp(t),input=join(dir,'robot.glb'),existing=join(dir,'result')
  writeFileSync(input,sample())
  mkdirSync(existing)
  writeFileSync(join(existing,'keep'),'original')
  await assert.rejects(run(['import',input,existing]),{code:'EEXIST'})
  if(process.platform!=='win32'){
    const child=join(dir,'real','child'),alias=join(dir,'alias')
    mkdirSync(child,{recursive:true})
    symlinkSync(child,alias)
    await run(['import',input,alias+'/../result'])
    assert(existsSync(join(dir,'real','result','mesh.json')))
    assert(!existsSync(join(existing,'mesh.json')))
    await assert.rejects(run(['import',input,alias]),{code:'EEXIST'})
  }
  assert.equal(read(existing,'keep').toString(),'original')
  assert.deepEqual(readFileSync(input),sample())
})

test('damaged and unsupported input fails before emitting a preview',async t=>{
  const dir=temp(t),file=join(dir,'bad.glb'),out=join(dir,'out')
  for(const [bytes,message] of [
    [sample().subarray(0,-1),/complete binary/],
    [edit(d=>d.extensionsUsed=['KHR_draco_mesh_compression']),/Draco/],
    [edit(d=>d.bufferViews[0].extensions={EXT_meshopt_compression:{}}),/meshopt/],
    [edit(d=>d.images=[{uri:'https://example.invalid/image.png'}]),/external/],
    [edit(d=>d.buffers[0].uri='data:application/octet-stream;base64,'),/embedded/],
    [edit(d=>d.nodes[0].children=[0]),/cyclic/],
    [edit(d=>d.nodes[1].scale=[0,1,1]),/Singular/],
    [edit(d=>d.meshes[0].primitives[0].mode=5),/TRIANGLES/],
    [edit(d=>d.accessors[1].count--),/Incomplete triangle/],
    [edit(d=>d.bufferViews[0].byteLength=16),/range/],
    [edit(d=>d.accessors[0].count=2**40),/range/],
    [edit((d,bin)=>bin.writeUInt16LE(65535,d.bufferViews[1].byteOffset)),/index/],
    [edit((d,bin)=>bin.writeFloatLE(NaN,0)),/Non-finite/],
    [edit(d=>d.accessors[1].sparse={}),/Sparse/],
    [edit(d=>d.meshes[0].primitives[0].targets=[{}]),/Morph/]
  ]){
    writeFileSync(file,bytes)
    await assert.rejects(run(['import',file,out]),message)
    assert(!existsSync(out))
  }
})

test('a budget counts instances. Overruns are rejected by default and never silently simplified',async()=>{
  const input=edit(d=>{
    d.nodes.push({mesh:0,translation:[0,3,0]},{mesh:0,translation:[0,4,0]})
    d.nodes[0].children.push(d.nodes.length-1,d.nodes.length-2)
  })
  await assert.rejects(convert(input,settings),/324 triangles exceed 300/)
  const {report}=await convert(input,{...settings,allowOver:true})
  assert.equal(report.faces,324)
  assert.equal(report.overBudget,true)
  assert.match(report.warnings[0],/24 triangles/)
})

test('a skin without motion needs explicit --rest and cannot be passed off as a clip',async()=>{
  const input=edit(d=>delete d.animations,readFileSync(honey))
  await assert.rejects(convert(input,{...settings,budget:750}),/1 skin.*0 clip/)
  await assert.rejects(convert(input,{...settings,budget:750,clip:0}),/no motion/)
  const {report}=await convert(input,{...settings,budget:750,rest:true})
  assert.match(report.warnings[0],/static default/)
  assert.equal(report.clips,0)
  assert.equal(report.skins,1)
})

async function ink(dir,early=false){
  const app=JSON.parse(read(dir,'app.json')),agent=JSON.parse(read(dir,'agent.json'))
  assert.equal(agent.id,'develop.rokid.agent.'+read(dir,'.aix/agent-id').toString().trim())
  assert.equal(agent.version,app.nativeVersion)
  assert.equal(agent.name,app.agentName)
  const file='pages/index/index.ink'
  const ink=read(dir,file).toString()
  assert(ink.length<128*1024)
  assert.doesNotMatch(ink,/fetch\(|https?:\/\/|RODIN_API_KEY|Bearer|import\(/)
  JSON.parse(ink.match(/<script def>(.*?)<\/script>/)[1])
  const frames=[],queued=new Map()
  let id=0,flushes=0
  const ctx={createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
    putImageData:image=>frames.push(Buffer.from(image.data)),flush:()=>flushes++}
  const scope={navigator:{renderingEnabled:true},wx:{createCanvasContext:()=>ctx},requestAnimationFrame:fn=>{queued.set(id,fn);return id++},
    cancelAnimationFrame:n=>queued.delete(n)}
  const source=ink.match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/^import (\w+) from '([^']+)'/gm,(_,key,path)=>{
    if(key!=='wx')scope[key]=new Blob([read(dir,path.replace('../../',''))])
    return ''
  }).replace('export default {','globalThis.page={')
  runInNewContext(source,scope)
  const {page}=scope
  page.setData=next=>Object.assign(page.data,next)
  page.onShow()
  page.onReady()
  if(early)page.onUnload()
  for(let i=0;i<100;i++){
    await setImmediate()
    if(frames.length)break
    if(i===99)await new Promise(r=>setTimeout(r,50))
  }
  if(early){assert.equal(frames.length,0);assert.equal(queued.size,0);return}
  assert.equal(page.data.message,'')
  assert.equal(frames.length,1)
  assert.equal(flushes,1)
  const stale=queued.get(0)
  scope.navigator.renderingEnabled=false
  queued.delete(0)
  stale()
  page.onShow()
  assert.equal(queued.size,0)
  assert.equal(frames.length,1)
  scope.navigator.renderingEnabled=true
  page.onShow()
  page.onShow()
  stale()
  assert.equal(queued.size,1)
  assert.equal(frames.length,2)
  page.onUnload()
  assert.equal(queued.size,0)
  assert.equal(page.paint,null)
  return frames[0]
}

test('Ink runtime consumes the same live mesh and cancels even RAF handle zero or late setup',async t=>{
  const dir=temp(t),out=join(dir,'preview'),file=join(dir,'input.glb')
  writeFileSync(file,sample())
  const report=await run(['import',file,out])
  const renderer=await turntable(kernel,read(out,'mesh.bin'),report)
  const app=join(out,'aiui')
  assert.equal(Buffer.compare(await ink(app),renderer.frame(0)),0)
  await ink(app,true)
})

test('actual skinned GLB uses texture/alpha orbit plus a separate M3S clip and separate Ink player',async t=>{
  const dir=temp(t),out=join(dir,'preview')
  const args=['import',honey,out,'--preset','character']
  await assert.rejects(run(args),/--clip/)
  const report=await run([...args,'--clip','0'])
  assert.equal(report.faces,500)
  assert.equal(report.motion.count,24)
  assert.equal(report.orbit,'baked')
  const player=new SequencePlayer(read(out,'motion.m3s'))
  const first=player.seek(0).slice()
  assert.notEqual(Buffer.compare(player.seek(6),first),0)
  assert.equal(Buffer.compare(PNG.sync.read(read(out,'motion.png')).data,first),0)
  assert.equal(Buffer.compare(await ink(join(out,'motion-aiui')),first),0)
  const orbit=new SequencePlayer(read(out,'orbit.m3s'))
  assert.equal(Buffer.compare(await ink(join(out,'aiui')),orbit.seek(0)),0)
  assert.equal(orbit.count,160)
  for(const [page,asset] of [['motion.html','motion.m3s'],['preview.html','orbit.m3s']]){
    const encoded=read(out,page).toString().match(/const bytes=decode\('([^']+)'\)/)[1]
    assert.deepEqual(Buffer.from(encoded,'base64'),read(out,asset))
  }
})

test('zeroed skin weights and non-increasing animation keys fail before Three can repair them',async()=>{
  const glb=readFileSync(honey)
  const corrupt=(change)=>edit((d,bin)=>{
    const view=i=>{
      const a=d.accessors[i]
      return bin.subarray((d.bufferViews[a.bufferView].byteOffset??0)+(a.byteOffset??0))
    }
    change(d,view)
  },glb)
  const zero=corrupt((d,view)=>{
    const a=d.meshes[d.nodes.find(n=>n.skin!==undefined).mesh].primitives[0].attributes.WEIGHTS_0
    view(a).fill(0,0,d.accessors[a].componentType===5126?16:4)
  })
  await assert.rejects(convert(zero,settings),/weight sum/)
  const time=corrupt((d,view)=>view(d.animations[0].samplers[0].input).writeFloatLE(0,4))
  await assert.rejects(convert(time,settings),/increasing/)
})

test('offline build veto applies to both renderers before writing or packing',async t=>{
  const {build}=await import('./build.mjs')
  const out=join(temp(t),'blocked')
  for(const renderer of ['native','auto','wasm']){
    await assert.rejects(build(sample(),out,{...settings,renderer,renderingEnabled:false,pack:true}),/rendering-disabled/)
    assert(!existsSync(out))
  }
})

test('offline Ink import keeps orbit and selected skin in isolated GLBs, with no source names',async t=>{
  const dir=temp(t),file=join(dir,'input.glb'),out=join(dir,'result')
  writeFileSync(file,edit(doc=>{
    for(const m of doc.materials)m.alphaMode='OPAQUE'
    doc.animations[0].name='private-binding'
  },readFileSync(honey)))
  const report=await run(['import',file,out,'--preset','character','--clip','0','--renderer','auto'])
  assert.equal(report.ink.renderer,'native')
  assert.equal(report.local,true)
  assert(report.warnings.some(w=>w.includes('BIN')))
  for(const [folder,clip] of [['aiui','Orbit'],['motion-aiui','Clip0']]){
    const root=join(out,folder)
    const data=read(root,'assets/actor.glb')
    const doc=JSON.parse(data.subarray(20,20+data.readUInt32LE(12)))
    assert.deepEqual(doc.animations.map(a=>a.name),[clip])
    assert.equal(doc.skins.length,1)
    assert(!data.includes('private-binding'))
    assert.doesNotMatch(read(root,'pages/index/index.ink').toString(),/\.wasm|private-binding/)
  }
  assert(!JSON.stringify(report).includes('private-binding'))
  const blocked=join(dir,'blocked')
  await assert.rejects(run(['import',honey,blocked,'--preset','character','--rest','--renderer','native']),/material/)
  assert(!existsSync(blocked))
  await assert.rejects(run(['import',honey,blocked,'--preset','character','--rest',
    '--host','0.22.0-rc.20261226144220','--renderer','auto']),/stable Ink/)
  assert(!existsSync(blocked))
  const fallback=await run(['import',honey,blocked,'--preset','character','--rest','--renderer','auto'])
  assert.equal(fallback.ink.reason,'material')
  assert(existsSync(join(blocked,'aiui/assets/orbit.wasm')))
})
