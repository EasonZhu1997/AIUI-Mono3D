import assert from 'node:assert/strict'
import test from 'node:test'
import {characterTag,loadCharacter} from '../lib/character.js'
import {createCharacterLod,characterLodTag} from '../lib/character-lod.js'
import {groups} from '../examples/characters/misa-eye-v3/model.mjs'
import {lodView,openLodCanvas} from '../examples/characters/misa-gym/lod.js'
import {digest,packCharacter} from './character.mjs'
import {buildCharacterLevels,eyeLodTiers,packCharacterLod} from './character-lod.mjs'
import {eyeWorldPoses} from './character-lod-preview.mjs'
import {planeBytes,transferStage,view} from './raster-transfer-fixtures.mjs'

let sample
function fixture(){
  if(!sample){
    const data=packCharacterLod('original',groups,eyeLodTiers.slice(0,1))
    const raw=eyeWorldPoses(37,2),pose=new Float32Array(raw.buffer,raw.byteOffset,336)
    sample={...data,pose,read:id=>id==='original'?data.base.bytes:data.files[id]}
  }
  return sample
}
const copy=x=>JSON.parse(JSON.stringify(x))
const camera={yaw:0,matrix:[1,0,0,0,0,1,0,0,0,0,1,0]}

test('LOD building keeps the original ABI 1 file and all group bindings',()=>{
  const {base,lod,files}=fixture(),level=lod.levels[0].descriptor
  assert.deepEqual(base,packCharacter('original',groups))
  assert.equal(base.descriptor.abi,1)
  assert.deepEqual([base.descriptor.faces,level.faces,level.vertices],[1000,990,864])
  assert.equal(lod.version,1)
  assert.equal(level.groups,86)
  assert.deepEqual(level.slots,base.descriptor.slots)
  assert.deepEqual(Object.keys(files),['original-lod1'])
  assert.equal(characterTag(files[level.id]),level.tag)
  assert.equal(characterLodTag(base.descriptor,copy(lod).levels),lod.tag)
  assert.equal(level.meshSha256,'2132c0433dc91486f9eae3c2ce168bd2a632c5ead505fa5ae8970649fa3630a8')
})

test('coarse rigid patches preserve the rear jog silhouette without replacing the reduced mesh',async()=>{
  const {base,lod,files}=packCharacterLod('original',groups,eyeLodTiers)
  const d=lod.levels[1].descriptor
  assert(d.faces<lod.levels[0].descriptor.faces&&lod.levels[0].descriptor.faces<base.descriptor.faces)
  const original=await loadCharacter(base.descriptor,base.bytes),lower=await loadCharacter(d,files[d.id])
  try{
    const rows=eyeWorldPoses(6*150+62,3),camera={matrix:new Float32Array(12)}
    for(let i=62;i<=64;i++){
      const pose=new Float32Array(rows.buffer,rows.byteOffset+(i-62)*1344,336)
      lodView(camera,.18+.72*Math.abs(60-i)/60,(Math.PI+6*.42+.009*i)*180/Math.PI,.08*Math.sin(i*.051))
      const a=original.frame(pose,camera),b=lower.frame(pose,camera)
      let edges=0,union=0
      for(let k=3;k<a.length;k+=4){
        if(a[k]||b[k])union++
        if(a[k]!==b[k])edges++
      }
      assert(union>0&&edges/union<=.01,JSON.stringify({i,edges,union,faces:d.faces}))
    }
  }finally{original.dispose();lower.dispose()}
})

test('invalid geometry, empty reductions, swapped roles and stale tables fail closed',async()=>{
  const points=[0,0,0,0,0,1,100,0,0,0,0,1,0,0,100,0,0,1]
  for(const face of [[0,1,3],[0,1,1],[0,1],[]])
    assert.throws(()=>buildCharacterLevels([[2,99,points,face]],[]),RangeError)
  const flat=points.slice()
  flat[12]=200;flat[14]=0
  assert.throws(()=>buildCharacterLevels([[2,99,flat,[0,1,2]]],[]),/Degenerate/)
  const badNormal=points.slice()
  badNormal[5]=0
  assert.throws(()=>buildCharacterLevels([[2,99,badNormal,[0,1,2]]],[]),/Zero vertex normal/)
  badNormal[5]=NaN
  assert.throws(()=>buildCharacterLevels([[2,99,badNormal,[0,1,2]]],[]),/Vertex/)
  assert.throws(()=>buildCharacterLevels([[2,99,points,[0,1,2]]],eyeLodTiers),/reduce/)
  const {base,lod,pose}=fixture(),actor=await loadCharacter(base.descriptor,base.bytes)
  const read=assert.fail
  for(const mutate of [
    d=>d.version++,d=>d.source='other',d=>d.tag++,d=>d.levels[0].enter++,
    d=>d.levels[0].enter=d.levels[0].exit,d=>d.levels[0].descriptor.scale=2,
    d=>d.levels[0].descriptor.faces=1000,d=>d.levels[0].descriptor.slots.pop(),
    d=>d.levels[0].descriptor.meshTag++
  ]){
    const bad=copy(lod)
    mutate(bad)
    assert.throws(()=>createCharacterLod(actor,{lod:bad,read}),/LOD/)
  }
  const invalid=createCharacterLod(actor,{lod,read:()=>base.bytes})
  await assert.rejects(invalid.prepare(),/module mismatch/)
  assert.equal(invalid.loaded,0)
  assert.equal(invalid.select(0).actor,actor)
  invalid.dispose()
  // Even if the module identity is updated, the old mesh tag must fail.
  const changed=copy(lod),d=changed.levels[0].descriptor
  const bad=Buffer.from(fixture().files[d.id])
  bad[bad.length-1249]^=1
  d.tag=characterTag(bad);d.sha256=digest(bad)
  changed.tag=characterLodTag(base.descriptor,changed.levels)
  const stale=createCharacterLod(actor,{lod:changed,read:()=>bad})
  await assert.rejects(stale.prepare(),/mesh mismatch/)
  assert.equal(stale.select(0).actor,actor)
  stale.dispose()
  assert.equal(actor.frame(pose,camera).byteLength,planeBytes)
  actor.dispose()
})

test('a matching tag cannot admit invalid geometry counts or incomplete bindings',async()=>{
  const {base,lod}=fixture(),actor=await loadCharacter(base.descriptor,base.bytes)
  try{
    for(const mutate of [
      d=>d.faces=0,d=>d.faces=NaN,d=>d.faces=1.5,d=>d.vertices=2,d=>d.vertices=NaN,
      d=>d.slots[0]=d.slots[1],d=>delete d.slots[1]
    ]){
      const bad=copy(lod)
      mutate(bad.levels[0].descriptor)
      bad.tag=characterLodTag(base.descriptor,bad.levels)
      assert.throws(()=>createCharacterLod(actor,{lod:bad,read:assert.fail}),/LOD geometry/)
    }
  }finally{actor.dispose()}
})

test('replacing a source binding retires pending and published levels for that actor',async()=>{
  const {base,lod,read,pose}=fixture(),actor=await loadCharacter(base.descriptor,base.bytes)
  const replacement=await loadCharacter({...base.descriptor,id:'other'},base.bytes)
  const proxy={descriptor:actor.descriptor,frame:actor.frame}
  let release,reads=0
  const models=createCharacterLod(proxy,{lod,read(id){
    if(++reads===1)return new Promise(resolve=>{release=()=>resolve(read(id))})
    return read(id)
  }})
  try{
    const pending=models.prepare()
    await Promise.resolve()
    Object.assign(proxy,replacement)
    release()
    assert(!await pending)
    assert.equal(models.loaded,0)
    assert(!await models.prepare())
    assert.equal(reads,1)
    Object.assign(proxy,actor)
    assert(await models.prepare())
    const lower=models.select(0)
    assert.equal(lower.level,1)
    Object.assign(proxy,replacement)
    const choice=models.select(0,lower)
    assert.equal(choice.level,0)
    assert.equal(models.loaded,0)
    assert.throws(()=>lower.actor.frame(pose,camera),/Disposed/)
    assert.equal(choice.actor.frame(pose,camera).byteLength,planeBytes)
  }finally{models.dispose();actor.dispose();replacement.dispose()}
})

test('exact area boundaries, stale choices, immutable levels and explicit recovery',async()=>{
  const {base,lod,read}=fixture(),actor=await loadCharacter(base.descriptor,base.bytes)
  const data=copy(lod),seen=[]
  const models=createCharacterLod(actor,{lod:data,read(id){seen.push(id);return read(id)}})
  data.levels[0].exit=4444
  data.levels[0].descriptor.tag++
  assert.equal(models.select(0).actor,actor)
  assert.equal(seen.length,0)
  const started=models.prepare()
  assert.equal(models.prepare(),started)
  assert(await started)
  let previous
  const choices=[9999,4097,4096,4097,5183,5184,0].map(area=>
    (previous=models.select(area,previous)).level)
  assert.deepEqual(choices,[0,0,1,1,1,0,1])
  for(const area of [-1,Infinity,NaN])assert.throws(()=>models.select(area),/selection/)
  assert.deepEqual(seen,['original-lod1'])
  models.pressure()
  assert.equal(models.loaded,0)
  assert.equal(models.select(5000,previous).actor,actor)
  assert.throws(()=>previous.actor.frame(),/Disposed/)
  assert.equal(seen.length,1)
  assert(await models.prepare())
  assert.equal(models.select(5000,previous).level,0)
  assert.equal(models.select(4096).level,1)
  assert.equal(seen.length,2)
  models.dispose()
  assert.throws(()=>models.select(0),/Disposed/)
  assert(!await models.prepare())
  actor.dispose()
})

test('base and reduced actors rebind their planes and installed scene after Wasm memory renewal',async()=>{
  const {base,lod,read,pose}=fixture()
  const instantiate=WebAssembly.instantiate,memories=[]
  let actor,models
  try{
    WebAssembly.instantiate=async(...args)=>{
      const result=await instantiate(...args)
      memories.push(result.instance.exports.memory)
      return result
    }
    actor=await loadCharacter(base.descriptor,base.bytes)
    models=createCharacterLod(actor,{lod,read})
    assert(await models.prepare())
  }finally{WebAssembly.instantiate=instantiate}
  const scene=Float32Array.of(-1,1,1,1,1,1,200)
  try{
    assert.equal(memories.length,2)
    for(const choice of [models.full,models.select(0)]){
      const memory=memories[choice.level]
      const paint=()=>choice.actor.frame(pose,camera,{scene})
      const prior=paint(),rgba=Buffer.from(prior)
      const depth=()=>new Uint8Array(memory.buffer,280000,planeBytes)
      const z=Buffer.from(depth())
      assert.equal(prior.buffer,memory.buffer)
      // Both modules use fixed 25-page heaps. Even grow(0) detaches all
      // old views. Reinstall the same immutable scene into the new views.
      assert.throws(()=>memory.grow(1),RangeError)
      assert.equal(memory.grow(0),25)
      assert.equal(prior.byteLength,0)
      new Float32Array(memory.buffer,269336,7).fill(0)
      const Native=Float32Array
      try{
        globalThis.Float32Array=new Proxy(Native,{construct(target,args){
          if(args[0]===memory.buffer&&args[1]===5400)throw RangeError('camera allocation')
          return Reflect.construct(target,args)
        }})
        assert.throws(paint,/camera allocation/)
      }finally{globalThis.Float32Array=Native}
      const next=paint()
      assert.equal(next.buffer,memory.buffer)
      assert(view(next).equals(rgba))
      assert(view(depth()).equals(z))
      assert.strictEqual(paint(),next)
    }
  }finally{models.dispose();actor.dispose()}
})

test('absent, missing and pressure-limited levels never require a runtime rebuild',async()=>{
  const {base,lod,read}=fixture(),actor=await loadCharacter(base.descriptor,base.bytes)
  for(const options of [{read:assert.fail},{lod,capacity:0,read:assert.fail},{lod,read:()=>null},
    {lod,read(){throw Object.assign(Error('missing'),{code:'ENOENT'})}}]){
    const models=createCharacterLod(actor,options)
    assert(!await models.prepare())
    assert.equal(models.select(0).actor,actor)
    models.dispose()
  }
  let attempts=0
  const failed=createCharacterLod(actor,{lod,read(){
    attempts++
    throw Object.assign(Error('pressure'),{code:'ENOMEM'})
  }})
  await assert.rejects(failed.prepare(),/pressure/)
  for(let i=0;i<4;i++)assert.equal(failed.select(0).level,0)
  assert.equal(attempts,1)
  failed.dispose()
  let release
  const delayed=createCharacterLod(actor,{lod,read:()=>new Promise(resolve=>{release=resolve})})
  const pending=delayed.prepare()
  await Promise.resolve()
  delayed.pressure()
  assert(!await pending)
  release(read('original-lod1'))
  assert.equal(delayed.loaded,0)
  delayed.dispose()
  actor.dispose()
})

test('real Hello pose drives the 480 x 352 canvas from committed alpha coverage',async()=>{
  const {base,lod,read,pose}=fixture(),ctx=transferStage(),original=await loadCharacter(base.descriptor,base.bytes)
  const player=await openLodCanvas(ctx,{descriptor:base.descriptor,lod,read})
  assert(await player.prepare())
  const before=pose.slice()
  const paint=zoom=>{
    const result=player.draw(pose,{zoom})
    let area=0
    for(let i=3;i<ctx.pixels.length;i+=4)if(ctx.pixels[i])area++
    assert(area>0)
    assert.equal(result.area,area)
    return result
  }
  const first=paint(1)
  assert(view(ctx.pixels).equals(view(original.frame(pose,camera))))
  const small=paint(.35),reduced=paint(.35)
  const d=lod.levels[0].descriptor,lower=await loadCharacter(d,read(d.id))
  const scaled={yaw:0,matrix:[.35,0,0,0,0,.35,0,0,0,0,1,0]}
  assert(view(ctx.pixels).equals(view(lower.frame(pose,scaled))))
  lower.dispose()
  const large=paint(1),last=paint(1)
  assert.deepEqual([first.level,small.level,reduced.level,large.level,last.level],[0,0,1,1,0])
  assert(small.pending&&large.pending&&!reduced.pending&&!last.pending)
  assert(small.area<=4096&&large.area>=5184)
  assert.equal(reduced.faces,990)
  assert.deepEqual(pose,before)
  assert.deepEqual([ctx.traffic.alloc,ctx.traffic.puts,ctx.traffic.flushes],[1,5,5])
  assert.equal(ctx.traffic.putBytes,5*planeBytes)
  assert(view(ctx.pixels).equals(view(original.frame(pose,camera))))
  console.log(JSON.stringify({first,small,reduced,large,last,puts:ctx.traffic.puts}))
  const flush=ctx.flush
  ctx.flush=()=>{throw Error('failed flush')}
  assert.throws(()=>paint(.35),/failed flush/)
  ctx.flush=flush
  assert.equal(paint(.35).level,0)
  assert.equal(paint(.35).level,1)
  assert.equal(player.draw(pose,{zoom:.35,original:true}).level,0)
  player.pressure()
  assert.equal(paint(.35).level,0)
  assert.equal(paint(.35).level,0)
  player.dispose()
  assert.throws(()=>paint(1),/Disposed/)
  original.dispose()
})

test('empty coverage is valid and rejected poses or failed uploads cannot advance the level',async()=>{
  const {base,lod,read,pose}=fixture(),ctx=transferStage()
  const player=await openLodCanvas(ctx,{descriptor:base.descriptor,lod,read})
  try{
    assert(await player.prepare())
    const outside=pose.slice(),bad=pose.slice()
    for(let i=3;i<outside.length;i+=12)outside[i]+=100
    bad[0]=NaN
    const empty=player.draw(outside)
    assert.deepEqual([empty.level,empty.area,empty.pending],[0,0,true])
    assert(ctx.pixels.every(x=>x===0))
    for(const options of [{zoom:0},{zoom:NaN},{pitch:Infinity},{yaw:NaN}])
      assert.throws(()=>player.draw(pose,options),/view/)
    assert.throws(()=>player.draw(bad),/pose/)
    const put=ctx.putImageData
    ctx.putImageData=()=>{throw Error('upload failed')}
    assert.throws(()=>player.draw(pose),/upload failed/)
    ctx.putImageData=put
    assert.deepEqual([ctx.traffic.puts,ctx.traffic.flushes],[1,1])
    assert.equal(player.draw(pose).level,1)
    assert.equal(player.draw(pose).level,0)
    assert.deepEqual([ctx.traffic.puts,ctx.traffic.flushes],[3,3])
  }finally{player.dispose()}
})

for(const phase of ['putImageData','flush'])test('a newer LOD draw supersedes a stale '+phase+' callback',async()=>{
  const {base,lod,read,pose}=fixture(),ctx=transferStage()
  const player=await openLodCanvas(ctx,{descriptor:base.descriptor,lod,read})
  try{
    assert(await player.prepare())
    let latest
    const original=ctx[phase]
    ctx[phase]=(...args)=>{
      ctx[phase]=original
      original(...args)
      latest=player.draw(pose,{zoom:.35})
    }
    assert.equal(player.draw(pose),false)
    assert.equal(ctx.traffic.flushes,phase==='putImageData'?1:2)
    assert(latest.pending&&latest.area<=4096)
    assert.equal(player.draw(pose,{zoom:.35}).level,1)
  }finally{player.dispose()}
})

test('a plain canvas reader loads only the original and survives an optional allocation failure',async()=>{
  const {base,lod,read,pose}=fixture()
  for(const optional of [undefined,lod]){
    const ctx=transferStage(),reads=[]
    const player=await openLodCanvas(ctx,{descriptor:base.descriptor,lod:optional,read(id){
      reads.push(id)
      if(id!=='original')throw Object.assign(Error('low memory'),{code:'ENOMEM'})
      return read(id)
    }})
    assert.deepEqual(reads,['original'])
    if(optional)await assert.rejects(player.prepare(),/low memory/)
    else assert(!await player.prepare())
    for(let i=0;i<3;i++)assert.equal(player.draw(pose,{zoom:.25,pitch:.04,yaw:30}).level,0)
    assert.deepEqual(reads,optional?['original','original-lod1']:['original'])
    assert.equal(ctx.traffic.puts,3)
    player.dispose()
  }
})
