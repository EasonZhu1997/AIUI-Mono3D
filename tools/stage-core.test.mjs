import test from 'node:test'
import assert from 'node:assert/strict'
import {defineScene as legacy} from '../lib/scene.js'
import {defineStage,defineScene,createStage} from '../lib/stage.js'
import {SceneCamera} from '../lib/camera.js'
import {loadCharacter} from '../lib/character.js'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'
import {gymTracks} from '../examples/characters/misa-gym/tracks.js'
import {Clock,plane} from './playback-fixtures.mjs'

const {meta,files}=gymAssets(),read=id=>files[id]
const base={asset:'original',clip:'jog'}
const viewport={x:36,y:32,width:408,height:288}
const two={viewport,ownsSurface:false,camera:{mode:'simulate',yaw:15},layers:[
  {id:'right',asset:'boxing',clip:'boxing',z:2,transform:{x:279,y:144,scale:.9,yaw:-50}},
  {id:'left',...base,z:0,transform:{x:120,y:144},crop:{x:10,y:42,width:166,height:230}}
]}
function fixture(scene=two,options={}){
  const ctx=plane(),host=new Clock(),puts=[],errors=[]
  const put=ctx.putImageData
  ctx.clearRect=()=>assert.fail('must not clear the host surface')
  ctx.putImageData=(image,x,y)=>{puts.push([x,y,image.w,image.h,host.now()]);put(image,x,y)}
  const stage=createStage(ctx,{scene,meta,read,host,onError:(e,s)=>errors.push([e.message,s.phase]),...options})
  return {ctx,stage,host,puts,errors}
}

test('Stage display honors a disabled submit and a custom binding on full and borrowed surfaces',async()=>{
  for(const scene of [two,{layers:[base]}])for(const custom of [false,true]){
    const host=new Clock(),order=[]
    let bindings=0,forbidden=0,bound
    if(custom)host.bindContext=canvas=>{
      bindings++
      bound=canvas
      return {submit(){order.push('submit')}}
    }
    else host.probeContext=()=>{bindings++;return {flush:false}}
    const {stage,ctx,puts,errors}=fixture(scene,{host,plugins:[{onFrame(){order.push('frame')}}]})
    if(custom)assert.equal(bound,ctx)
    ctx.flush=()=>{forbidden++;throw Error('disabled')}
    assert(await stage.show())
    host.wake()
    host.wake()
    assert.equal(bindings,1)
    assert.equal(forbidden,0)
    assert.equal(puts.length,3)
    assert.deepEqual(order,Array(3).fill(custom?['submit','frame']:['frame']).flat())
    assert.deepEqual(errors,[])
    assert.equal(stage.stats().submissions,3)
    assert(!stage.stats().stoppedByError)
    await stage.dispose()
  }
})

test('Stage display accepts live replacement, absence and failed submission without double publication',async()=>{
  for(const custom of [false,true]){
    const host=new Clock(),binding={submit:null}
    if(custom)host.bindContext=()=>binding
    const {stage,ctx,puts,errors}=fixture(two,{host})
    const target=custom?binding:ctx,key=custom?'submit':'flush'
    let calls=0
    target[key]=function(){assert.equal(this,target);calls++}
    assert(await stage.show())
    target[key]=()=>{throw Error('lost')}
    host.wake()
    assert.equal(stage.stats().submissions,1)
    assert.deepEqual(errors,[['lost','draw']])
    delete target[key]
    host.wake()
    target[key]=()=>{calls++}
    host.wake()
    assert.equal(puts.length,4)
    assert.equal(calls,2)
    assert.equal(ctx.flushes,0)
    assert.equal(stage.stats().submissions,3)
    assert(!stage.stats().stoppedByError)
    await stage.dispose()
  }
})

test('new JSON is detached and frozen, old descriptors and rejection of multi-layer remain unchanged',()=>{
  const source=structuredClone(two),data=defineStage(source)
  source.layers[0].transform.scale=4
  assert.equal(data.layers[0].transform.scale,.9)
  assert.throws(()=>{data.layers[1].crop.x=1},TypeError)
  assert.deepEqual(defineScene(JSON.parse(JSON.stringify(data))),data)
  assert.deepEqual(defineStage(legacy({layers:[base]})),defineStage({layers:[base]}))
  assert.throws(()=>legacy({layers:[base,base]}),RangeError)
  assert.throws(()=>legacy({layers:[{...base,transform:{x:0}}]}),RangeError)
  for(const patch of [{layers:[]},{ownsSurface:true},{camera:{position:[0,0,0]}},
    {viewport:{...viewport,width:480}},{viewport:{...viewport,x:.5}},
    {layers:[{...base,id:'a'},{...base,id:'a'}]},{layers:[{...base,script:'bad'}]},
    {layers:[{...base,transform:{scale:0}}]},{layers:[{...base,anchor:{x:1.1}}]},
    {layers:[{...base,crop:{x:406,y:0,width:3,height:10}}]},
    {layers:[{...base,transform:{yaw:Infinity}}]},{layers:[{...base,z:NaN}]}])
    assert.throws(()=>defineStage({...two,...patch}),RangeError)
  assert.throws(()=>defineStage({layers:[base],ownsSurface:false}),RangeError)
  assert.throws(()=>fixture({layers:[{...base,asset:'unlisted'}]}),/catalog/)
  assert.throws(()=>fixture({layers:[base]},{meta:{...meta,scale:2}}),/catalog/)
  assert.throws(()=>createStage({},{scene:two,meta,read}),/putImageData/)
})

// Independent destination walk against live ABI pixels. Include padding,
// first/last row, transparent holes and overlapping layers, byte for byte.
async function reference(scene,states,fill=255){
  const data=defineStage(scene),v=data.viewport,tracks=gymTracks(meta,read)
  const dst=new Uint32Array(480*352).fill(fill*0x01010101)
  for(let y=v.y;y<v.y+v.height;y++)dst.fill(0,y*480+v.x,y*480+v.x+v.width)
  for(const l of [...data.layers].sort((a,b)=>a.z-b.z)){
    const t=l.transform,r=l.crop,{clip,row}=states.find(s=>s.id===l.id)
    const pose=await tracks.select(meta.tracks.find(d=>d.id===clip))
    const actor=await loadCharacter(meta.cast.find(d=>d.id===l.asset),read(l.asset))
    const view=new SceneCamera().view()
    view.yaw=data.camera.yaw+t.yaw
    const rgba=actor.frame(pose(row),view)
    const src=new Uint32Array(rgba.buffer,rgba.byteOffset,480*352)
    for(let y=0;y<v.height;y++)for(let x=0;x<v.width;x++){
      if(x<r.x||y<r.y||x>=r.x+r.width||y>=r.y+r.height)continue
      const sx=Math.floor((x+.5-t.x)/t.scale+l.anchor.x*480)
      const sy=Math.floor((y+.5-t.y)/t.scale+l.anchor.y*352)
      if(sx<0||sy<0||sx>=480||sy>=352)continue
      if(src[480*sy+sx])dst[(y+v.y)*480+x+v.x]=src[480*sy+sx]
    }
    actor.dispose()
  }
  await tracks.dispose()
  return Buffer.from(dst.buffer)
}
async function compare(ctx,scene,layers,fill){
  const expected=await reference(scene,layers,fill)
  const actual=Buffer.from(ctx.bytes)
  assert(actual.equals(expected),'first mismatched byte '+actual.findIndex((v,i)=>v!==expected[i]))
}

test('non-exclusive recovery commits exactly one bounded fresh frame, recalibrated at the held time',async()=>{
  let visibility,detached=0
  const events={onVisibilityChange:f=>{visibility=f;return ()=>detached++}}
  const {stage,ctx,host,puts,errors}=fixture(two,{events})
  assert(await stage.show())
  assert.deepEqual(puts,[[36,32,408,288,0]])
  await compare(ctx,two,stage.stats().layers)
  host.advance(125)
  stage.simulate([0,.05,0,1])
  const before=stage.stats(),old=host.timer.fn
  assert.equal(before.layers[0].row,7)
  assert.equal(before.layers[1].row,6)
  const turned=ctx.bytes.slice()
  visibility(false)
  assert(!host.timer&&!host.raf)
  ctx.bytes.fill(93)
  const n=puts.length
  host.advance(3125)
  old()
  assert.equal(puts.length,n)
  assert(!stage.simulate([0,0,0,1]))
  assert(await visibility(true))
  assert.equal(puts.length,n+1)
  assert.equal(puts.length,ctx.flushes)
  assert.deepEqual(puts.at(-1),[36,32,408,288,3125])
  assert(stage.stats().calibration>before.calibration)
  assert.deepEqual(stage.stats().layers,before.layers)
  await compare(ctx,two,before.layers,93)
  assert(turned.some((v,i)=>{
    const x=i/4%480|0,y=i/4/480|0
    return x>=36&&x<444&&y>=32&&y<320&&v!==ctx.bytes[i]
  }))
  old()
  assert.equal(puts.length,n+1)
  stage.setPaused(true)
  const frozen=stage.stats()
  stage.hide()
  host.advance(8000)
  await stage.show()
  assert.equal(stage.stats().submissions,frozen.submissions+1)
  assert.deepEqual(stage.stats().layers,frozen.layers)
  assert(!host.timer&&!host.raf)
  await stage.dispose()
  visibility(true)
  assert.equal(detached,1)
  assert.equal(stage.stats().actors,0)
  assert.deepEqual(errors,[])
})

test('one full-frame layer, same-instance overwrites, stable z, anchor, transparent holes and exact redraw reuse',async()=>{
  const front={id:'first',...base,transform:{x:0,y:0},anchor:{x:0,y:0}}
  const back={id:'second',...base,clip:'boxing',transform:{yaw:50}}
  const pictures=[]
  for(const layers of [[base],[front,back],[{...front,z:1},back],[base,base]]){
    const scene={layers}
    const {stage,ctx,errors}=fixture(scene)
    assert(await stage.show())
    assert.equal(stage.stats().actors,1)
    assert.equal(stage.stats().renderCalls,layers.length===1||layers[0]===base?1:2)
    assert.equal(ctx.flushes,1)
    await compare(ctx,scene,stage.stats().layers)
    pictures.push(Buffer.from(ctx.bytes))
    await stage.dispose()
    assert.deepEqual(errors,[])
  }
  assert(!pictures[1].equals(pictures[2]))
  assert(pictures[0].equals(pictures[3]))
})

test('late load, hide, pressure, reentrant canvas and failed read cannot publish stale actors',async()=>{
  for(const action of ['hide','pressure','dispose']){
    let resolve
    const {stage,puts,errors}=fixture(two,{read:id=>new Promise(r=>{resolve=()=>r(files[id])})})
    const loading=stage.show()
    await new Promise(setImmediate)
    await stage[action]()
    assert.equal(await loading,false)
    resolve()
    await new Promise(setImmediate)
    assert.equal(puts.length,0)
    assert.equal(stage.stats().actors,0)
    assert.deepEqual(errors,[])
    await stage.dispose()
  }
  const bad=fixture(two,{read:()=>{throw Error('broken')}})
  assert.equal(await bad.stage.show(),false)
  assert.deepEqual(bad.errors,[['broken','load']])
  assert(!bad.host.timer&&!bad.host.raf)
  await bad.stage.dispose()
  const {stage,ctx,host}=fixture()
  ctx.putImageData=()=>stage.dispose()
  assert(!await stage.show())
  assert(!host.timer&&!host.raf)
  assert.equal(ctx.flushes,0)
  assert.equal(stage.stats().submissions,0)
})

test('failed uploads do not notify observers, a fresh show can recover even without flush',async()=>{
  const observed=[]
  const {stage,ctx,host,errors}=fixture(two,{plugins:[{onFrame:f=>observed.push(f)}]})
  const put=ctx.putImageData
  ctx.putImageData=()=>{throw Error('rejected')}
  await stage.show()
  host.advance(200)
  assert.equal(observed.length,0)
  assert.equal(errors.length,3)
  assert(!host.timer&&!host.raf)
  assert(stage.stats().stoppedByError)
  stage.hide()
  ctx.putImageData=put
  assert(await stage.show())
  assert.equal(observed.length,1)
  assert.equal(ctx.flushes,1)
  await compare(ctx,two,observed[0].layers)
  await stage.dispose()

  // Web hosts need no flush. Ink also permits new ImageData(w,h).
  const target=plane(),saved=globalThis.ImageData
  delete target.flush
  delete target.createImageData
  globalThis.ImageData=class{constructor(w,h){this.w=w;this.h=h;this.data=new Uint8ClampedArray(w*h*4)}}
  try{
    const fallback=createStage(target,{scene:two,meta,read,host})
    await fallback.show()
    await compare(target,two,fallback.stats().layers)
    await fallback.dispose()
  }finally{
    if(saved===undefined)delete globalThis.ImageData
    else globalThis.ImageData=saved
  }
})
