// Explicit offline example. Write only to a new directory. No default
// manifest, base character, generated page or Wasm asset is overwritten.
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {groups} from '../examples/characters/misa-eye-v3/model.mjs'
import {bakeMotion} from './authoring/bake.mjs'
import {bundleModules,checkInlinePage} from './bundle.mjs'
import {eyeLodTiers,packCharacterLod} from './character-lod.mjs'

// Use the original compressed motion as-is. bakeMotion only expands the
// compact joint map to the existing 28-slot character ABI (no constraints).
export function eyeWorldPoses(start=0,count=150){
  if(!Number.isInteger(start)||start<0||start+count>1350)throw RangeError('Eye motion rows')
  const data=readFileSync(new URL('../examples/characters/misa-eye-v3/misa-eye-v3.wasm',import.meta.url))
  const w=new WebAssembly.Instance(new WebAssembly.Module(data)).exports
  w.init()
  return bakeMotion({id:'eye',count,fps:60,poseKey(row){
    const compact=new Int16Array(w.memory.buffer,w.pose(start+row),324)
    return Float32Array.from(compact,(x,i)=>x/(i%4===3?10000:30000))
  }}).bytes
}

export function writeLodPreview(dir){
  const {base,lod,files}=packCharacterLod('original',groups,eyeLodTiers)
  const modules=['lib/character.js','lib/lod-selection.js','lib/character-lod.js',
    'lib/host-capabilities.js','examples/characters/misa-gym/lod.js']
  const engine=bundleModules(modules)
  const data={...files,original:base.bytes,motion:eyeWorldPoses()}
  const assets=Object.fromEntries(Object.entries(data).map(([id,b])=>[id,b.toString('base64')]))
  const page=`<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Mono3D · 角色细节对照</title>
<style>
body{background:#101615;color:#e0ece7;font:16px system-ui;margin:5vh auto;width:min(92%,480px)}
canvas{display:block;background:black;width:100%;height:auto} label{display:flex;gap:1em;margin:1em 0}
input[type=range]{flex:1;accent-color:#72efab} output{display:block;color:#72efab;margin:1em 0}
</style>
<h2>角色细节对照</h2>
<canvas width="480" height="352" aria-label="Misa 挥手"></canvas>
<output aria-live="polite">正在准备角色…</output>
<label>源帧<input id="row" type="range" min="0" max="149" value="37"></label>
<label>缩放<input id="zoom" type="range" min="18" max="125" value="100"></label>
<label>转向<input id="yaw" type="range" min="-180" max="180" value="0"></label>
<label><input id="full" type="checkbox">锁定原模型，对照当前姿态</label>
<script>
${engine}
;(async()=>{
  const assets=${JSON.stringify(assets)}
  const read=id=>assets[id]==null?null:Uint8Array.from(atob(assets[id]),s=>s.charCodeAt(0))
  const find=id=>document.getElementById(id)
  const canvas=document.querySelector('canvas'),status=document.querySelector('output')
  const player=await openLodCanvas(canvas.getContext('2d'),{
    descriptor:${JSON.stringify(base.descriptor)},lod:${JSON.stringify(lod)},read})
  let notice=''
  try{await player.prepare()}
  catch(error){player.pressure();notice='附加档不可用，已保留原模型 · '+error.message+' · '}
  const motion=read('motion')
  let raf
  function paint(){
    const row=+find('row').value,zoom=+find('zoom').value/100,yaw=+find('yaw').value
    const pose=new Float32Array(motion.buffer,row*1344,336)
    const draw=()=>player.draw(pose,{zoom,yaw,original:find('full').checked})
    let result=draw()
    // A stationary slider gets one extra paint to apply the measured area.
    if(result.pending)result=draw()
    status.textContent=notice+'LOD '+result.level+' · '+result.faces+' 面 · '+result.area+' 像素 · 第 '+row+' 帧 · '+zoom+'× · '+yaw+'°'
  }
  document.addEventListener('input',()=>{cancelAnimationFrame(raf);raf=requestAnimationFrame(paint)})
  addEventListener('pagehide',e=>{cancelAnimationFrame(raf);if(!e.persisted)player.dispose()})
  paint()
})().catch(e=>{document.querySelector('output').textContent=e.message})
</script></html>`
  checkInlinePage('LOD preview',page)
  mkdirSync(dir)
  const save=(name,data)=>writeFileSync(join(dir,name),data,{flag:'wx'})
  save('original.lod.json',JSON.stringify(lod,null,2)+'\n')
  for(const [id,bytes] of Object.entries(files))save(id+'.wasm',bytes)
  save('preview.html',page)
}

const entryURL=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(import.meta.main??(entryURL&&(entryURL===import.meta.url||import.meta.resolve(entryURL)===import.meta.url))){
  if(!process.argv[2])throw Error('Usage: node tools/character-lod-preview.mjs NEW_DIRECTORY')
  writeLodPreview(process.argv[2])
}
