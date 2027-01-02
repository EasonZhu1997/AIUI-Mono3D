import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync as read,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {DirectMisa} from '../examples/characters/misa-360/direct.js'
import {Misa360} from '../examples/characters/misa-360/misa.js'
import {createDirectShowcase} from '../lib/rg-direct.js'
function load(name){
  const m=new WebAssembly.Instance(new WebAssembly.Module(read(new URL('../examples/characters/misa-eye-v3/'+name+'.wasm',import.meta.url)))).exports
  return m
}
function surface(){
  const frame=new Uint8ClampedArray(480*352*4)
  frame.fill(255)
  return {frame,submits:0,clearRect(){frame.fill(0)},
    createImageData(w,h){return {w,h,data:new Uint8ClampedArray(4*w*h)}},
    putImageData(img,x,y){
      assert(x>=0&&y>=0&&x+img.w<=480&&y+img.h<=352)
      for(let j=0;j<img.h;j++)
        frame.set(img.data.subarray(j*img.w*4,(j+1)*img.w*4),((j+y)*480+x)*4)
    },
    flush(){this.submits++}}
}
test('shrink, full, canvas replacement and zoom retain exact RGBA',()=>{
  const candidate=new DirectMisa(load('r2')),ref=new Misa360(load('misa-eye-v3'))
  const stages=[surface(),surface()]
  let widths=new Set()
  for(let k=0;k<240;k++){
    const ctx=stages[(k>>3)%2],args=[k%8,k/60,k/23,0,k%3===1?1.8:.95]
    if(k%17===0){ctx.frame.fill(99);candidate.invalidate()}
    candidate.paint(ctx,...args)
    widths.add(candidate.pic.w)
    assert(Buffer.from(ctx.frame).equals(Buffer.from(ref.frame(...args))))
  }
  assert.deepEqual([...widths].sort(),[192,480])
})
test('one job, pressure-free pause, late callbacks and lost canvas',()=>{
  let t=0,r=null,j=null,draws=0
  const ctx=surface(),h={now:()=>t,requestAnimationFrame(fn){assert(!r);r=fn;return 0},
    cancelAnimationFrame(){r=null},setTimeout(fn,ms){assert(!j&&ms>=0&&ms<=3);j=fn;return 0},clearTimeout(){j=null}}
  const stage=createDirectShowcase(ctx,()=>{draws++;t+=14},{host:h})
  stage.show();const stale=j;stage.hide();stale();assert(!j&&!r&&!draws)
  stage.show();const first=j;j=null;first();assert.equal(ctx.submits,1)
  const pending=r;r=null;pending();const late=j
  stage.invalidate();late();assert.equal(ctx.submits,2)
  stage.setPaused(true);assert(!j&&!r)
  stage.invalidate();assert.equal(ctx.submits,4)
  stage.hide();stage.show();assert.equal(ctx.submits,5);assert(!j&&!r)
  stage.setPaused(false);const wait=j;stage.dispose();wait();stage.show()
  assert(!j&&!r);assert.equal(draws,5)
})
test('generated Chinese entry handles 8 motions, input, hide and resume with original timing',async()=>{
  const temp=mkdtempSync(join(tmpdir(),'rg-cpu-')),root=join(temp,'app')
  try{
    execFileSync(process.execPath,[fileURLToPath(new URL('misa-360.mjs',import.meta.url)),'--eye-v3',root,'zh','r2'])
    const src=read(join(root,'pages/index/index.ink'),'utf8').split('<script setup>')[1].split('</script>')[0]
      .replace(/^import .*$/gm,'').replace('export default {','return {')
    const ctor=new Function('wx','model','performance','requestAnimationFrame','cancelAnimationFrame','setTimeout','clearTimeout',src)
    let time=0,r=null,j=null
    const ctx=surface(),ref=new Misa360(load('misa-eye-v3'))
    const app=ctor({createCanvasContext:()=>ctx},{arrayBuffer:()=>read(join(root,'assets/misa360.wasm'))},{now:()=>time},
      fn=>{assert(!r);r=fn;return 1},()=>{r=null},fn=>{assert(!j);j=fn;return 2},()=>{j=null})
    app.setData=data=>Object.assign(app.data,data)
    app.onShow();await app.onReady()
    const testFrame=()=>{
      const pixels=ref.frame(app.mode,app.previous-app.start,app.yaw*Math.PI/180,0,.95)
      assert(Buffer.from(ctx.frame).equals(Buffer.from(pixels)))
    }
    const key=code=>{const n=ctx.submits;app.onKeyUp({code});assert.equal(ctx.submits,n+1);testFrame()}
    const all=new Set()
    for(let i=0;i<2520;i++){
      time=i*1000/48
      if([201,948,1190].includes(i)){
        app.onHide();ctx.frame.fill(99);assert(!j&&!r);app.onShow();app.onShow()
      }
      if(i===421||i===1711)key('ArrowLeft')
      if(i===601||i===1822)key('Enter')
      const refresh=r;r=null;refresh()
      const draw=j;j=null;draw();testFrame()
      all.add(app.mode)
      if(i<200)assert(Math.abs(app.yaw-(time*.024)%360)<1e-6)
    }
    assert.equal(all.size,8)
    key('KeyP');assert(!r&&!j);app.onHide();ctx.frame.fill(99);app.onShow();testFrame()
    key('ArrowRight');app.onUnload();assert(!j&&!r)
  }finally{rmSync(temp,{recursive:true,force:true})}
})

test('R2 exact pose, camera, scale, clip, pitch and canvas invalidation with bounded memory',()=>{
  const b=new DirectMisa(load('r2')),a=new Misa360(load('misa-eye-v3'))
  let i=0,peak=0,hits=0,c=surface()
  const submit=(clip,k,yaw,pitch,zoom)=>{
    const args=[clip,k/60,yaw,pitch,zoom]
    b.paint(c,...args)
    assert(Buffer.from(c.frame).equals(Buffer.from(a.frame(...args))),args.join(','))
    assert(b.used<=32*1024*1024)
    if(b.recalled)hits++
    peak=Math.max(peak,b.used)
    i++
  }
  for(let clip=0;clip<8;clip++){
    const yaw=clip==6?Math.PI/2:0
    const rows=clip===7?300:150
    for(let k=0;k<rows*3;k++){
      submit(clip,k%rows,yaw,0,1.025)
      if(clip===7||k<rows)assert(!b.recalled)
      if((clip===0||clip===6)&&k>=rows*2)assert(b.recalled)
      if(k===rows+12)b.frame(clip,0,.358,0,1).fill(55)
    }
    for(const pose of [[yaw+.0000001,0,1.025],[yaw,.002,1.025],[yaw,0,.95]]){
      submit(clip,8,...pose)
      assert(!b.recalled&&b.used===0)
    }
    for(let k=0;k<50;k++){submit(clip,k,Math.PI*.5+.21*Math.sin(k*.03),0,1.025);assert(!b.recalled)}
    for(let k=0;k<8;k++)submit(clip,0,yaw,0,1.025)
    c=surface();submit(clip,0,yaw,0,1.025)
    assert(!b.recalled)
    c.frame.fill(255);b.invalidate()
    submit(clip,0,yaw,0,1.025);assert(!b.recalled)
  }
  assert(peak>0&&hits>0)
  console.log({reconstructed:i,hits,peak,rgbaDiff:0})
})
test('R2 no stale surface after repeated clip and view changes',()=>{
  const b=new DirectMisa(load('r2')),a=new Misa360(load('misa-eye-v3')),s=surface()
  for(let k=0;k<700;k++){
    const args=[k%8,(k%3)/60,k*.012,.05,1.025]
    b.paint(s,...args)
    assert(!b.recalled&&b.used===0)
    assert(Buffer.from(s.frame).equals(Buffer.from(a.frame(...args))))
  }
})

// Compare independent RGBA and depth against the unchanged public renderer.
// MONO3D_ALL=1 exercises all 1,350 rows as well as the moving B sector edges.
test('R2 and optional B preserve eye-v3 color, depth and original camera coordinates',()=>{
  const ref=load('misa-eye-v3'),r2=load('r2'),b=load('b')
  for(const w of [ref,r2,b])w.init()
  assert.equal(r2.memory.buffer.byteLength,43*65536)
  assert.equal(b.memory.buffer.byteLength,44*65536)
  const full=process.env.MONO3D_ALL==='1'
  let count=0
  function compare(k,yaw,pitch,z,width=480,height=352){
    const args=[k,Math.cos(yaw),Math.sin(yaw),Math.cos(pitch),Math.sin(pitch),z,width,height]
    const rgba=ref.render(...args)
    for(const candidate of [r2,b]){
      assert.equal(candidate.render(...args),rgba)
      for(const offset of [rgba,280000]){
        const plane=w=>Buffer.from(w.memory.buffer,offset,width*height*4)
        if(!plane(candidate).equals(plane(ref)))assert.fail(JSON.stringify({offset,args,profile:candidate===r2?'r2':'b'}))
      }
    }
    count++
  }
  for(let k=0;k<1350;k+=full?1:37){
    for(let i=0;i<8;i++)for(const zoom of [.95,1.025]){
      compare(k,i*45*Math.PI/180,0,zoom)
      compare(k,(i*45+k*.137)*Math.PI/180,0,zoom)
    }
    compare(k,.022*k,Math.sin(k*.121),1.025)
    compare(k,k*.014,0,[.05,.95,1.025,4][k%4],k%2?479:1,k%3?351:1)
  }
  for(let k=900;k<1050;k+=full?1:7){
    for(const edge of [-.210001,-.21,-.209999,-.098018,-.098017,0,.098017,.098018,.209999,.21,.210001])
      for(let i=0;i<(full?6:1);i++)compare(k,Math.acos(edge+i*1e-8),0,1.025)
  }
  console.log({casesPerProfile:count,rgbaMismatch:0,depthMismatch:0})
})

test('B prunes only the selected front Hello and side Jog samples at 1.025×',()=>{
  const w=load('b')
  w.init()
  // Zero only this disposable instance’s B table. A gated sample must then be blank.
  const table=new Uint8Array(w.memory.buffer,2818056,32000)
  const visible=(k,yaw,z=1.025,pitch=0,width=480)=>{
    const p=w.render(k,Math.cos(yaw),Math.sin(yaw),Math.cos(pitch),Math.sin(pitch),z,width,352)
    return new Uint8Array(w.memory.buffer,p,width*352*4).some(Boolean)
  }
  const cases=[[0,0],[149,0],[900,Math.PI/2],[1049,Math.PI/2],[940,Math.acos(.2)],[965,Math.acos(-.2)]]
  for(const args of cases)assert(visible(...args))
  table.fill(0)
  for(const args of cases)assert(!visible(...args))
  for(const args of [[150,0],[0,.01],[0,0,.95],[0,0,1.025,.01],[0,0,1.025,0,479],
      [900,Math.acos(.22)],[900,-Math.PI/2],[1050,Math.PI/2]])assert(visible(...args))
})

test('B and its R2 comparison generate identical camera and scheduling code, with an explicit rollback',t=>{
  const temp=mkdtempSync(join(tmpdir(),'misa-profiles-'))
  t.after(()=>rmSync(temp,{recursive:true,force:true}))
  const cmd=fileURLToPath(new URL('misa-360.mjs',import.meta.url))
  const generate=(profile,variant)=>{
    const dir=join(temp,profile)
    execFileSync(process.execPath,[cmd,'--eye-v3',dir,'zh',profile])
    assert(read(join(dir,'assets/misa360.wasm')).equals(read(new URL('../examples/characters/misa-eye-v3/'+variant+'.wasm',import.meta.url))))
    return read(join(dir,'pages/index/index.ink'),'utf8')
  }
  const a=generate('r2-zoom','r2'),b=generate('b','b')
  assert.equal(a,b)
  assert.match(b,/this\.turn=false/)
  assert.match(b,/Math\.PI\/180,0,1\.025\)/)
  assert.match(generate('r2','r2-turn'),/Math\.PI\/180,0,\.95\)/)
  assert.doesNotMatch(generate('stock','misa-eye-v3'),/DirectMisa/)
  assert.throws(()=>execFileSync(process.execPath,[cmd,join(temp,'wrong'),'zh','b'],{stdio:'pipe'}))
})
