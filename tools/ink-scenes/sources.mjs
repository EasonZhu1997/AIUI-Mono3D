import assert from 'node:assert/strict'
import {gymAssets} from '../../examples/characters/misa-gym/source.mjs'
import {misaSlots,characterTag} from '../../lib/character.js'
import {clips,model} from '../../examples/characters/misa-eye-v3/model.mjs'
import {leb,segment} from '../../examples/characters/misa-360/compile.mjs'
import {bundleModules} from '../bundle.mjs'
import {gymEngine} from '../gym-bundle.mjs'
import {stagePage} from '../quality-input.mjs'
import {starterInk} from '../starter-projects.mjs'
import {probe} from './probe.mjs'
import {mark} from './rg1-probe.mjs'
import {read,text,hash,compact,pack,change} from './codec.mjs'

const gym='examples/characters/misa-gym/'
const eye='examples/characters/misa-eye-v3/'
const base='examples/characters/misa-360/'
const json=JSON.stringify
const angle=Math.PI/2
const row=900,count=150,step=648
export const targets=['gym-rope','gym-boxing','gym-jog','cube-1x','cube-2x','recording','eye-stock','eye-r2','eye-b']

// Only the selected data rows are emitted. Verify the entire source
// section first, then derive the original offsets from the same ABI as
// compile.mjs, sides.ts and cpu.ts. Never edit an instruction or a mask
// reachable from Jog. Unsupported formats fail before a page is written.
function section(parts){
  const bytes=Buffer.concat([leb(parts.length),...parts])
  return Buffer.concat([Buffer.from([11]),leb(bytes.length),bytes])
}
export function eyeSlice(profile){
  if(!['stock','r2','b'].includes(profile))throw Error('Unsupported eye-v3 kernel')
  const original=read(eye+(profile==='stock'?'misa-eye-v3':profile)+'.wasm')
  const motion=clips(),mesh=segment(8192,model()),all=[mesh],selected=[mesh]
  if(profile!=='stock'){
    const sides=read(eye+'visibility.bin'),sectors=read(eye+'sectors.bin')
    all.push(segment(65536,sides),segment(76000,sectors.subarray(0,65536)),
      segment(170000,sectors.subarray(65536,114688)),segment(232000,sectors.subarray(114688)))
    for(let side=0;side<8;side++){
      const i=side*1024+6*128
      selected.push(segment(65536+i,sides.subarray(i,i+128)))
    }
    selected.push(segment(170000+2*16384,sectors.subarray(6*16384,7*16384)))
    if(profile==='b'){
      const miss=read(eye+'miss.bin')
      all.push(segment(2818048,miss))
      selected.push(segment(2818048,miss.subarray(0,8)),segment(2818056+6400,miss.subarray(6408)))
    }
  }
  const source=section([...all,segment(1664000,motion)])
  assert(original.subarray(-source.length).equals(source),'Unexpected eye-v3 data section')
  const track=motion.subarray(row*step,(row+count)*step)
  const kernel=Buffer.concat([original.subarray(0,-source.length),
    section([...selected,segment(1664000+row*step,track)])])
  assert(WebAssembly.validate(kernel),'Invalid selected module')
  const prefix=kernel.subarray(0,-track.length)
  return {original,kernel,prefix,track}
}

// In the stock Gym and Eye meshes the six float fields come from signed words
// (see misa-eye-v3/model.mjs). The slot and tone fit in one byte each.
// Recreate the original 28-byte records without DataView on the host.
function expandVertices(data){
  const words=new Int16Array(data.buffer,data.byteOffset,data.length/2)
  const floats=new Float32Array(words.length),fields=new Uint16Array(floats.buffer)
  for(let i=0;i<words.length;i+=7){
    for(let j=0;j<6;j++)floats[i+j]=words[i+j]/(j<3?16000:16384)
    fields[2*i+12]=data[2*i+12]
    fields[2*i+13]=data[2*i+13]
  }
  return new Uint8Array(floats.buffer)
}
function packedVertices(bytes){
  const data=Buffer.alloc(bytes.length/2)
  for(let i=0;i<bytes.length;i+=28){
    for(let j=0;j<6;j++)data.writeInt16LE(Math.round(bytes.readFloatLE(i+4*j)*(j<3?16000:16384)),i/2+2*j)
    data.writeUInt8(bytes.readUInt16LE(i+24),i/2+12)
    data.writeUInt8(bytes.readUInt16LE(i+26),i/2+13)
  }
  // Reject any changed bit, including a negative zero or nonzero padding.
  assert(bytes.equals(expandVertices(data)),'Inexact mesh vertex expansion')
  return pack(data,14,14,2,true)
}

function joinMesh(parts,expand){
  // Only the second block doubles in size. Write directly into the
  // original layout and let the normal module tag cover the whole file.
  const bytes=new Uint8Array(parts.reduce((size,p)=>size+p[2],parts[1][2]))
  let start=0
  for(const part of parts){
    const data=decodeInk(part)
    const block=part===parts[1]?expand(data):data
    bytes.set(block,start)
    start+=block.length
  }
  return bytes
}

function joinParts(parts){
  const bytes=new Uint8Array(parts.reduce((size,p)=>size+p[2],0))
  let start=0
  for(const part of parts){
    bytes.set(decodeInk(part),start)
    start+=part[2]
  }
  return bytes
}

// Reversible field interleaving on the original byte ranges. Keep even
// the Wasm data headers, unused alignment bytes and mesh lookup tables.
function packedModule(bytes,mesh,{extras=[],tail=[],faceStride=6,compactMesh=false}={}){
  const vertices=mesh.readUInt32LE(0),faces=mesh.readUInt32LE(4)
  const first=bytes.indexOf(mesh),v=first+16,f=v+vertices*28
  assert(first>0&&vertices&&faces&&f+faces*6<=first+mesh.length,'Unknown mesh layout')
  const data=bytes.subarray(v,f)
  const parts=[pack(bytes.subarray(0,v)),compactMesh?packedVertices(data):pack(data,28,4),
    pack(bytes.subarray(f,f+faces*6),faceStride,1,1,compactMesh)]
  let pos=f+faces*6
  for(const [data,group] of extras){
    const at=bytes.indexOf(data,pos)
    assert(at>=pos,'Unknown visibility layout')
    if(at>pos)parts.push(pack(bytes.subarray(pos,at)))
    parts.push(pack(data,128,group))
    pos=at+data.length
  }
  if(pos<bytes.length)parts.push(pack(bytes.subarray(pos)))
  const input=json([...parts,...tail])
  if(compactMesh)return '('+joinMesh.toString()+')('+input+','+expandVertices.toString()+')'
  return '('+joinParts.toString()+')('+input+')'
}

async function eyePage(profile,{measurement}={}){
  const {original,kernel,prefix,track}=eyeSlice(profile)
  const modules=['lib/host-capabilities.js','lib/pacing.js','lib/raster-cache.js','lib/playback-metrics.js',
    'lib/playback-power.js','lib/playback-jobs.js','lib/playback-deadlines.js','lib/playback-checkpoint.js','lib/playback.js','lib/rigid-blend.js',base+'misa.js',base+'direct.js',eye+'playback.js']
  const shell=measurement?.shell
  // Measurement variant: the direct RAF loop schedules the same eye draw.
  if(shell?.direct)modules.splice(modules.indexOf(eye+'playback.js'),0,'lib/rg-direct.js','lib/direct-schedule.js')
  let page=text(eye+'timed.ink.in')
  const originalTemplate=!page.includes('/* RESUME */')
  if(originalTemplate)modules.splice(modules.indexOf('lib/playback-jobs.js'),3)
  const extras=[]
  if(profile!=='stock')extras.push([read(eye+'sectors.bin').subarray(6*16384,7*16384),1])
  if(profile==='b')extras.push([read(eye+'miss.bin').subarray(6408),4])
  // Leave space for B's visibility table and R2's opt-in turn prefix.
  // Both use the same mesh as Gym, including the exact vertex round trip.
  const dense=profile==='b'||profile==='r2'
  const code='const model={arrayBuffer:()=>'+packedModule(prefix,model(),{
    extras,tail:[pack(track,step,1,3,dense)],faceStride:dense?2:6,compactMesh:dense})+'}'
  page=change(page,"import model from '../../assets/misa360.wasm'",code)
  page=change(page,'// ENGINE',bundleModules([...modules,'lib/ink-gate.js']))
  page=change(page,'/* LOCALE */null',json(JSON.parse(text(base+'ui.json')).zh))
  page=change(page,'<image class="logo" src="/assets/icon.png"/>','')
  page=change(page,'zoom:1.025,/* CADENCE */hz:44,','yaw:'+angle+',zoom:1.025,hz:44,')
  // Optional shell switches for paired RG1 runs. Absent: the page is unchanged.
  if(shell?.angleStep)page=change(page,'/* STEP */1',String(shell.angleStep))
  if(shell?.dutyLimit)page=change(page,'zoom:1.025,hz:44,','zoom:1.025,hz:44,dutyLimit:'+shell.dutyLimit+',')
  if(shell?.turnHz)page=change(page,'zoom:1.025,hz:44,','zoom:1.025,hz:44,turnHz:'+shell.turnHz+',')
  if(shell?.direct){
    page=change(page,'this.loop=createEyePlayback(ctx,(result.instance||result).exports,{',
      'this.loop=createEyePlayback(ctx,(result.instance||result).exports,{schedule:createDirectSchedule,')
    page=change(page,'/*M3D due*/','if(meter.due(began))return {discarded:true}')
    page=change(page,'/*M3D submit*/','meter.submit(began,end,f.elapsedMs,f.row,r?.poseKey??f.poseKey,f.yaw,r?.hit)')
  }
  // A single-action measurement must never read the eight-action player's cursor.
  if(!originalTemplate){
    page=change(page,'createPlaybackCheckpoint(wx,{profile:/* RESUME */null','createPlaybackCheckpoint(null,{profile:"debug-jog"')
    page=change(page,'this.loop.play(motions360.map((_,id)=>({id,durationMs:6000})),{startMs:saved?.elapsedMs})','this.loop.play(6)')
    if(measurement)page=change(page,'createPlaybackCheckpoint(null,{profile:"debug-jog",durationMs:48000})',
      '({show(){},take(){},hide(){},discard(){},interact(){}})')
  }else{
    if(!measurement)throw Error('Unpinned timed template')
    page=change(page,'this.loop.play(motions360.map((_,id)=>({id,durationMs:6000})))','this.loop.play(6)')
  }
  page=change(page,'"navigationBarTitleText":"Misa eye-v3"',
    '"navigationBarTitleText":"Debug Jog '+profile+'"')
  if(measurement)page=mark(page,'eye-'+profile,measurement)
  return {page:await compact(page),kernel,original,info:{action:'Jog',profile,frames:count,
    sourceHz:60,hz:measurement?.reference48?48:44,original:hash(original),module:hash(kernel),motion:hash(track)}}
}

// Preserve the original memory and ABI. Only the selected interval is
// readable via select(), including on a host without crypto or AbortController.
function motionFile(prefix,length,offset,track){
  const bytes=new Uint8Array(length)
  bytes.set(prefix)
  bytes.set(track,offset)
  return bytes
}

// The stock Jog action is itself derived from this signed row stream.
// Permit the compact path only when all 201600 expanded bytes match.
function expandJog(data,slots){
  const src=new Int16Array(data.buffer,data.byteOffset,data.length/2)
  const out=new Float32Array(150*336)
  for(let r=0;r<150;r++){
    const start=r*336
    out[start+204]=out[start+209]=out[start+214]=1
    out[start+212]=-0 // transform() stores -sin(0) in the unused slot
    for(let j=0;j<324;j++)out[start+slots[Math.floor(j/12)]*12+j%12]=
      src[r*324+j]/(j%4===3?10000:30000)
  }
  return new Uint8Array(out.buffer)
}

async function gymPage(action,options){
  const {files,meta,pack:bank}=gymAssets()
  const actor=action==='boxing'?'boxing':'original',kernel=files[actor]
  const entry=meta.manifest.assets.find(a=>a.id===action)
  if(!entry)throw Error('No equivalent single Gym action: '+action)
  const motion=Buffer.concat(entry.chunks.map(part=>bank.chunks.get(part.sha256)))
  const track=meta.tracks.find(t=>t.id===action)
  assert.equal(hash(motion),track.sha256)
  let decode='decodeInk('+json(pack(motion,1344,48,2))+')'
  if(action==='jog'){
    const source=clips().subarray(row*step,(row+count)*step)
    assert(motion.equals(expandJog(source,misaSlots)),'Inexact Jog expansion')
    decode='('+expandJog.toString()+')(decodeInk('+json(pack(source,step,1,3,true))+'),misaSlots)'
  }
  const length=meta.tracks.slice(1).reduce((n,t)=>n+t.frames*1344,0)
  const prefix=files.motion.subarray(0,-length)
  const start=prefix.length+track.offset
  assert(files.motion.subarray(start,start+motion.length).equals(motion),'Unexpected Gym motion layout')
  const selected=motionFile(prefix,files.motion.length,start,motion)
  assert(WebAssembly.validate(selected),'Unexpected Gym motion module')
  meta.files.motion={bytes:selected.length,tag:characterTag(selected),sha256:hash(selected)}
  const d=meta.cast.find(a=>a.id===actor)
  const w=new WebAssembly.Instance(new WebAssembly.Module(kernel)).exports
  const mesh=Buffer.from(w.memory.buffer,8192,d.meshBytes)
  assert.equal(hash(mesh),d.meshSha256)
  const layout=action==='jog'?{compactMesh:true,faceStride:2}:undefined
  const code='const assets={'+actor+':{arrayBuffer:()=>'+packedModule(kernel,mesh,layout)+'},'+
    'motion:{arrayBuffer:()=>('+motionFile.toString()+')('+json([...prefix])+','+selected.length+','+start+','+decode+')}}'
  let page=stagePage(text(gym+'index.ink.in'),'gym',true)
  for(const id of Object.keys(files))page=change(page,"import "+id+" from '../../assets/"+id+".wasm'\n",'')
  page=change(page,'// ENGINE',gymEngine(undefined,['lib/ink-gate.js']))
  page=change(page,'/* LOCALE */null',json(JSON.parse(text(gym+'ui.json')).zh))
  // This probe embeds one actor (checked by the cast catalog) and one
  // motion module. Do not inline the file receipts for absent modules.
  page=change(page,'/* META */null',json({...meta,files:{motion:meta.files.motion}}))
  page=change(page,'const assets={songfeng,original,boxing,taichi,motion}',code)
  page=change(page,'<image class="logo" src="/assets/word.png" mode="aspectFit"/>','')
  page=change(page,'const track=meta.tracks[sport]','const track=meta.tracks[sport]\n'+
    'if(track.id!=='+json(action)+'||gymModels[model]!=='+json(actor)+')throw Error("Unavailable debug selection")')
  page=change(page,'this.gym=createGym(ctx,{meta:catalog,','this.gym=createGym(ctx,{meta:catalog,layer:'+
    json({clip:action,asset:actor})+',')
  page=change(page,'"navigationBarTitleText":"Mono3D · Misa"','"navigationBarTitleText":"Debug Gym '+action+'"')
  page=options.measurement?mark(page,'gym-'+action,options.measurement):probe(page,'gym-'+action,options)
  return {page:await compact(page),kernel,motion,selected,info:{actor,action,motionModule:hash(selected),frames:track.frames,sourceHz:track.fps,
    hz:44,module:hash(kernel),motion:hash(motion)}}
}

export async function source(name,options={}){
  if(!targets.includes(name))throw Error('No equivalent debug path: '+name)
  if(options.uncached&&name!=='gym-rope'||options.double&&!name.startsWith('gym-')||
     options.full&&!(name.startsWith('cube-')||name==='recording')||options.trace&&name.startsWith('eye-'))
    throw Error('No equivalent debug option for '+name)
  if(name.startsWith('gym-'))return gymPage(name.slice(4),options)
  if(name.startsWith('eye-'))return eyePage(name.slice(4),options)
  const kernel=read('assets/mono3d.wasm')
  if(name==='recording')return {page:options.measurement?
    mark(text('recording.ink'),name,options.measurement):probe(text('recording.ink'),name,options),kernel,info:{hz:30,module:hash(kernel)}}
  const scale=name==='cube-1x'?1:2
  let page=starterInk('cube',{forProbe:true})
  page=change(page,"import kernel from '../../assets/mono3d.wasm'",
    'const kernel={arrayBuffer:()=>decodeInk('+json(pack(kernel))+')}')
  if(options.measurement&&page.includes('makeCube(bytes,2)')){
    if(scale===1)page=change(page,'makeCube(bytes,2)','makeCube(bytes,1)')
  }else page=change(page,'openCube(ctx,bytes,{scene,','openCube(ctx,bytes,{scene,scale:'+scale+',')
  if(options.measurement?.shell?.box&&scale===2)page=change(page,'openCube(ctx,bytes,{scene,','openCube(ctx,bytes,{scene,box:true,')
  page=change(page,'Mono3D · Cube','Debug Cube '+scale+'x')
  page=options.measurement?mark(page,name,options.measurement):probe(page,name,options)
  return {page:await compact(page),kernel,info:{hz:40,scale,module:hash(kernel)}}
}
