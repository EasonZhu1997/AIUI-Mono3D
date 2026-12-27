// Optional integration suite. Run in a tree containing the editor and markers.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Clock,plane} from './playback-fixtures.mjs'
import {openScene} from '../examples/scene-editor/scene.js'
import {markClip,eventsBetween} from './authoring/markers.js'
import {defineScene} from '../lib/scene.js'
import {createStage} from '../lib/stage.js'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'
import {studioLines} from '../examples/characters/misa-gym/studio.js'

const {meta,files}=gymAssets(),read=id=>files[id]
const layer={asset:'original',clip:'jog'}
const events=[{row:0,id:'start'},{row:3,id:'step'},{row:3,id:'cue'},{row:149,id:'end'}]
const jog=markClip({count:150,fps:60},events)
const boxing=markClip({count:72,fps:48},[{id:'start',row:0},{id:'jab',row:1}])

function run(scene,tracks,handler,backgroundLines){
  const frames=[],marks=[],errors=[],ctx=plane(),host=new Clock()
  const stage=createStage(ctx,{meta,read,host,scene,backgroundLines,markers:{tracks,eventsBetween},
    onError:e=>errors.push(e),plugins:[{onFrame:f=>frames.push(f),onEvent(e){
      if(e.type==='marker'){marks.push(e);handler?.(stage,e)}
    }}]})
  return {stage,frames,marks,errors,ctx,host}
}

test('editor → exported scene and sidecar JSON → Stage → legacy editor, same paused Gym pixels',async t=>{
  const ctx=plane()
  const editor=await openScene(ctx,{layers:[layer]},{meta,read,host:new Clock(),events})
  t.after(()=>editor.player.dispose())
  editor.rotate(-37)
  const scene=JSON.parse(JSON.stringify(editor.scene))
  const raw=JSON.parse(JSON.stringify(editor.markers))
  const sidecar=markClip(raw,raw.events)
  assert.deepEqual(defineScene(scene),editor.scene)
  const s=run(scene,{jog:sidecar},null,studioLines())
  t.after(()=>s.stage.dispose())
  s.stage.setPaused(true)
  assert(await s.stage.show())
  const compare=row=>{
    assert.equal(s.frames.at(-1).layers[0].row,row)
    assert.equal(editor.frame.row,row)
    assert.equal(Buffer.compare(Buffer.from(s.ctx.bytes.buffer),Buffer.from(ctx.bytes.buffer)),0,'row '+row)
  }
  compare(0)
  for(const row of [3,149,14,3,0,2]){
    editor.seek(row)
    assert(s.stage.seek('0',row))
    compare(row)
    assert.deepEqual(editor.frame.hits,[])
  }
  assert.throws(()=>s.stage.seek('0',150),/Source row/)
  assert.deepEqual(s.marks.map(e=>e.id),['start'])
  s.stage.setPaused(false)
  s.host.wake(25)
  assert.deepEqual(s.marks.map(e=>e.id),['start','step','cue'])
  const fallback=await openScene(ctx,scene,{meta,read,host:new Clock()})
  t.after(()=>fallback.player.dispose())
  fallback.seek(3)
  assert.equal(fallback.frame.row,3)
  assert(Buffer.from(ctx.bytes.buffer).equals(Buffer.from(s.ctx.bytes.buffer)))
  assert.deepEqual(s.errors,[])
})

test('independent unwrapped timelines survive late wakes, rollback, pauses, hide and repeated selections',async t=>{
  const scene={layers:[layer,{...layer,clip:'boxing'}]}
  const {stage,host,marks,frames,errors}=run(scene,{jog,boxing})
  t.after(()=>stage.dispose())
  assert(await stage.show())
  host.wake(5050)
  const ids=i=>marks.filter(e=>e.layer===String(i)).map(e=>[e.clip,e.cycle,e.id])
  const expected=(clip,track,ms)=>[...eventsBetween(track,null,ms)].map(e=>[clip,e.cycle,e.id])
  const first=expected('jog',jog,5050)
  assert.deepEqual(ids(0),first)
  assert.deepEqual(ids(1),expected('boxing',boxing,5050))
  host.wake(1) // raw host reset; source time remains monotonic
  stage.setPaused(true)
  host.advance(1001)
  stage.hide()
  assert(!stage.seek('0',0))
  host.advance(6011)
  assert(await stage.show())
  stage.setPaused(false)
  assert.equal(frames.at(-1).elapsedMs,5050)
  assert.deepEqual(ids(0),first)
  stage.select('0','boxing')
  host.wake(6061)
  stage.select('0','jog')
  host.wake(6111)
  assert.deepEqual(ids(0),[...first,...expected('boxing',boxing,50),...expected('jog',jog,50)])
  assert.deepEqual(ids(1),expected('boxing',boxing,5150))
  assert.deepEqual(errors,[])
})

test('hiding from the first marker on a row does not drop or repeat the second',async t=>{
  const {stage,host,marks,errors}=run({layers:[layer]},{jog},(s,e)=>{if(e.id==='step')s.hide()})
  t.after(()=>stage.dispose())
  assert(await stage.show())
  host.wake(51)
  assert.deepEqual(marks.map(e=>e.id),['start','step'])
  host.advance(2000)
  assert(await stage.show())
  host.advance(2040)
  assert.deepEqual(marks.map(e=>e.id),['start','step','cue'])
  assert.deepEqual(errors,[])
})
