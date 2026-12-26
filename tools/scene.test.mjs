import test from 'node:test'
import assert from 'node:assert/strict'
import {defineScene,createMono3DPlayer} from 'aiui-mono3d'
import {defineScene as sceneFromModule} from 'aiui-mono3d/scene'
import {createGym} from 'aiui-mono3d/misa-gym'
import {gymAssets} from 'aiui-mono3d/misa-gym/build'
import {Clock,plane} from './playback-fixtures.mjs'
import '../examples/cube-lab/scene.test.mjs'

const {meta,files}=gymAssets(),read=id=>files[id]
const layers=[{asset:'songfeng',clip:'taichi'}]
const hotspots=[{id:'next',x:210,y:150,width:60,height:52,dwellMs:100}]
const mount=(ctx,options)=>createGym(ctx,{...options,meta,read})

test('one actor scene is an immutable JSON snapshot and cannot request a position or scripts',()=>{
  assert.equal(defineScene,sceneFromModule)
  const original=structuredClone({layers,hotspots})
  const scene=defineScene(original)
  original.hotspots[0].x=12
  assert.equal(scene.hotspots[0].x,210)
  assert.deepEqual(defineScene(JSON.parse(JSON.stringify(scene))),scene)
  assert.throws(()=>{scene.layers[0].asset='other'},TypeError)
  for(const data of [{},{layers:[]},{layers:[...layers,...layers]},
    {layers,camera:{position:[0,0,1]}},{layers,camera:{mode:'orbit'}},{layers,onFrame:'run()'},
    {layers:[{asset:'',clip:'missing'}]},{layers,hotspots:[...hotspots,...hotspots]}])
    assert.throws(()=>defineScene(data),RangeError)
  assert.throws(()=>createMono3DPlayer(plane(),{mount,scene:{layers:[{asset:'bad',clip:'bad'}]}}),/Gym scene/)
})

test('the same Gym scene through the descriptor and original entry matches each RGBA frame and deadline',async()=>{
  const host=new Clock(),direct=new Clock(),screen=plane(),reference=plane()
  const a=createMono3DPlayer(screen,{host,scene:{layers},mount})
  const b=createGym(reference,{host:direct,meta,read})
  await Promise.all([a.show(),b.show()])
  for(let i=0;i<120;i++){
    assert.equal(host.timer.at,direct.timer.at)
    assert.equal(screen.flushes,reference.flushes)
    assert.equal(screen.flushes,a.stats().submissions)
    assert(Buffer.from(screen.bytes).equals(Buffer.from(reference.bytes)))
    host.wake();direct.wake()
  }
  assert.equal(a.stats().errors,0)
  assert(screen.flushes>80)
  await a.dispose()
  await b.dispose()
  assert(!host.timer&&!host.raf&&!direct.timer&&!direct.raf)
})

test('simulate dwell, pause, reset and explicit input share the Gym camera and release host hooks',async()=>{
  const host=new Clock(),seen=[],events={}
  let detached=0,visible
  events.onVisibilityChange=fn=>{visible=fn;return ()=>detached++}
  const player=createMono3DPlayer(plane(),{scene:{layers,camera:{mode:'simulate'},hotspots},
    host,mount,events,onConfirm:(id,source)=>seen.push([id,source])})
  await player.show()
  host.advance(220)
  assert.deepEqual(seen,[['next','dwell']])
  player.setPaused(true)
  player.simulate([0,0,0,1])
  host.advance(600)
  assert.equal(seen.length,1)
  player.setPaused(false)
  host.advance(780)
  assert.equal(seen.length,2)
  player.setLowPower(true)
  assert.equal(player.stats().hz,15)
  assert(player.dispatch('tap',{x:240,y:176}))
  visible(false)
  assert(!player.dispatch('voice','next'))
  assert(!host.timer&&!host.raf)
  visible(true)
  assert(player.dispatch('voice','next'))
  assert.equal(seen.length,4)
  await player.dispose()
  visible(true)
  assert.equal(detached,1)
  assert(!host.timer&&!host.raf)
})

test('Gym pressure drops inactive actors, cancels a switch and keeps the last good pose on clock rollback',async()=>{
  const host=new Clock(),ctx=plane(),errors=[]
  let pending
  const gym=createGym(ctx,{host,meta,read:id=>id==='boxing'?new Promise(r=>{pending=r}):read(id),
    onError:e=>errors.push(e)})
  await gym.show()
  assert(await gym.select(2,0))
  host.advance(300)
  assert.equal(gym.report().characters,2)
  const change=gym.select(2,2)
  await new Promise(resolve=>setImmediate(resolve))
  assert(pending)
  await gym.pressure()
  pending(files.boxing)
  assert.equal(await change,false)
  const status=gym.status()
  assert.equal(status.sport,2)
  assert.equal(status.model,0)
  assert(!status.loading)
  host.nowMs=-20
  const before=gym.report().playback.submit.count
  host.wake(0)
  assert(gym.report().playback.submit.count>before)
  assert.equal(gym.report().characters,1)
  const {active,queued,cacheBytes,bytes}=gym.report().assets
  assert.deepEqual([active,queued,cacheBytes,bytes],[0,0,0,0])
  assert.deepEqual(errors,[])
  await gym.dispose()
  assert.equal(gym.report().characters,0)
  assert.equal(gym.report().assets,null)
  assert(!host.timer&&!host.raf)
})
