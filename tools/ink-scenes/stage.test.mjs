import assert from 'node:assert/strict'
import test from 'node:test'
import {loadCharacter} from '../../lib/character.js'
import {createCharacterLod} from '../../lib/character-lod.js'
import {groups} from '../../examples/characters/misa-eye-v3/model.mjs'
import {eyeLodTiers,packCharacterLod} from '../character-lod.mjs'
import {stageFixture} from './stage.mjs'

for(const actors of [1,2])for(const scale of [1,2]){
  test(actors+' actor(s) at '+scale+'x, all rows and sample planes under overlapping poses',async()=>{
    const {scene,ctx,open,frame,samples}=await stageFixture(actors,scale)
    const plain=open(),batch=open({batch:true}),tight=open({batch:true,maxBatchBytes:0})
    const screen=Buffer.from(ctx.bytes.buffer)
    const rgba=Buffer.alloc(screen.length),work=Buffer.alloc(samples.length)
    try{
      for(let i=0;i<150;i++){
        const f=frame(i)
        assert(plain.draw(f))
        rgba.set(screen)
        work.set(samples)
        for(const s of [batch,tight]){
          assert(s.draw(f))
          assert(work.equals(samples),'depth or intensity '+i)
          assert(rgba.equals(screen),'RGBA '+i)
          assert.deepEqual(s.stats().rows,actors===1?[i]:[i,(i+35)%150])
        }
      }
      assert.equal(plain.stats().batch.draws,actors*150)
      assert.equal(batch.stats().batch.draws,150)
      assert.equal(tight.stats().batch.draws,actors*150)
      assert.equal(ctx.flushes,450)
      batch.pressure()
      assert.equal(batch.stats().batch.drawsPerFrame,actors)
      scene.layers.at(-1).camera={...scene.camera}
      assert.equal(open({batch:true,fallback:reason=>reason}),'camera')
      assert.equal(ctx.flushes,450)
    }finally{plain.dispose();batch.dispose();tight.dispose()}
  })
}

test('native LOD bands use hysteresis at exact boundaries and never keep an evicted choice',async()=>{
  const {base,lod,files}=packCharacterLod('original',groups,eyeLodTiers)
  const actor=await loadCharacter(base.descriptor,base.bytes)
  const tiers=createCharacterLod(actor,{lod,read:id=>files[id]})
  try{
    assert.equal(tiers.select(100).actor,actor)
    assert(await tiers.prepare())
    let pick=tiers.full
    for(const [area,level] of [[4096.01,0],[4096,1],[5183.99,1],[5184,0],[1600,2],
      [2303.99,2],[2304,1],[1600.01,1],[0,2],[5184,0],[0,2]]){
      pick=tiers.select(area,pick)
      assert.equal(pick.level,level)
    }
    for(const val of [-1,Infinity,NaN])assert.throws(()=>tiers.select(val,pick),RangeError)
    tiers.pressure()
    assert.equal(tiers.select(0,pick).actor,actor)
    assert(await tiers.prepare())
    assert.equal(tiers.select(1900,pick).level,1)
  }finally{tiers.dispose();actor.dispose()}
})
