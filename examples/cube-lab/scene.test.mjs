import test from 'node:test'
import assert from 'node:assert/strict'
import {Clock,plane} from '../../tools/playback-fixtures.mjs'
import {SceneCamera} from '../../lib/camera.js'
import {GazeController} from '../../lib/input.js'
import {transform,product} from '../../lib/matrix.js'
import {cameraMatrix} from '../../lib/orientation.js'
import {focalFor} from '../../lib/mono3d.js'
import {cubeScene,cubeFaces,openCube,pickFace} from './scene.js'
import {comparison,kernel,turns} from './compare.mjs'
import {cubePage} from './build.mjs'

test('offline cube bundles a local stock kernel and the same scene without a loader',()=>{
  const html=cubePage()
  assert.equal(html,cubePage())
  assert(!html.includes('/* LAB */'))
  assert.match(html,/function createMono3DPlayer\(/)
  assert.match(html,/function defineScene\(/)
  assert(!/<(?:script|link|img)\b[^>]*\s(?:src|href)=|\bfetch\(/i.test(html))
  assert.deepEqual(Buffer.from(html.match(/atob\('([A-Za-z0-9+/=]+)'\)/)[1],'base64'),kernel)
})

test('direct bindCube and scene match every 2x RGBA frame, timestamp and deadline across suspension and rollback',async t=>{
  const a=[],b=[]
  const ref=await comparison('direct',(f,info)=>a.push([f.elapsedMs,info.at]))
  const scene=await comparison('scene',(f,info)=>b.push([f.elapsedMs,info.at]))
  const oldBytes=Buffer.from(ref.ctx.bytes.buffer),newBytes=Buffer.from(scene.ctx.bytes.buffer)
  for(let i=0;i<=turns.length;i++){
    assert.equal(scene.host.timer.at,ref.host.timer.at)
    assert.equal(scene.ctx.flushes,i+1)
    assert.equal(ref.ctx.flushes,i+1)
    assert(oldBytes.equals(newBytes),'RGBA mismatch at frame '+i)
    if(i===turns.length)break
    const at=i===115?ref.host.timer.at+700:i===245?-35:ref.host.timer.at
    for(const side of [ref,scene]){
      side.player.simulate(turns[i])
      side.host.wake(at)
    }
  }
  assert.deepEqual(a,b)
  assert.equal(a.length,turns.length+1)
  for(const {player,host} of [ref,scene]){
    assert.equal(player.stats().errors,0)
    assert.equal(player.stats().submissions,a.length)
    assert.equal(player.stats().hz,40)
    player.dispose()
    assert(!host.timer&&!host.raf)
  }
  t.diagnostic(JSON.stringify({frames:a.length,comparedBytes:a.length*oldBytes.length,
    pixelMismatches:0,deadlineMismatches:0,lastTime:a.at(-1)}))
})

// Independent of the six brightness values: intersect a pixel ray with the
// local XYZ slabs. Return both the first surface and the occluded exit face.
function rayBox(m,x,y){
  const dx=(x+.5-240)/focalFor(),dy=(176-y-.5)/focalFor()
  let lo=-Infinity,hi=Infinity,near,far
  for(let i=0;i<3;i++){
    const o=-m[i]*m[3]-m[i+4]*m[7]-m[i+8]*m[11]
    const d=m[i]*dx+m[i+4]*dy-m[i+8]
    const a=(-.24-o)/d,b=(.24-o)/d,axis='XYZ'[i]
    if(Math.min(a,b)>lo){lo=Math.min(a,b);near=(d<0?'+':'-')+axis}
    if(Math.max(a,b)<hi){hi=Math.max(a,b);far=(d>0?'+':'-')+axis}
  }
  return lo>hi||hi<=0?null:[near,far]
}

test('moving projected hotspots never hit the hidden surface, clear pixels or a mixed silhouette',async t=>{
  const host=new Clock(),ctx=plane(),seen=new Set()
  let confirmed,count=0,edges=0,background=0
  const player=await openCube(ctx,kernel,{host,onConfirm:id=>{confirmed=id}})
  player.show()
  for(let i=0;i<36;i++){
    const q=turns[i*11],ms=(i+1)*300
    player.simulate(q)
    host.wake(ms)
    const m=product(cameraMatrix([0,0,0,1],q),transform(0,0,-3,.37,.55+ms*.0006,-.11))
    for(let y=1;y<351;y+=9)for(let x=1;x<479;x+=9){
      const p=(y*480+x)*4,id=pickFace(ctx.bytes,x,y)
      confirmed=null
      const hit=player.dispatch('tap',{x:x+.8,y:y+.2})
      assert.equal(hit,id!==null)
      assert.equal(confirmed,id)
      if(!hit){
        if(ctx.bytes[p+3])edges++
        else background++
        continue
      }
      const targets=rayBox(m,x,y)
      assert(targets)
      assert.equal(confirmed,targets[0])
      assert.notEqual(confirmed,targets[1])
      seen.add(id)
      count++
    }
  }
  assert.deepEqual(seen,new Set(cubeFaces.map(face=>face.id)))
  assert.deepEqual({count,background,edges},{count:19816,background:54895,edges:1105})
  for(const [x,y] of [[-1,1],[NaN,176],[240,Infinity],[480,20],[0,352],[479.99,351.99]])
    assert(!player.dispatch('tap',{x,y}))
  t.diagnostic(JSON.stringify({rays:count+edges+background,count,edges,background,visibleFaces:seen.size}))
  player.dispose()
})

test('screen picker accepts only declared in-bounds ids, fails closed and resets interrupted dwell',()=>{
  const camera=new SceneCamera({simulation:true})
  camera.setMode('simulate')
  camera.show()
  const hotspots=[0,1].map(id=>({id,x:220,y:156,width:40,height:40,dwellMs:100}))
  const calls=[]
  let selected=0
  const rectangles=new GazeController({camera,hotspots})
  rectangles.update(0)
  assert.equal(rectangles.focus,0)
  rectangles.dispose()
  assert.throws(()=>new GazeController({camera,hotspots,pick:true}),RangeError)
  const gaze=new GazeController({camera,hotspots,pick(x,y,source){
    calls.push([x,y,source])
    if(selected instanceof Error)throw selected
    return selected
  }})
  assert(gaze.dispatch('tap',{x:220,y:156}))
  assert.equal(gaze.focus,0)
  assert(!gaze.dispatch('tap',{x:260,y:156}))
  assert(!gaze.dispatch('tap',{x:220,y:196}))
  for(selected of [null,undefined,'0',2])assert(!gaze.dispatch('tap',{x:240,y:176}))
  selected=1
  camera.simulate(turns[27])
  gaze.update(0);gaze.update(50)
  assert.deepEqual(calls.at(-1),[240,176,'gaze'])
  assert.equal(gaze.dwellProgress,.5)
  selected=Error('surface lost')
  assert.throws(()=>gaze.update(90),/surface lost/)
  assert.equal(gaze.focus,null)
  selected=0
  assert.equal(gaze.update(100),null)
  assert.equal(gaze.update(200),0)
  assert.equal(gaze.dwellProgress,1)
  gaze.dispose()
  camera.dispose()
})

test('yaw changes the actual face; 650 ms dwell, focus, pause and back are independent of frame delivery',async()=>{
  const host=new Clock(),events=[],ctx=plane()
  const player=await openCube(ctx,kernel,{host,onConfirm:(id,type)=>events.push([id,type]),onBack:()=>events.push('back')})
  player.show()
  assert.equal(player.focus,'+Z')
  assert(!player.simulate([0,0,0,0]))
  assert(player.simulate([0,Math.sin(.026),0,Math.cos(.026)]))
  host.wake()
  assert.equal(player.focus,'-X')
  assert.equal(player.dwellProgress,0)
  host.advance(650)
  assert.deepEqual(events,[])
  assert.equal(player.dwellProgress,625/650)
  host.advance(675)
  host.advance(850)
  assert.deepEqual(events,[['-X','dwell']])
  player.setPointing(false)
  assert(player.dispatch('swipe',1))
  host.advance(1675)
  assert.equal(player.focus,'+Z')
  assert.equal(player.dwellProgress,0)
  assert(player.dispatch('confirm'))
  assert(player.dispatch('back'))
  assert.equal(player.focus,null)
  assert.deepEqual(events,[['-X','dwell'],['+Z','confirm'],'back'])
  player.setPointing(true)
  host.advance(1900)
  assert(player.dwellProgress>0)
  const count=ctx.flushes,before=ctx.bytes.slice()
  player.setPaused(true)
  assert.equal(player.focus,null)
  assert(!host.timer&&!host.raf)
  host.advance(2900)
  assert.equal(ctx.flushes,count)
  assert.deepEqual(ctx.bytes,before)
  player.setPaused(false)
  assert.equal(player.dwellProgress,0)
  host.advance(3175)
  player.hide()
  assert.equal(player.focus,null)
  assert(!player.dispatch('tap',{x:240,y:176}))
  player.show()
  assert.equal(player.dwellProgress,0)
  host.wake(host.now()+700)
  assert.equal(player.dwellProgress,0)
  assert.equal(events.length,3)
  player.setLowPower(true)
  assert.equal(player.stats().hz,15)
  player.setLowPower(false)
  assert.equal(player.stats().hz,40)
  player.dispose()
})

test('no sensor or optional flush needed; failed uploads cannot be picked and fatal errors stop',async()=>{
  const host=new Clock(),ctx=plane(),events=[],errors=[]
  delete ctx.flush
  const scene={...cubeScene,camera:{mode:'head'}}
  const player=await openCube(ctx,kernel,{scene,host,sensor:()=>null,
    onConfirm:(id,type)=>events.push([id,type]),onError:(e,v)=>errors.push([e.message,v.fatal])})
  player.show()
  host.advance(1050)
  assert.deepEqual(events,[])
  assert(player.dispatch('tap',{x:240,y:176}))
  assert(player.dispatch('focus','+Z'))
  assert(player.dispatch('confirm'))
  assert.deepEqual(events,[['-X','tap'],['+Z','confirm']])
  ctx.putImageData=()=>{throw Error('lost')}
  host.advance(1200)
  assert(!player.dispatch('tap',{x:240,y:176}))
  assert.deepEqual(errors,[['lost',false],['lost',false],['lost',true]])
  assert.equal(player.stats().state,'error')
  assert(!host.timer&&!host.raf)
  player.dispose()
  await assert.rejects(openCube(ctx,kernel,{scene:{...scene,layers:[{asset:'bad',clip:'turn'}]}}),/cube layer/)
})

test('repeated disposal from dwell releases all listeners, timers, stale callbacks and screen picks',async()=>{
  const host=new Clock(),ctx=plane()
  let closed=0,off=0
  const scene={...cubeScene,hotspots:cubeScene.hotspots.map(h=>({...h,dwellMs:25}))}
  for(let i=0;i<80;i++){
    let visible
    const player=await openCube(ctx,kernel,{host,scene,events:{
      onVisibilityChange(cb){visible=cb;return ()=>off++}},
      onConfirm(){closed++;player.dispose()}
    })
    player.show()
    const late=host.timer.fn,raf=host.raf
    visible(false);visible(true)
    host.wake()
    const before=ctx.flushes
    player.dispose()
    visible(true);late();raf()
    assert.equal(player.focus,null)
    assert(!player.dispatch('confirm'))
    assert(!player.dispatch('tap',{x:240,y:176}))
    assert(!host.timer&&!host.raf)
    assert.equal(ctx.flushes,before)
  }
  assert.equal(closed,80)
  assert.equal(off,80)
})
