// Preserve both sides of every real ABI 1 switch at the same pose and view.
// The original verifyLodSweep owns all thresholds and frame selection.
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {crc32,deflateSync} from 'node:zlib'
import {groups} from '../examples/characters/misa-eye-v3/model.mjs'
import {lodView,openLodCanvas} from '../examples/characters/misa-gym/lod.js'
import {loadCharacter} from '../lib/character.js'
import {packCharacterLod,eyeLodTiers} from './character-lod.mjs'
import {eyeWorldPoses} from './character-lod-preview.mjs'
import {verifyLodSweep} from './raster-lod-sweep.mjs'
import {transferStage,view} from './raster-transfer-fixtures.mjs'

const out=process.argv[2]
if(!out||process.argv.length!==3)throw Error('Usage: node tools/stage-mesh-lod.mjs NEW.html')

function chunk(type,data){
  const bytes=Buffer.alloc(12+data.length)
  bytes.writeUInt32BE(data.length)
  bytes.write(type,4)
  data.copy(bytes,8)
  bytes.writeUInt32BE(crc32(bytes.subarray(4,-4)),bytes.length-4)
  return bytes
}
function png(image){
  const format=Buffer.alloc(13),rgba=view(image),stride=480*4
  format.writeUInt32BE(480)
  format.writeUInt32BE(352,4)
  format[8]=8
  format[9]=6
  const scan=Buffer.alloc((stride+1)*352)
  for(let y=0;y<352;y++)rgba.copy(scan,y*(stride+1)+1,y*stride,(y+1)*stride)
  const bytes=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',format),
    chunk('IDAT',deflateSync(scan)),chunk('IEND',Buffer.alloc(0))])
  return '<img width="480" height="352" src="data:image/png;base64,'+bytes.toString('base64')+'">'
}

const {base,lod,files}=packCharacterLod('original',groups,eyeLodTiers)
const read=id=>id==='original'?base.bytes:files[id]
const descriptors=[base.descriptor,...lod.levels.map(t=>t.descriptor)]
const actors=await Promise.all(descriptors.map(d=>loadCharacter(d,read(d.id))))
const levels=[{faces:base.descriptor.faces},...lod.levels.map(t=>({...t,faces:t.descriptor.faces}))]
const ctx=transferStage(),player=await openLodCanvas(ctx,{descriptor:base.descriptor,lod,read})
const pairs=[]
try{
  assert(await player.prepare())
  const motion=eyeWorldPoses(0,1350),camera={matrix:new Float32Array(12)}
  verifyLodSweep(levels,([id,seconds,angle,pitch,zoom],last,next)=>{
    const row=Math.round(seconds*60),yaw=angle*180/Math.PI
    const pose=new Float32Array(motion.buffer,motion.byteOffset+(id*150+row)*1344,336)
    assert.equal(player.draw(pose,{zoom,yaw,pitch}).level,next)
    lodView(camera,zoom,yaw,pitch)
    const now=ctx.pixels,reference=actors[0].frame(pose,camera)
    if(next)assert(view(now).equals(view(actors[next].frame(pose,camera))))
    const same=last===next?null:last===0?reference:actors[last].frame(pose,camera)
    if(same)pairs.push('<figure><figcaption>动作 '+id+' · 源帧 '+row+' · 水平角 '+yaw.toFixed(3)+
      '° · 俯仰 '+pitch.toFixed(4)+' rad · 缩放 '+zoom.toFixed(3)+' · LOD '+last+' → '+next+
      '</figcaption>'+png(same)+png(now)+'</figure>')
    return {now,reference,same}
  })
  assert.equal(ctx.traffic.puts,8*2*121)
  assert.equal(ctx.traffic.flushes,ctx.traffic.puts)
  const html='<!doctype html><html lang="zh-Hans"><meta charset="utf-8"><title>LOD 切换画面对照</title>'+
    '<style>body{color:#e5fff2;background:#101815;font:16px system-ui;margin:2em auto;width:960px}'+
    'figure{margin:2em 0}figcaption{margin-bottom:1em}img{background:#020503;image-rendering:pixelated}</style>'+
    '<h1>角色 LOD 切换 · 同帧对照</h1><p>左侧为切换前的细节档，右侧为切换后的细节档。'+
    '每组沿用同一姿态、相机和缩放，按源帧保留 480 × 352 的 RGBA 像素。</p>'+pairs.join('')+'</html>'
  writeFileSync(out,html,{flag:'wx'})
  console.log(JSON.stringify({frames:ctx.traffic.puts,pairs:pairs.length,source:'ABI 1',sha256:base.descriptor.sha256}))
}finally{
  player.dispose()
  for(const actor of actors)actor.dispose()
}
