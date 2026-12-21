import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, readFileSync, rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createSpatialLayer} from '../lib/spatial.js'
import {createDynamicPlayer} from '../lib/dynamic.js'
import {Headset} from '../lib/orientation.js'
import {transform} from '../lib/matrix.js'
import {focalFor} from '../lib/mono3d.js'
import {trajectory,trajectoryPose} from '../examples/dynamic/trajectory.js'

const clip={x:189,y:31,width:104,height:260}
const identity=transform().map(v=>v||0)
const focal=focalFor()
const rotation=(yaw,pitch=0,roll=0)=>transform(0,0,0,pitch,yaw,roll)
const scene=()=>({
  uploads:0,clears:0,flips:0,tiles:[],matrix:null,
  createImageData(w,h){return {data:new Uint8ClampedArray(w*h*4)}},
  putImageData(){this.uploads++},clearRect(){this.clears++;this.tiles=[]},
  save(){},restore(){this.matrix=null},transform(...m){this.matrix=m},
  drawImage(surface,...args){this.tiles.push([this.matrix,...args])},
  flush(){this.flips++}
})

test('a cached image follows rotations, clears on exit, holds on dropout and returns exactly',()=>{
  const ctx=scene(),src=scene()
  let view=null
  const options={view:()=>view,surface:(w,h)=>{
    assert.deepEqual([w,h],[104,260]);return {getContext:()=>src}
  }}
  assert.throws(()=>createSpatialLayer(ctx,{...clip,x:400},options),RangeError)
  assert.throws(()=>createSpatialLayer(ctx,clip,{...options,focal:NaN}),RangeError)
  const layer=createSpatialLayer(ctx,clip,options)
  layer.compose()
  assert.equal(ctx.flips,0)
  layer.upload({})
  layer.compose()
  const first=ctx.tiles
  assert.deepEqual(first,[[null,189,31,104,260]])
  view=rotation(-.12)
  layer.compose()
  assert.ok(ctx.tiles[0][0][4]>240)
  view=null
  layer.compose()
  assert.equal(ctx.flips,2)
  view=rotation(Math.PI)
  layer.compose()
  assert.deepEqual(ctx.tiles,[])
  view=identity
  layer.compose()
  assert.deepEqual(ctx.tiles,first)
  assert.equal(ctx.clears,4)
  assert.equal(src.uploads,1)
})

for(const [name,rect,errorBound] of [
  ['Jog',clip,.35],['Open',{x:140,y:35,width:200,height:256},1]
])test(name+' tiles respect source bounds and track pinhole rays under combined yaw, pitch and roll',()=>{
  const clip=rect
  const ctx=scene(),src=scene()
  let m
  const layer=createSpatialLayer(ctx,clip,{surface:()=>({getContext:()=>src}),view:()=>m})
  layer.upload({})
  for(const yaw of [-.18,-.06,.1,.18]){
    m=rotation(yaw,.042,.11)
    layer.compose()
    assert.ok(ctx.tiles.length)
    for(const [[a,b,c,d,e,f],sx,sy,w,h,dx,dy] of ctx.tiles){
      assert.ok(sx>=0&&sy>=0&&sx+w<=clip.width&&sy+h<=clip.height)
      for(const u of [0,w/2,w])for(const v of [0,h/2,h]){
        const X=clip.x+sx+u-240,Y=176-clip.y-sy-v
        const k=focal/(m[10]*focal-m[8]*X-m[9]*Y)
        const px=240+k*(m[0]*X+m[1]*Y-m[2]*focal)
        const py=176-k*(m[4]*X+m[5]*Y-m[6]*focal)
        const err=Math.hypot(a*(dx+u)+c*(dy+v)+e-px,b*(dx+u)+d*(dy+v)+f-py)
        assert.ok(err<errorBound,'tile error '+err)
      }
    }
  }
})

test('snapshot and direct tiles agree and a paused pose needs only one snapshot',()=>{
  let m=rotation(.13,.02,.08),made=0
  const direct=scene(),fast=scene(),source=scene(),stamp={}
  fast.createPattern=()=>{made++;return stamp}
  fast.setTransform=fast.transform
  fast.fillRect=function(x,y,w,h){
    assert.equal(this.fillStyle,stamp)
    this.tiles.push([this.matrix,x,y,w,h,x,y])
  }
  const options={surface:()=>({getContext:()=>source}),view:()=>m}
  const layers=[direct,fast].map(c=>createSpatialLayer(c,clip,options))
  function compare(){
    for(const layer of layers)layer.compose()
    const map=([m,s,t,w,h,x,y])=>{
      const [a,b,c,d,e,f]=m
      return [s,t,w,h,a,b,c,d,a*x+c*y+e,b*x+d*y+f].map(v=>v.toFixed(7))
    }
    assert.ok(direct.tiles.length)
    assert.deepEqual(direct.tiles.map(map),fast.tiles.map(map))
  }
  for(const layer of layers)layer.upload({})
  compare()
  m=rotation(-.12,-.01,.05)
  compare()
  assert.equal(made,1)
  for(const layer of layers)layer.upload({})
  compare()
  assert.equal(made,2)
  for(const layer of layers){layer.pressure();layer.upload({})}
  compare()
  assert.equal(made,2)
  fast.createPattern=()=>{throw Error('unavailable')}
  const fallback=createSpatialLayer(fast,clip,options)
  fallback.upload({});fallback.compose()
  assert.deepEqual(fast.tiles,direct.tiles)
})

test('a prepared local pose is never used after a skip, pressure or failed allocation',()=>{
  const ctx=scene(),slots=[]
  ctx.createPattern=()=>({});ctx.setTransform=ctx.transform;ctx.fillRect=()=>{}
  const render=createSpatialLayer(ctx,{x:140,y:35,width:200,height:256},{
    view:()=>identity,surface(){
      const storage=scene()
      const tile={getContext:()=>storage}
      slots.push(tile)
      return tile
    }
  })
  let shown
  ctx.drawImage=tile=>{shown=tile}
  render.upload({});render.compose()
  assert.equal(shown,slots[0])
  render.prepare({},1)
  assert.equal(render.use(2),false)
  render.upload({})
  assert.equal(render.use(1),false)
  render.prepare({},3)
  assert.ok(render.use(3))
  render.compose()
  assert.equal(shown,slots[1])
  render.prepare({},4)
  render.pressure()
  assert.equal(render.use(4),false)
  render.prepare({},5)
  assert.equal(render.canPrepare,false)
  assert.equal(slots.length,2)
  const fallback=createSpatialLayer(ctx,clip,{
    view:()=>identity,lookahead:true,surface:()=>slots[0]
  })
  fallback.upload({})
  fallback.prepare({},1)
  assert.equal(fallback.canPrepare,false)
  fallback.compose()
  assert.equal(shown,slots[0])
})

test('unavailable or failed snapshots drop pending poses and never reallocate the spare',()=>{
  const wide={x:140,y:35,width:200,height:256}
  for(const failure of ['disabled','missing','null','throw']){
    const ctx=scene()
    let allocations=0,turn=0,attempts=0
    ctx.setTransform=ctx.transform;ctx.fillRect=()=>{}
    if(failure!=='missing')ctx.createPattern=()=>{
      attempts++
      if(failure==='throw')throw Error('snapshot unavailable')
      return null
    }
    const layer=createSpatialLayer(ctx,wide,{
      view:()=>rotation(turn),snapshot:failure!=='disabled',lookahead:true,
      surface:()=>{allocations++;return {getContext:()=>scene()}}
    })
    const supported=failure==='throw'||failure==='null'
    layer.upload({});layer.compose();layer.prepare({},1)
    assert.equal(layer.canPrepare,supported)
    turn=.12;layer.compose()
    assert.ok(ctx.tiles.length)
    assert.equal(layer.canPrepare,false)
    assert.equal(layer.use(1),false)
    layer.prepare({},2);layer.upload({});layer.compose()
    assert.equal(allocations,supported?2:1)
    assert.equal(attempts,supported?1:0)
  }
})

test('fast response rejects sign reversals, follows turns and does not integrate heading',()=>{
  const head=new Headset({responsive:true})
  head.recenter()
  let t=1000
  function read(a,sign=1){
    t+=16
    head.read([0,sign*Math.sin(a/2),0,sign*Math.cos(a/2)],t,t)
  }
  for(let i=0;i<20;i++)read(0,i%2?1:-1)
  assert.ok(head.lock(t))
  for(let j=0;j<100;j++){
    for(let i=-10;i<=10;i++){
      read(i/100,i%2?1:-1)
      assert.ok(Math.abs(head.view(t)[2]+Math.sin(i/100))<1e-9)
    }
    read(0)
    assert.deepEqual(head.view(t),identity)
  }
  assert.equal(head.view(t+800),null)
})

test('cold, hot, memory-pressure and paused poses all use one view loop',()=>{
  let now=0,pending=null,renders=0,composes=0,uploads=0
  function step(){const cb=pending;pending=null;now+=16.67;cb()}
  const p=createDynamicPlayer({
    clips:[{count:4,maxBytes:1}],clock:()=>now,
    request(cb){assert.equal(pending,null);pending=cb;return 0},
    cancel(id){assert.equal(id,0);pending=null},
    open:()=>({
      render(i){renders++;return Uint8Array.of(i)},
      present(frame,i){assert.equal(frame[0],i);uploads++},
      compose(){composes++}
    })
  })
  p.show();step()
  assert.equal(composes,2)
  assert.equal(uploads,1)
  for(let i=0;i<120;i++)step()
  assert.equal(renders,4)
  assert.ok(p.stats().hot)
  assert.equal(composes,122)
  p.toggle()
  const paused=p.stats()
  for(let i=0;i<40;i++)step()
  assert.deepEqual(p.stats(),paused)
  assert.equal(composes,163)
  p.pressure()
  step()
  assert.equal(p.stats().bytes,0)
  p.toggle()
  for(let i=0;i<15;i++)step()
  assert.ok(renders>4)
  assert.equal(p.stats().bytes,0)
  p.hide()
  assert.equal(pending,null)
  p.show();p.dispose()
  assert.equal(pending,null)
})

test('prefetch only runs after compose, for the next hot pose and never while paused',()=>{
  let now=0,pending,order=[],current=-1
  const app=createDynamicPlayer({
    request(f){pending=f;return 0},cancel(){pending=null},clock:()=>now,
    clips:[{count:5,maxBytes:1}],open:()=>({
      render:i=>Uint8Array.of(i),
      present(bytes,i){assert.equal(bytes[0],i);current=i;order.push('upload')},
      compose(){order.push('compose')},
      prepare(bytes,i){
        assert.equal(order.at(-1),'compose')
        assert.equal(i,(current+1)%5)
        assert.equal(bytes[0],i);order.push('prepare')
      }
    })
  })
  function step(n){for(let i=0;i<n;i++){now+=1000/60;pending()}}
  app.show();step(12)
  assert.equal(order.includes('prepare'),false)
  step(110)
  assert.ok(order.filter(s=>s==='prepare').length>50)
  app.toggle();order=[];step(15)
  assert.ok(order.every(s=>s==='compose'))
  app.pressure();app.toggle();step(25)
  assert.equal(order.includes('prepare'),false)
  app.dispose()
  assert.equal(pending,null)
})

test('diagnostic trajectory warms up, turns twice, returns to centre and restarts without a sensor',()=>{
  let now=1
  const states=[]
  const probe=trajectory('en',s=>states.push(s),()=>now)
  probe.start()
  while(now<12000){probe.view();now+=25}
  assert.deepEqual(states,['Warm-up'])
  now=12001;assert.deepEqual(probe.view(),identity)
  now+=625;const first=Math.abs(probe.view()[2])
  now+=3000;assert.ok(Math.abs(probe.view()[2])>first&&first>.1)
  now=17900;assert.deepEqual(probe.view(),identity)
  assert.deepEqual(trajectoryPose(625),trajectoryPose(6625))
  probe.stop();probe.start()
  assert.equal(probe.view(),null)
  assert.deepEqual(states,['Warm-up','Replay','Warm-up'])
})

test('four generated AIX pages share real Misa rendering, sensor lifecycle and fixed fallback',async t=>{
  const root=mkdtempSync(join(tmpdir(),'misa-spatial-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const dest=join(root,'aix')
  execFileSync(process.execPath,['tools/dynamic.mjs','--spatial',dest])
  execFileSync(process.execPath,['tools/dynamic.mjs','--trajectory',join(root,'replay')])
  for(const locale of ['zh','en','ja','fr']){
    const read=name=>readFileSync(join(dest,locale,name))
    const page=read('pages/index/index.ink').toString()
    assert.doesNotMatch(page,/trajectoryPose|createRenderer|Canvas Boost/)
    const replay=readFileSync(join(root,'replay',locale,'pages/index/index.ink'),'utf8')
    assert.match(replay,/trajectoryPose/)
    assert.ok(replay.includes("trajectory('"+locale+"'"))
    assert.doesNotMatch(replay,/createRenderer|Canvas Boost/)
    const script=page.split('<script setup>')[1].split('</script>')[0]
      .replace(/^import .*$/gm,'').replace('export default {','return {')
    const ctx=scene(),src=scene(),wx={createCanvasContext:()=>ctx}
    let now=1000,cb,readPose,stops=0
    const sensor=class {
      addEventListener(name,fn){if(name==='reading')readPose=fn}
      start(){} stop(){stops++}
    }
    const create=new Function('wx','kernel','model','performance','requestAnimationFrame','cancelAnimationFrame',
      'Canvas','AbsoluteOrientationSensor','Date',script)
    const app=create(wx,{arrayBuffer:()=>read('assets/live.wasm')},{arrayBuffer:()=>read('assets/model.wasm').buffer},
      {now:()=>now},fn=>{cb=fn;return 0},()=>{cb=null},class {getContext(){return src}},
      locale==='ja'?undefined:sensor,{now:()=>now})
    app.setData=o=>Object.assign(app.data,o)
    app.onShow();await app.onReady()
    function step(angle){
      now+=16.67
      if(readPose)readPose({quaternion:[0,Math.sin(angle/2),0,Math.cos(angle/2)],timestamp:now})
      cb()
    }
    for(let i=0;i<265;i++)step(0)
    assert.equal(app.player.stats().bytes,2965296)
    assert.ok(app.player.stats().hot)
    assert.match(app.data.brand,locale==='ja'?/固定視点/:/3DoF/)
    app.onKeyUp({code:'Enter'})
    const n=src.uploads
    step(.1)
    if(readPose)assert.ok(ctx.tiles[0][0][4]>240)
    assert.equal(src.uploads,n)
    assert.equal(app.player.stats().renders,150)
    app.onKeyUp({code:'ArrowLeft'})
    assert.equal(app.player.stats().current,5)
    app.onHide()
    assert.equal(cb,null)
    assert.equal(app.player.stats().bytes,0)
    app.onShow();app.onUnload()
    assert.equal(cb,null)
    assert.equal(stops,locale==='ja'?0:2)
  }
})
