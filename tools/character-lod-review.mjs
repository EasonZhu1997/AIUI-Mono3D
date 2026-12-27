// Run separately from original-quality timing. Read the files emitted by
// character-lod-preview.mjs, then replay the existing 8 x 2 x 121 sweep.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {loadCharacter} from '../lib/character.js'
import {createCharacterLod} from '../lib/character-lod.js'
import {groups} from '../examples/characters/misa-eye-v3/model.mjs'
import {lodView,openLodCanvas} from '../examples/characters/misa-gym/lod.js'
import {packCharacter,digest} from './character.mjs'
import {eyeWorldPoses} from './character-lod-preview.mjs'
import {verifyLodSweep} from './raster-lod-sweep.mjs'
import {transferStage,view} from './raster-transfer-fixtures.mjs'

const dir=process.argv[2]
if(!dir)throw Error('Usage: node tools/character-lod-review.mjs PREVIEW_DIRECTORY')
const lod=JSON.parse(readFileSync(join(dir,'original.lod.json'),'utf8'))
assert.equal(lod.levels.length,2)
const base=packCharacter('original',groups)
const files=new Map([['original',base.bytes]])
const read=id=>files.get(id)
for(const [i,{descriptor:d}] of lod.levels.entries()){
  assert.equal(d.id,'original-lod'+(i+1))
  const bytes=readFileSync(join(dir,d.id+'.wasm'))
  assert.equal(digest(bytes),d.sha256)
  files.set(d.id,bytes)
}
const original=await loadCharacter(base.descriptor,base.bytes)
const gap=createCharacterLod(original,{lod,read:id=>id==='original-lod1'?null:read(id)})
assert(await gap.prepare())
assert.equal(gap.loaded,1)
assert.equal(gap.select(4096).level,0)
assert.equal(gap.select(1600).level,2)
gap.dispose()
const limited=createCharacterLod(original,{lod,read,capacity:1})
assert(await limited.prepare())
assert.equal(limited.loaded,1)
assert.equal(limited.select(0).level,1)
limited.dispose()

const actors=[original]
for(const {descriptor:d} of lod.levels)actors.push(await loadCharacter(d,read(d.id)))
const levels=[{faces:base.descriptor.faces},...lod.levels.map(t=>({...t,faces:t.descriptor.faces}))]
const ctx=transferStage(),player=await openLodCanvas(ctx,{descriptor:base.descriptor,lod,read})
try{
  assert(await player.prepare())
  const rows=eyeWorldPoses(0,1350),camera={matrix:new Float32Array(12)}
  verifyLodSweep(levels,([id,seconds,angle,pitch,zoom],last,next)=>{
    const row=150*id+Math.round(60*seconds),yaw=angle*180/Math.PI
    const pose=new Float32Array(rows.buffer,rows.byteOffset+row*1344,336)
    const result=player.draw(pose,{zoom,yaw,pitch})
    assert.equal(result.level,next)
    assert.equal(result.faces,levels[next].faces)
    lodView(camera,zoom,yaw,pitch)
    const now=ctx.pixels,reference=original.frame(pose,camera)
    if(next)assert(view(now).equals(view(actors[next].frame(pose,camera))))
    const same=last===next?null:last===0?reference:actors[last].frame(pose,camera)
    return {now,reference,same}
  })
  assert.equal(ctx.traffic.puts,8*2*121)
  assert.equal(ctx.traffic.flushes,ctx.traffic.puts)
  console.log(JSON.stringify({traffic:ctx.traffic,source:'character ABI 1',original:base.descriptor.sha256}))
}finally{
  player.dispose()
  for(const actor of actors)actor.dispose()
}
