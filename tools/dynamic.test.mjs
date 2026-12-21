import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync as read,readdirSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {PoseCache} from '../lib/pose-cache.js'
import {createDynamicPlayer} from '../lib/dynamic.js'
import {labels} from '../examples/motion/labels.js'

test('cache owns each span, enforces byte budget, and forgets other actions',()=>{
  const c=new PoseCache({limit:8})
  assert.equal(c.start(3,3),false)
  assert.equal(c.next(),-1)
  assert.equal(c.start(2,4),true)
  const row=Uint8Array.from([10,20,30,40])
  assert.throws(()=>c.put(2,row),RangeError)
  assert.throws(()=>c.put(0,new Uint8Array(5)),RangeError)
  assert.ok(c.put(1,row))
  row.fill(0)
  assert.equal(c.frames[1][0],10)
  assert.equal(c.put(1,row),false)
  assert.equal(c.next(),0)
  assert.ok(c.put(0,row.subarray(0,2)))
  assert.ok(c.ready)
  assert.equal(c.next(),-1)
  assert.equal(c.bytes,6)
  c.start(1,8)
  assert.equal(c.bytes,0)
  assert.equal(c.frames.length,0)
  assert.equal(c.ready,false)
})

test('failed allocation and pressure clear all references and inhibit refill',()=>{
  let i=0
  const c=new PoseCache({allocate:n=>{if(i++===1)throw Error('injected');return new Uint8Array(n)}})
  c.start(3,100)
  assert.ok(c.put(2,new Uint8Array(80)))
  assert.equal(c.put(1,new Uint8Array(30)),false)
  assert.ok(c.blocked)
  assert.equal(c.frames.length,0)
  assert.equal(c.bytes,0)
  assert.equal(c.next(),-1)
  c.reset()
  assert.equal(c.start(1,1),false)
  c.pressure()
  assert.equal(c.filled,0)
})

test('the reusable player owns no model, and the cache never shows stale pixels',t=>{
  let now=0,pending=null,seed=5,closed=0
  const frames=[]
  const schedule=cb=>{assert.equal(pending,null);pending=cb;return 0}
  const stop=()=>{pending=null}
  t.mock.method(globalThis,'setTimeout',schedule)
  t.mock.method(globalThis,'clearTimeout',stop)
  const step=ms=>{const cb=pending;pending=null;now+=ms;cb()}
  const player=createDynamicPlayer({
    clock:()=>now,request:schedule,cancel:stop,limit:8,
    clips:[{count:4,maxBytes:2},{count:5,maxBytes:2,fps:20}],
    open(clip){
      const scratch=new Uint8Array(2)
      return {
        render(i){scratch[0]=seed;scratch[1]=i;return scratch},
        present(bytes,i,fresh){
          assert.deepEqual(Array.from(bytes),[seed,i])
          frames.push([i,fresh])
        },
        close(){closed++}
      }
    }
  })
  player.show();player.show()
  for(let i=0;i<12;i++)step(25)
  assert.equal(player.stats().hot,true)
  assert.equal(player.stats().renders,4)
  assert.equal(player.stats().bytes,8)
  assert.ok(player.stats().hits>=6)
  player.toggle()
  assert.equal(pending,null)
  seed=9
  player.invalidate()
  assert.equal(player.stats().filled,1)
  assert.equal(frames.at(-1)[1],true)
  assert.equal(closed,1)
  player.move(-1)
  assert.equal(player.stats().active,false)
  assert.equal(player.stats().blocked,false)
  player.toggle()
  step(25);step(25)
  assert.equal(player.stats().renders,2)
  assert.equal(player.stats().bytes,0)
  player.select(0)
  assert.equal(player.stats().filled,1)
  assert.throws(()=>player.select(-1),RangeError)
  player.hide();player.hide()
  assert.equal(pending,null)
  assert.equal(player.stats().bytes,0)
  player.show()
  player.pressure()
  step(25)
  assert.equal(player.stats().bytes,0)
  assert.equal(player.stats().renders,2)
  player.dispose();player.dispose()
  assert.equal(pending,null)
  assert.equal(closed,5)
})

test('an allocation failure keeps drawing even without a display callback',t=>{
  let now=0,cb=null,attempts=0,draws=0
  t.mock.method(globalThis,'setTimeout',f=>{cb=f;return 1})
  t.mock.method(globalThis,'clearTimeout',()=>{cb=null})
  const p=createDynamicPlayer({
    clips:[{count:6,maxBytes:1}],clock:()=>now,
    allocate:n=>{if(++attempts===3)throw Error('injected');return new Uint8Array(n)},
    open:()=>({render:i=>Uint8Array.of(i),present:()=>draws++})
  })
  p.show()
  for(let i=0;i<20;i++){now+=25;cb()}
  assert.equal(p.stats().bytes,0)
  assert.ok(p.stats().blocked)
  assert.equal(attempts,3)
  assert.equal(draws,21)
  p.dispose()
  assert.equal(cb,null)
})

test('the full build is offline and refuses to replace a directory',t=>{
  const root=mkdtempSync(join(tmpdir(),'mono3d-live-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const dst=join(root,'demo')
  const build=()=>execFileSync(process.execPath,['tools/dynamic.mjs',dst],{stdio:'pipe'})
  build()
  const html=read(join(dst,'Mono3D-Misa-Live.html'),'utf8')
  assert.doesNotMatch(html,/__MODEL__|__KERNEL__|<script[^>]+src=|fetch\(/)
  assert.ok(html.includes('createDynamicPlayer'))
  assert.throws(build)
  for(const locale of ['zh','en','ja','fr']){
    assert.ok(html.includes('value="'+locale+'"'))
    const page=read(join(dst,locale,'pages/index/index.ink'),'utf8')
    assert.ok(page.includes("labels['"+locale+"']"))
  }
})

// Execute the generated page (including its actual label and lifecycle glue)
// using a deterministic display clock, with no physical device or network.
for(const lang of ['zh','en','ja','fr'])test('generated '+lang+' app renders, caches, pauses, evicts and resumes',async t=>{
  const root=mkdtempSync(join(tmpdir(),'mono3d-dyn-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const dst=join(root,'app')
  execFileSync(process.execPath,['tools/dynamic.mjs',dst,lang])
  const page=read(join(dst,'pages/index/index.ink'),'utf8')
  assert.deepEqual(readdirSync(join(dst,'assets')).sort(),['live.wasm','model.wasm'])
  const buffer=name=>Uint8Array.from(read(join(dst,'assets',name+'.wasm'))).buffer
  const model=buffer('model'),kernel=buffer('live')
  const mesh=read('examples/characters/misa-4062/poses.bin')
  assert.ok(mesh.equals(Buffer.from(model).subarray(16)))
  assert.equal(WebAssembly.Module.exports(new WebAssembly.Module(model)).length,0)
  assert.doesNotMatch(page,/DYN_|test allocation/)
  let now=0,next=0,draws=0,signal,unsubscribed=false
  const pending=new Map()
  const wait=(f,delay=1000/60)=>{
    pending.set(++next,{f,delay})
    return next
  }
  const stop=id=>pending.delete(id)
  const advance=n=>{
    for(let j=0;j<n;j++){
      assert.equal(pending.size,1)
      const [id,entry]=pending.entries().next().value
      pending.delete(id)
      now+=entry.delay
      entry.f()
    }
  }
  const ctx={
    createImageData:(w,h)=>({data:new Uint8ClampedArray(4*w*h)}),
    putImageData(pic){assert.ok(pic.data.some(v=>v!==0));draws++},
    clearRect(){},flush(){}
  }
  const wx={
    createCanvasContext:()=>ctx,
    onMemoryWarning(cb){signal=cb},
    offMemoryWarning(cb){unsubscribed=signal===cb}
  }
  const script=page.split('<script setup>')[1].split('</script>')[0]
    .replace(/^import .*$/gm,'').replace('export default {','return {')
  const make=new Function('wx','kernel','model','performance','setTimeout','clearTimeout','requestAnimationFrame','cancelAnimationFrame',script)
  const app=make(wx,{arrayBuffer:()=>kernel},{arrayBuffer:()=>model},{now:()=>now},wait,stop,wait,stop)
  app.setData=v=>Object.assign(app.data,v)
  app.onShow()
  await app.onReady()
  const stats=()=>app.player.stats()
  assert.equal(app.data.title,labels[lang].list.Jog)
  assert.equal(draws,1)
  advance(100)
  assert.equal(stats().filled,101)
  advance(115)
  assert.equal(stats().filled,150)
  assert.ok(stats().hot)
  assert.equal(stats().bytes,2965296)
  const key=code=>app.onKeyUp({code})
  key('Enter')
  assert.equal(pending.size,0)
  assert.ok(stats().paused)
  key('Enter')
  advance(5)
  key('ArrowRight')
  assert.equal(app.data.title,labels[lang].list.Easy)
  assert.equal(stats().filled,1)
  advance(340)
  assert.equal(stats().filled,300)
  assert.equal(stats().bytes,6078088)
  app.onHide()
  assert.equal(stats().bytes,0)
  assert.equal(pending.size,0)
  app.onShow()
  key('ArrowLeft')
  advance(170)
  assert.ok(stats().hot)
  signal()
  assert.equal(stats().bytes,0)
  assert.equal(stats().hot,false)
  assert.equal(stats().blocked,true)
  const before=draws
  advance(15)
  assert.ok(draws>before+10)
  app.onMemoryWarning()
  key('ArrowLeft')
  advance(10)
  assert.equal(stats().bytes,0)
  app.onUnload()
  assert.ok(unsubscribed)
  assert.equal(pending.size,0)
})
