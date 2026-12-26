import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, readFileSync, rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createHash} from 'node:crypto'
import {createShowcase} from '../lib/showcase.js'

function stage(fail=false,onPixels){
  let now=0,raf=null,task=null
  const presented=[],surfaces=[]
  function context(){
    return {
      save(){},restore(){},beginPath(){},setTransform(){},clearRect(){},stroke(){},moveTo(){},lineTo(){},
      putImageData(image,x,y){this.pixels=true;onPixels?.(image.data,x,y)},
      createImageData(w,h){return {data:new Uint8ClampedArray(w*h*4)}},
      createPattern(c){return c.ctx.value??{}},fillRect(){this.value=this.fillStyle},
      flush(){if(this===screen)presented.push(this.value)}
    }
  }
  const screen=context()
  const host={
    now:()=>now,
    createCanvas(w,h){
      assert.deepEqual([w,h],[480,352])
      if(fail)throw Error('no Canvas')
      const ctx=context()
      surfaces.push(ctx)
      return {ctx,getContext:()=>ctx}
    },
    requestAnimationFrame(f){assert.equal(raf,null);raf=f;return 0},
    cancelAnimationFrame(id){assert.equal(id,0);raf=null},
    setTimeout(f){assert.equal(task,null);task=f;return 1},
    clearTimeout(id){assert.equal(id,1);task=null}
  }
  function step(finish=true){
    now+=1000/60
    const f=raf;raf=null;f()
    if(finish&&task){const work=task;task=null;work()}
  }
  function stopped(){assert.equal(raf,null);assert.equal(task,null)}
  return {host,screen,surfaces,presented,step,stopped}
}

test('showcase owns one loop, drops stale input, and releases both surfaces on pressure',()=>{
  const {screen,host,surfaces,presented,step,stopped}=stage()
  const modes=[]
  let frame=0
  const p=createShowcase(screen,ctx=>{ctx.value=++frame},{host,onMode:(...args)=>modes.push(args)})
  p.show();p.show();step();step()
  assert.equal(surfaces.length,2)
  assert.deepEqual(presented,[1])
  assert.equal(p.stats().detail.pending,1)
  p.invalidate();step()
  assert.deepEqual(presented,[1,3])
  assert.equal(p.stats().detail.discarded,1)
  step(false);p.hide();stopped()
  const before=p.stats().elapsed
  p.show();step()
  assert.equal(p.stats().elapsed,before)
  p.pressure();p.pressure()
  step()
  assert.deepEqual(presented,[1,3,5])
  assert.equal(p.stats().mode,'direct')
  assert.deepEqual(modes,[['buffered',null],['direct','memory']])
  p.setBuffered(false);p.setBuffered(true);p.hide();p.show();step()
  assert.equal(surfaces.length,4)
  p.dispose();p.show();stopped()
})

test('showcase has direct, no-offscreen and failed-blit paths without duplicate draws',()=>{
  for(const fail of [true,false]){
    const {screen,host,step,presented,stopped}=stage(fail)
    const modes=[]
    let frame=0
    const p=createShowcase(screen,ctx=>{ctx.value=++frame},{host,buffered:false,onMode:m=>modes.push(m)})
    p.show();step();assert.deepEqual(presented,[1])
    p.setBuffered(true)
    if(!fail)screen.createPattern=()=>null
    step();step();step()
    assert.equal(frame,4)
    assert.equal(presented.at(-1),4)
    assert.equal(p.stats().mode,'direct')
    assert.equal(modes.at(-1),'direct')
    assert.equal(p.stats().detail.fallback,fail?'no-offscreen':'blit-failed')
    p.dispose();stopped()
  }
})

test('all showcase locales include the pinned MIT notice and run the rings and horse with the actual kernel',async t=>{
  const hash=path=>createHash('sha256').update(readFileSync(path)).digest('hex')
  assert.equal(hash('vendor/canvas-boost/canvas-boost.js'),'77e2bcdd379ccd04465488b57727d4abccdcdc6854822076432b37bdb080b8f4')
  const tmp=mkdtempSync(join(tmpdir(),'mono3d-showcase-'))
  t.after(()=>rmSync(tmp,{recursive:true,force:true}))
  const dest=join(tmp,'app')
  execFileSync(process.execPath,['tools/showcase.mjs',dest])
  for(const locale of ['zh','en','ja','fr']){
    const read=p=>readFileSync(join(dest,locale,p))
    const source=read('pages/index/index.ink').toString()
    assert.ok(source.includes(readFileSync('vendor/canvas-boost/LICENSE','utf8').trim()))
    const script=source.split('<script setup>')[1].split('</script>')[0]
      .replace(/^import .*$/gm,'').replace('export default {','return {')
    const make=new Function('wx','scene','kernel','performance','requestAnimationFrame',
       'cancelAnimationFrame','setTimeout','clearTimeout','Canvas',script)
    const {host,screen,step,stopped,surfaces}=stage()
    const asset=name=>({arrayBuffer:()=>read('assets/'+name+'.wasm')})
    const app=make({createCanvasContext:()=>screen},asset('scene'),asset('mono3d'),host,
      host.requestAnimationFrame,host.cancelAnimationFrame,host.setTimeout,host.clearTimeout,
      class {constructor(w,h){return host.createCanvas(w,h)}})
    app.setData=o=>Object.assign(app.data,o)
    app.onShow();await app.onReady()
    assert.equal(app.data.mode,{zh:'双缓冲',en:'Buffered',ja:'ダブルバッファ',fr:'Double tampon'}[locale])
    step()
    assert.equal(surfaces.length,2)
    app.onKeyUp({code:'ArrowRight'})
    step()
    assert.equal(screen.pixels,true)
    assert.equal(app.showcase.stats().mode,'direct')
    app.onKeyUp({code:'Enter'});step();step()
    assert.equal(app.showcase.stats().mode,'buffered')
    app.onMemoryWarning();step()
    assert.equal(app.showcase.stats().mode,'direct')
    app.onHide();stopped()
    app.onShow();app.onUnload();stopped()
  }
})

test('uncached horse and Misa draw identical moving pixels in all three presentation modes',async t=>{
  const tmp=mkdtempSync(join(tmpdir(),'mono3d-rt-'))
  t.after(()=>rmSync(tmp,{recursive:true,force:true}))
  for(const subject of ['Horse','Jog','Open']){
    let reference
    for(const mode of ['native','direct','buffered']){
      const dest=join(tmp,subject+'-'+mode)
      execFileSync(process.execPath,['tools/rg-realtime.mjs',dest,subject,mode])
      const read=path=>readFileSync(join(dest,path))
      const source=read('pages/index/index.ink').toString()
      assert.doesNotMatch(source,/PoseCache|createSpatialLayer|createDynamicPlayer/)
      assert.ok(source.includes(readFileSync('vendor/canvas-boost/LICENSE','utf8').trim()))
      const script=source.split('<script setup>')[1].split('</script>')[0]
        .replace(/^import .*$/gm,'').replace('export default {','return {')
      const make=new Function('console','wx',subject==='Horse'?'scene':'model','kernel','performance',
        'requestAnimationFrame','cancelAnimationFrame','setTimeout','clearTimeout','Canvas',script)
      const asset=name=>({arrayBuffer:()=>{
        const bytes=read('assets/'+name+'.wasm')
        return bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)
      }})
      const run=async fail=>{
        const images=[]
        const {host,screen,step,stopped,presented}=stage(fail,(data,x,y)=>{
          assert.ok(data.some(v=>v!==0))
          images.push([x,y,createHash('sha256').update(data).digest('hex')])
        })
        const horse=subject==='Horse'
        const errors=[]
        const app=make({error:(...args)=>errors.push(args)},{createCanvasContext:()=>screen},
          asset(horse?'scene':'model'),asset(horse?'mono3d':'live'),
          host,host.requestAnimationFrame,host.cancelAnimationFrame,host.setTimeout,host.clearTimeout,
          class {constructor(w,h){return host.createCanvas(w,h)}})
        app.setData=o=>Object.assign(app.data,o)
        await app.onReady()
        if(fail){
          step()
          assert.equal(app.data.mode,'STOP')
          assert.equal(images.length,0)
        }else{
          step();step();step()
          assert.equal(app.data.mode,mode)
          assert.equal(images.length,3)
          assert.notDeepEqual(images[0],images[2])
          assert.equal(presented.length,mode==='buffered'?2:3)
          reference??=images
          assert.deepEqual(images,reference)
        }
        assert.equal(errors.length,fail?1:0)
        app.onHide();app.onUnload();stopped()
      }
      await run(false)
      if(mode==='buffered')await run(true)
    }
  }
})

test('rotating the RG modes resets the animation and leaves no callbacks behind',async t=>{
  const tmp=mkdtempSync(join(tmpdir(),'mono3d-cycle-'))
  t.after(()=>rmSync(tmp,{recursive:true,force:true}))
  for(const subject of ['Horse','Jog','Open']){
    const dest=join(tmp,subject)
    execFileSync(process.execPath,['tools/rg-realtime.mjs',dest,subject,'cycle'])
    const read=path=>readFileSync(join(dest,path))
    const script=read('pages/index/index.ink').toString().split('<script setup>')[1].split('</script>')[0]
      .replace(/^import .*$/gm,'').replace('export default {','return {')
    const horse=subject==='Horse'
    const make=new Function('console','wx',horse?'scene':'model','kernel','performance',
      'requestAnimationFrame','cancelAnimationFrame','setTimeout','clearTimeout','Canvas',script)
    const messages=[],images=[]
    const asset=name=>({arrayBuffer:()=>Uint8Array.from(read('assets/'+name+'.wasm')).buffer})
    const {host,screen,step,stopped}=stage(false,data=>images.push(createHash('sha256').update(data).digest('hex')))
    let timer=null
    function later(fn,ms){
      if(ms<1000)return host.setTimeout(fn,ms)
      assert.equal(ms,horse?12000:6000)
      assert.equal(timer,null)
      timer=fn
      return 2
    }
    const app=make({log:msg=>messages.push(msg),error:assert.fail},
      {createCanvasContext:()=>screen},asset(horse?'scene':'model'),asset(horse?'mono3d':'live'),
      host,host.requestAnimationFrame,host.cancelAnimationFrame,later,
      id=>{if(id===2)timer=null;else host.clearTimeout(id)},
      class {constructor(w,h){return host.createCanvas(w,h)}})
    app.setData=o=>Object.assign(app.data,o)
    await app.onReady()
    const order=horse?'012210':'012210120021201102'
    for(const [i,k] of [...order].entries()){
      const mode=['native','direct','buffered'][Number(k)]
      assert.equal(app.data.mode,mode)
      assert.ok(messages[i].startsWith('RG3D '+subject+' '+(i+1)+' '+mode+' '))
      step();step()
      assert.equal(images.length,(i+1)*2)
      assert.deepEqual(images.slice(-2),images.slice(0,2))
      const fn=timer;timer=null;fn()
    }
    assert.equal(app.data.mode,'DONE')
    assert.equal(timer,null)
    assert.equal(messages.at(-1),'RG3D '+subject+' DONE')
    stopped()
    app.onUnload()
  }
})

test('Misa 360 profiles repaint on visibility and interaction with one direct canvas loop',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'mono3d-misa-ui-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  for(const profile of ['stock','reuse']){
    const dest=join(dir,profile)
    execFileSync(process.execPath,['tools/misa-360.mjs',dest,'zh',profile])
    const read=p=>readFileSync(join(dest,p))
    const {version}=JSON.parse(readFileSync('package.json'))
    assert.equal(JSON.parse(read('app.json')).nativeVersion,version)
    const agent=JSON.parse(read('agent.json'))
    assert.equal(agent.version,version)
    assert.equal(agent.id,'develop.rokid.agent.'+read('.aix/agent-id').toString().trim())
    const ink=read('pages/index/index.ink').toString()
    assert.deepEqual(JSON.parse(ink.split('<script def>')[1].split('</script>')[0]).schema.data,{type:'object',properties:{}})
    assert.match(ink,/<canvas id="stage" class="plane" width="480" height="352"/)
    assert.match(ink,/\.plane\{[^}]*width:480px;height:352px/)
    const script=ink.split('<script setup>')[1].split('</script>')[0]
      .replace(/^import .*$/gm,'').replace('export default {','return {')
    const make=new Function('wx','model','performance','requestAnimationFrame',
      'cancelAnimationFrame','setTimeout','clearTimeout','Canvas',script)
    const frames=[]
    const {screen,step,host,stopped}=stage(false,data=>frames.push(createHash('sha256').update(data).digest('hex')))
    const app=make({createCanvasContext:()=>screen},{arrayBuffer:()=>read('assets/misa360.wasm')},host,
      host.requestAnimationFrame,host.cancelAnimationFrame,host.setTimeout,host.clearTimeout,null)
    app.setData=o=>Object.assign(app.data,o)
    app.onShow();await app.onReady()
    assert.equal(app.actor.reuse,profile!=='stock')
    step();const f=frames.at(-1)
    app.onKeyUp({code:'ArrowRight'});step()
    assert.notEqual(f,frames.at(-1))
    app.onHide();stopped()
    assert.equal(app.actor.valid,false)
    const n=frames.length
    app.onShow();app.onShow();step()
    assert.equal(frames.length,n+1)
    app.onUnload();stopped()
  }
})

test('RG P40 generated project rotates full frames, presents urgent input directly and releases surfaces',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'mono3d-p40-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const dest=join(dir,'buffered')
  execFileSync(process.execPath,['tools/misa-360.mjs',dest,'zh','buffered'])
  const read=p=>readFileSync(join(dest,p))
  const bytes=read('assets/misa360.wasm')
  assert(bytes.equals(readFileSync('examples/characters/misa-360/speed.wasm')))
  const script=read('pages/index/index.ink').toString().split('<script setup>')[1].split('</script>')[0]
    .replace(/^import .*$/gm,'').replace('export default {','return {')
  const make=new Function('wx','model','performance','requestAnimationFrame',
    'cancelAnimationFrame','setTimeout','clearTimeout','Canvas',script)
  for(const fail of [false,true]){
    const frames=[]
    const {screen,step,host,stopped,surfaces,presented}=stage(fail,data=>frames.push(createHash('sha256').update(data).digest('hex')))
    const app=make({createCanvasContext:()=>screen},{arrayBuffer:()=>bytes},host,host.requestAnimationFrame,
      host.cancelAnimationFrame,host.setTimeout,host.clearTimeout,function Canvas(w,h){return host.createCanvas(w,h)})
    app.setData=o=>Object.assign(app.data,o)
    app.onShow();await app.onReady()
    assert.equal(app.actor.reuse,false)
    assert.equal(app.actor.sharedUpload,true)
    assert.equal(app.loop.stats().mode,fail?'direct':'buffered')
    step();step()
    assert.equal(surfaces.length,fail?0:2)
    assert.equal(presented.length,fail?2:1)
    const previous=frames.at(-1)
    app.onKeyUp({code:'ArrowRight'});step()
    assert.notEqual(frames.at(-1),previous)
    assert.equal(app.yaw,45)
    assert.equal(app.loop.stats().detail.pending,0)
    assert.equal(presented.length,fail?3:2)
    app.onKeyUp({code:'Enter'});step()
    assert(app.yaw>45)
    app.onHide();stopped()
    assert.equal(app.actor.pic,null)
    app.onShow();app.onShow();step();step()
    app.loop.pressure()
    assert.equal(app.loop.stats().mode,'direct')
    const n=presented.length
    step();assert.equal(presented.length,n+1)
    app.onUnload();stopped()
  }
})
