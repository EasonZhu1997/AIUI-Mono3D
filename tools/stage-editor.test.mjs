import test from 'node:test'
import assert from 'node:assert/strict'
import * as root from 'aiui-mono3d'
import {createStage,defineStage} from 'aiui-mono3d/stage'
import {openScene} from '../examples/scene-editor/scene.js'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'
import {studioLines} from '../examples/characters/misa-gym/studio.js'
import {Clock,plane} from './playback-fixtures.mjs'

const {meta,files}=gymAssets(),read=name=>files[name]

test('the optional Stage opens real editor JSON and reproduces the 1x Gym camera, scene and source time',async()=>{
  assert(!('createStage' in root))
  const original={layers:[{asset:'boxing',clip:'boxing'}]}
  const host=new Clock(),clock=new Clock(),screen=plane(),reference=plane()
  const editor=await openScene(reference,original,{meta,read,host:clock})
  editor.rotate(45)
  const scene=JSON.parse(JSON.stringify(editor.scene))
  assert.deepEqual(scene.layers,original.layers)
  assert.equal(scene.camera.yaw,45)
  const stage=createStage(screen,{host,scene,meta,read,backgroundLines:studioLines()})
  assert(await stage.show())
  editor.player.setPaused(false)
  // Resuming the editor on its already displayed row targets the next
  // 48 Hz source cell. Start both clocks from a fresh row-zero selection
  // for the deadline comparison with a newly opened, continuous Stage.
  assert.equal(clock.timer.at,21)
  assert.equal(host.timer.at,23)
  editor.seek(0)
  for(let i=0;i<132;i++){
    assert.equal(stage.stats().layers[0].row,editor.frame.row)
    assert(Buffer.from(screen.bytes).equals(Buffer.from(reference.bytes)))
    assert.equal(host.timer.at,clock.timer.at)
    host.wake()
    clock.wake()
  }
  assert.equal(stage.stats().errors,0)
  assert.equal(stage.stats().submissions,screen.flushes)
  assert.throws(()=>root.defineScene(defineStage(scene)))
  assert.throws(()=>createStage(screen,{host,scene,meta,read,backgroundLines:Float32Array.of(1)}))
  await editor.player.dispose()
  await stage.dispose()
  assert(!host.timer&&!host.raf&&!clock.timer&&!clock.raf)
})

test('a stage keeps its independent low-power holds and unsubscribes without waking hidden actors',async()=>{
  let thermal,off=0
  const scene={layers:[{asset:'boxing',clip:'boxing'}]}
  const host=new Clock(),stage=createStage(plane(),{host,scene,meta,read,
    events:{onThermal(fn){thermal=fn;return ()=>off++}},playback:{sustainedLoad:true}})
  assert(await stage.show())
  thermal('hot')
  host.advance(1000)
  assert.equal(stage.stats().hz,15)
  assert.equal(stage.stats().load.phases.hint.submissions,15)
  stage.hide()
  stage.setLowPower(true)
  thermal('normal')
  assert.equal(stage.stats().hz,15)
  stage.setLowPower(false)
  assert(!host.timer&&!host.raf)
  await stage.dispose()
  thermal('hot')
  assert.equal(off,1)
  assert(!host.timer&&!host.raf)
})
