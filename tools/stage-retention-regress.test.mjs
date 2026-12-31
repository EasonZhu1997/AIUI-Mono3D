// Regression from a pre-push review: an onDemand head stage kept
// the whole motion track (201,600 B for jog) alive through its held-frame
// record after hide and after dispose, while resourceStats reported 0.
// Weak references only, with an explicit GC between steps.
import test from 'node:test'
import assert from 'node:assert/strict'
import {setFlagsFromString} from 'node:v8'
import {runInNewContext} from 'node:vm'
import {setImmediate as drain} from 'node:timers/promises'
import {Clock,plane} from './playback-fixtures.mjs'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'
import {CharacterRack} from '../lib/character.js'
import {createQualityStage} from '../lib/quality.js'

setFlagsFromString('--expose-gc')
const gc=runInNewContext('gc')
async function collect(ref){
  for(let i=0;i<6;i++){await drain();gc()}
  return ref.deref()?.byteLength??0
}
test('a hidden or disposed quality head stage keeps no motion buffer alive',async()=>{
  const gym=gymAssets(),select=CharacterRack.prototype.select
  let latest
  CharacterRack.prototype.select=async function(...args){
    const v=await select.apply(this,args)
    const actor=this.current,frame=actor.frame
    actor.frame=function(pose,...rest){latest=new WeakRef(pose.buffer);return frame.call(this,pose,...rest)}
    return v
  }
  const rows=[]
  try{
    for(const mode of ['head','fixed'])for(const onDemand of [false,true])
    for(const holdStill of mode==='head'&&onDemand?[false,true]:[false])for(const clip of ['jog','boxing']){
      const host=new Clock()
      const s=createQualityStage(plane(),{meta:gym.meta,read:id=>gym.files[id],host,now:()=>host.nowMs,
        profile:{hz:40,onDemand,holdStill},scene:{camera:{mode},layers:[{asset:'original',clip}]}})
      await s.show()
      host.advance(150)
      const weak=latest,initial=weak.deref()?.byteLength??0
      await s.hide()
      const hidden=await collect(weak)
      await s.show();host.advance(300);await s.dispose()
      const disposed=await collect(latest)
      rows.push({mode,onDemand,holdStill,clip,initial,hidden,disposed})
    }
  }finally{CharacterRack.prototype.select=select}
  for(const r of rows){
    assert(r.initial>0,JSON.stringify(r))
    // Previously: head + onDemand kept 201,600 B after hide and after dispose.
    assert.equal(r.hidden,0,JSON.stringify(r))
    assert.equal(r.disposed,0,JSON.stringify(r))
  }
})
