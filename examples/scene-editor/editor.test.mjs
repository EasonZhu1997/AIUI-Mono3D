import test from 'node:test'
import assert from 'node:assert/strict'
import {defineScene} from '../../lib/scene.js'
import {loadCharacter} from '../../lib/character.js'
import {SceneCamera} from '../../lib/camera.js'
import {Clock} from '../../tools/playback-fixtures.mjs'
import {gymAssets} from '../characters/misa-gym/source.mjs'
import {gymTracks} from '../characters/misa-gym/tracks.js'
import {studioLines} from '../characters/misa-gym/studio.js'
import {editorScene,openScene} from './scene.js'
import {editorHTML} from './build.mjs'

const stock=gymAssets(),layers=[{asset:'original',clip:'jog'}]
function canvas(){
  return {
    createImageData:(w,h)=>({data:new Uint8ClampedArray(4*w*h)}),
    putImageData({data}){this.bytes=Buffer.from(data)}
  }
}

test('export is data-only, detached, single-layer defineScene JSON with no silent unknowns',()=>{
  const {meta}=stock
  const source={layers:structuredClone(layers),camera:{yaw:-45.25}}
  const scene=editorScene(source,meta)
  source.layers[0].clip='taichi'
  assert.equal(scene.layers[0].clip,'jog')
  assert.deepEqual(defineScene(JSON.parse(JSON.stringify(scene))),scene)
  for(const data of [null,{},{layers:[]},{layers:[...layers,...layers]},
    {layers,camera:{position:[1,2,3]}},{layers,camera:{mode:'head'}},
    {layers,camera:{mode:'simulate'}},{layers,camera:{yaw:NaN}},
    {layers,scale:2},{layers,playback:{hz:30}},{layers,onFrame:'run()'},
    {layers:[{...layers[0],asset:'file:///tmp/other'}]},
    {layers:[{...layers[0],clip:'../other'}]},{layers:[{...layers[0],script:'x'}]},
    {layers,hotspots:[{id:0,x:0,y:0,width:1,height:1}]},
    JSON.parse('{"__proto__":{},"layers":[{"asset":"original","clip":"jog"}]}')])
    assert.throws(()=>editorScene(data,meta))
})

test('3 characters × 4 tracks × 2 scales replay stock CPU pixels after import, rotate and seek',async()=>{
  for(const {meta,files} of [stock,gymAssets(undefined,2)]){
    const read=id=>files[id],tracks=gymTracks(meta,read)
    const scene=studioLines(),camera=new SceneCamera()
    for(const d of meta.cast){
      const actor=await loadCharacter(d,files[d.id])
      for(const t of meta.tracks){
        const source=await tracks.select(t)
        const data=editorScene({layers:[{asset:d.id,clip:t.id}],camera:{yaw:-45}},meta)
        const host=new Clock(),ctx=canvas()
        const session=await openScene(ctx,JSON.parse(JSON.stringify(data)),{host,meta,read})
        for(const [yaw,row] of [[-45,0],[0,1],[90,t.frames-1],[225.5,Math.floor(t.frames/2)]]){
          if(row){
            session.rotate(yaw)
            session.seek(row)
          }
          camera.rotate(yaw)
          const rope=t.id==='rope'?row*2*Math.PI/t.frames:-1
          const expected=actor.frame(source(row),camera.view(),{scene,rope})
          assert.equal(session.frame.row,row)
          assert.equal(session.scene.camera.yaw,yaw)
          assert.equal(ctx.bytes.length,480*352*4*meta.scale**2)
          assert(ctx.bytes.equals(Buffer.from(expected)),[d.id,t.id,meta.scale,yaw,row].join('/'))
        }
        assert.equal(session.player.stats().errors,0)
        await session.player.dispose()
        assert(!host.timer&&!host.raf)
      }
      actor.dispose()
    }
    camera.dispose()
    await tracks.dispose()
  }
})

test('paused redraw, seek and hidden time do not replay cues, delayed submission crosses loops',async()=>{
  const {meta,files}=stock,host=new Clock(),seen=[]
  const session=await openScene(canvas(),{layers},{host,meta,read:id=>files[id],
    events:[{id:'R',row:0},{id:'L',row:75}],onFrame:f=>seen.push(...f.hits)})
  assert.equal(session.frame.hits[0].row,0)
  session.seek(140)
  session.rotate(35)
  assert.throws(()=>session.seek(150))
  assert.throws(()=>session.rotate(Infinity))
  const {player}=session
  player.setPaused(false)
  host.wake(2700)
  assert.deepEqual(seen.map(e=>e.id),['R','L','R'])
  player.setPaused(true)
  session.rotate(90)
  player.hide()
  host.advance(12000)
  player.show()
  assert.equal(seen.length,3)
  player.setPaused(false)
  host.advance(13500)
  assert.deepEqual(seen.map(e=>e.id),['R','L','R','L'])
  await player.dispose()
  assert(!host.timer&&!host.raf)
})

test('a mismatched packaged module is rejected and releases the failed player',async()=>{
  const {meta,files}=stock,host=new Clock(),ctx=canvas()
  await assert.rejects(openScene(ctx,{layers},{host,meta,read:id=>id==='original'?files.boxing:files[id]}))
  assert.equal(ctx.bytes,undefined)
  assert(!host.timer&&!host.raf)
})

test('the independent CPU-only page needs no loaders, IK, GPU bundle or third-party URLs',()=>{
  const html=editorHTML({cpuOnly:true})
  assert.match(html,/connect-src 'none'/)
  assert.match(html,/createMono3DPlayer\(/)
  assert.doesNotMatch(html,/<script [^>]*src=|\bfetch\(|bakeMotion\(|function WebGLRenderer\(/)
})
