// Exercise the actual Gym assets, complete R2 modules and their cache owners.
import assert from 'node:assert/strict'
import test from 'node:test'
import {misaLight} from 'aiui-mono3d/misa-light'
import {loadCharacter} from 'aiui-mono3d/character'
import {createLitPacker} from 'aiui-mono3d/character/build'
import {gymAssets} from 'aiui-mono3d/misa-gym/build'
import {createEyePlayback} from 'aiui-mono3d/misa-eye-v3/playback'
import {buildTurn} from '../../examples/characters/misa-eye-v3/turn-build.mjs'
import {DirectMisa} from '../../examples/characters/misa-360/direct.js'
import {studioLines} from '../../examples/characters/misa-gym/studio.js'
import {Clock,eyeKernel} from '../playback-fixtures.mjs'
import {color,depth,transferStage,view} from '../raster-transfer-fixtures.mjs'

const all=misaLight('enhanced'),dual=misaLight('dual'),ink=misaLight('outline'),feet=misaLight('contact')
const camera={yaw:0,matrix:[1,0,0,0,0,1,0,0,0,0,1,0]}
const open=bytes=>new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
const words=b=>new Uint32Array(b.buffer,b.byteOffset,b.byteLength/4)
function effects(original,lit,outline,contact,combined){
  const a=words(original),b=words(lit),c=words(outline),d=words(contact),e=words(combined)
  let lights=0,edges=0,glow=0
  for(let i=0;i<a.length;i++){
    if((a[i]^b[i])>>>24||(a[i]^c[i])>>>24)assert.fail('coverage '+i)
    if(a[i]!==b[i])lights++
    if(a[i]!==c[i])edges++
    if(a[i]!==d[i]){
      assert(!a[i]&&d[i]===e[i]&&(d[i]>>>8&255)<=57,'contact overwrote geometry')
      glow++
    }
  }
  assert(lights>1000&&edges>200)
  return glow
}

test('Misa V1 settings are explicit and invalid or repeated switches fail closed',async()=>{
  assert.equal(all,dual|ink|feet)
  assert.equal(misaLight('key,fill,contact,outline=160'),all)
  assert.equal(misaLight('original'),0)
  assert.notEqual(misaLight('dual,left'),dual)
  for(const key of ['','left','outline=0','outline=256','outline=1.5','dual,key','outline,outline=3','unknown'])
    assert.throws(()=>misaLight(key),RangeError)
  for(const light of [1.5,-1,4096,NaN,true]){
    await assert.rejects(createLitPacker(light),RangeError)
    await assert.rejects(buildTurn('r2',{light}),RangeError)
  }
  await assert.rejects(buildTurn('stock',{light:all}),RangeError)
})

for(const scale of [1,2])test('Gym '+scale+'x preserves depth, clothing, scene and rope through lighting changes',async()=>{
  const normal=gymAssets(undefined,scale)
  const pack=await createLitPacker(all,scale)
  const {meta,files}=gymAssets(undefined,scale,pack)
  const scene=studioLines(),memory=open(files.motion).memory.buffer
  assert(files.motion.equals(normal.files.motion))
  for(const [i,track,row] of [[2,1,17],[0,2,15],[1,3,15],[0,3,0]]){
    const id=meta.cast[i].id
    const original=await loadCharacter(normal.meta.cast[i],normal.files[id])
    const lit=await loadCharacter(meta.cast[i],files[id])
    const pose=new Float32Array(memory,meta.tracks[track].offset+1344*row,336)
    const rope=track===3?row*Math.PI/15:-1
    for(const yaw of [0,-58,90,180]){
      const where={...camera,yaw}
      const a=original.frame(pose,where,{scene,rope})
      const z=Buffer.from(a.buffer,280000,a.byteLength)
      const render=lighting=>{
        const px=lit.frame(pose,where,{scene,rope,lighting})
        assert(z.equals(Buffer.from(px.buffer,280000,z.length)),'depth')
        return Buffer.from(px)
      }
      const enhanced=render()
      const count=effects(a,render(dual),render(ink),render(feet),enhanced)
      assert(track===3&&row===0?count===0:count>0)
      assert(render(0).equals(view(a)))
      assert(render().equals(enhanced),'omitting an override restores the compiled preset')
    }
    if(track===1){
      // Raise both shoes from the public stance without moving the camera.
      const levels=[]
      for(const lift of [0,.018,.025,.04]){
        const sample=pose.slice()
        for(const slot of [19,22])sample[12*slot+7]+=lift
        const a=Buffer.from(lit.frame(sample,camera,{lighting:0}))
        const b=lit.frame(sample,camera,{lighting:feet})
        let peak=0
        for(let i=1;i<a.length;i+=4)if(a[i]!==b[i])peak=Math.max(peak,b[i])
        levels.push(peak)
      }
      assert(levels[0]>levels[1]&&levels[1]>levels[2]&&levels[2]>0&&levels[3]===0,levels.join(','))
    }
    assert.throws(()=>original.frame(pose,camera,{lighting:all}),RangeError)
    original.dispose();lit.dispose()
  }
})

const build=()=>buildTurn('r2',{light:all,shortSpans:true})
let full
test('R2 enhanced present, cropped uploads and the unpruned mesh agree',async()=>{
  full=(await build()).bytes
  const original=eyeKernel('r2-turn'),lit=open(full),unpruned=open(full)
  for(const w of [original,lit,unpruned])w.init()
  // In a disposable instance allow all 1,000 faces. Preserve source order
  // and the last partial word. The dictionary indices are still read-only.
  const bytes=new Uint8Array(unpruned.memory.buffer)
  for(const [start,end] of [[65536,73728],[76000,141536],[170000,219152],[232000,248384]]){
    bytes.fill(255,start,end)
    for(let at=start;at<end;at+=128)bytes.fill(0,at+125,at+128)
  }
  for(const [a,b] of [[253184,262912],[1635840,1664000],[141536,153568]])bytes.fill(255,a,b)
  const actor=new DirectMisa(lit).configure({turnStrips:true}),ctx=transferStage()
  let crops=0
  for(const row of [17,928,1011,1132,1349])for(const yaw of [0,45,90,180,91.25,270,-4,0]){
    const rad=yaw*Math.PI/180
    const args=[row,Math.cos(rad),Math.sin(rad),1,0,.95]
    original.present(...args,false)
    unpruned.present(...args,true)
    const clip=Math.min(7,Math.floor(row/150))
    actor.paint(ctx,clip,(row-clip*150)/60,rad,0,.95)
    assert(view(ctx.pixels).equals(color(unpruned)),'full composition')
    assert(depth(lit).equals(depth(unpruned))&&depth(lit).equals(depth(original)))
    if(actor.strips)crops++
    if(row===928){
      const render=mode=>{
        lit.setLightV1(mode)
        lit.present(...args,true)
        assert(depth(lit).equals(depth(original)))
        return Buffer.from(color(lit))
      }
      assert(effects(color(original),render(dual),render(ink),render(feet),render(all))>0)
      const inked=words(render(ink)),a=words(color(original))
      const z=new Float32Array(lit.memory.buffer,280000,a.length)
      for(let i=0;i<a.length;i++)if(a[i]!==inked[i]){
        const far=Math.min(z[i-1],z[i+1],z[i-480],z[i+480])
        assert(z[i]>far*1.02499,'outline crossed to the far surface')
        assert([84,160].includes(inked[i]>>>8&255))
      }
      assert(!render(misaLight('outline=60')).equals(view(inked)))
      assert(!render(misaLight('dual,left')).equals(render(dual)))
      assert(!render(misaLight('key')).equals(render(dual)))
      assert(!render(misaLight('fill')).equals(color(original)))
      assert(render(0).equals(color(original)))
      lit.setLightV1(all)
    }
  }
  assert(crops>0)
  actor.dispose()
})

test('R2 stills and retained RasterCache switch lights at a held pose and across turns',async()=>{
  const bytes=full??(await build()).bytes,ctx=transferStage(),host=new Clock()
  const original=eyeKernel('r2-turn'),ref=open(bytes)
  original.init();ref.init()
  const assertFrame=(row,mode,yaw=0)=>{
    const w=mode===0?original:ref
    if(mode)w.setLightV1(mode)
    w.render(row,Math.cos(yaw),Math.sin(yaw),1,0,.95,480,352)
    assert(view(ctx.pixels).equals(color(w)),[row,mode,yaw].join(','))
  }
  const actor=new DirectMisa(open(bytes))
  for(let i=0;i<7;i++)actor.paint(ctx,6,0,0,0,.95)
  assert(actor.recalled&&actor.used>0)
  for(const mode of [0,all,feet,dual,0]){
    actor.setLighting(mode)
    actor.paint(ctx,6,0,0,0,.95)
    assert(!actor.recalled)
    assertFrame(900,mode)
  }
  actor.dispose()
  let row
  const player=createEyePlayback(ctx,open(bytes),{host,reuse:true,surface:{exclusive:true,retained:true},
    onSubmit:f=>row=900+f.row})
  player.play(6)
  host.wake()
  player.setPaused(true)
  const held=row
  assert(player.cacheBytes>0)
  for(const mode of [0,all,feet,0]){
    player.setLighting(mode)
    assert.equal(row,held)
    assertFrame(held,mode)
    for(const yaw of [.2,-.2,0]){
      player.setView({yaw})
      assertFrame(held,mode,yaw)
    }
  }
  player.dispose()
  assert.equal(player.setLighting(all),false)
  assert.throws(()=>createEyePlayback(ctx,open(bytes),{host,blendWasm:eyeKernel('misa-eye-v3')}),/mixer/)
})

test('lit smooth-turn duplicates only the live half rows and restores the full preset',async()=>{
  const {bytes}=await buildTurn('r2',{light:all,shortSpans:true,half:true})
  const w=open(bytes),base=open(full??(await build()).bytes)
  w.init();base.init()
  const first=new Map()
  for(const mode of [all,0,ink,feet,all]){
    w.setLightV1(mode);base.setLightV1(mode)
    for(const yaw of [0,1.1,-1.4,Math.PI]){
      const args=[915,Math.cos(yaw),Math.sin(yaw),1,0,.95]
      base.present(...args,false)
      assert.equal(w.turn(...args),2540000)
      const band=Buffer.from(w.memory.buffer,2540000,192*352*4)
      if(mode===all){
        if(first.has(yaw))assert(band.equals(first.get(yaw)))
        else first.set(yaw,Buffer.from(band))
      }else assert(!band.equals(first.get(yaw)))
      for(let y=0;y<352;y+=2){
        assert(band.subarray(y*768,y*768+768).equals(band.subarray(y*768+768,y*768+1536)))
        assert(depth(w).subarray(y*960,y*960+1920).equals(depth(base).subarray(y*1920,y*1920+1920)))
      }
      w.present(...args,true)
      assert(color(w).equals(color(base))&&depth(w).equals(depth(base)))
    }
  }
})
