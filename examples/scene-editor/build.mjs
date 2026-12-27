// A standalone file:// page. Only local, pinned project assets are embedded.
import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {Script} from 'node:vm'
import {misaSlots} from '../../lib/character.js'
import {bundleModules} from '../../tools/bundle.mjs'
import {gymEngine} from '../../tools/gym-bundle.mjs'
import {digest} from '../../tools/character.mjs'
import {gymAssets} from '../characters/misa-gym/source.mjs'

const read=file=>readFileSync(new URL(file,import.meta.url),'utf8')
const root=file=>read('../../'+file)
const files=['lib/mono3d.js','lib/input.js','lib/scene.js',
  'lib/stage-keys.js','lib/stage-input.js','lib/stage-data.js','lib/markers.js',
  'tools/authoring/markers.js',...['scene','reference','editor'].map(s=>'examples/scene-editor/'+s+'.js')]

// The legacy preview.js is a closed IIFE for misa-v4 / monkey-v3, with no
// scene API. Use its actual source pass and the same r164 dependency. Read
// an existing local install or the pinned cache member, never run npm.
function localThree(){
  for(const dir of ['../characters/','../../tools/glb/']){
    const file=new URL(dir+'node_modules/three/build/three.cjs',import.meta.url)
    if(existsSync(file))return readFileSync(file)
  }
  const pin=JSON.parse(root('tools/glb/package-lock.json')).packages['node_modules/three'].integrity
  const hash=Buffer.from(pin.slice('sha512-'.length),'base64').toString('hex')
  const cache=join(process.env.npm_config_cache||join(homedir(),'.npm'),'_cacache/content-v2/sha512',
    hash.slice(0,2),hash.slice(2,4),hash.slice(4))
  if(!existsSync(cache))return
  const bytes=readFileSync(cache)
  if(createHash('sha512').update(bytes).digest('hex')!==hash)throw Error('Invalid Three.js archive')
  return execFileSync('tar',['-xOzf','-','package/build/three.cjs'],{input:bytes,maxBuffer:2*1024*1024})
}

function referenceSource(js){
  if(!js)return 'const makeReference=()=>null'
  if(digest(js)!=='17d109a59109c73e7c1102e8387f12709baeb76fd0f8631a7bf27494442e8eda')
    throw Error('Expected three@0.164.1 build/three.cjs')
  const comic=bundleModules(['examples/characters/monkey-v3/comic.js'],[],{
    load:file=>root(file).replace("import * as T from 'three'",'')
  })
  return 'function makeReference(canvas,meshes){\nconst T={}\n;(function(exports){\n'+js+
    '\n})(T)\n'+comic+'\nreturn createReference(canvas,T,makeInker,meshes)\n}'
}

// Read the stock ABI 1 mesh table at build time only. The packed geometry
// includes the procedural training gloves, not just the two source meshes.
function unpackMesh(d,bytes){
  const memory=new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.memory.buffer
  const table=Buffer.from(memory,8192,d.meshBytes)
  if(d.abi!==1||digest(table)!==d.meshSha256)throw Error('Invalid Gym mesh')
  const groups=new Map(),local=[]
  for(let i=0;i<d.vertices;i++){
    const p=16+i*28,slot=misaSlots[table.readUInt16LE(p+24)],tone=table.readUInt16LE(p+26)
    const id=slot*256+tone
    if(!groups.has(id))groups.set(id,{slot,tone,positions:[],normals:[],indices:[]})
    const g=groups.get(id)
    local.push({g,index:g.positions.length/3})
    for(let k=0;k<3;k++){
      g.positions.push(table.readFloatLE(p+k*4))
      g.normals.push(table.readFloatLE(p+12+k*4))
    }
  }
  for(let i=0;i<d.faces*3;i++){
    const {g,index}=local[table.readUInt16LE(table.readUInt32LE(8)+2*i)]
    g.indices.push(index)
  }
  return [...groups.values()]
}

export function editorHTML({cpuOnly=false}={}){
  const three=cpuOnly?null:localThree()
  const lo=gymAssets(),hi=gymAssets(undefined,2),assets={},meshes={}
  for(const {files,meta} of [lo,hi]){
    for(const [id,bytes] of Object.entries(files)){
      const hash=meta.files[id].sha256
      assets[hash]??=bytes.toString('base64')
    }
  }
  if(three)for(const d of lo.meta.cast)meshes[d.id]=unpackMesh(d,lo.files[d.id])
  const marks={
    taichi:JSON.parse(read('../characters/misa-taichi/tracks.json')).map(t=>({row:t.start*t.fps,id:t.name})),
    boxing:[{row:18,id:'右拳'},{row:54,id:'左拳'}],
    jog:[0,24,50,74,100,124].map((row,i)=>({row,id:i%2?'左脚':'右脚'})),
    rope:[{row:0,id:'腾空'},{row:10,id:'落地'}]
  }
  const data=JSON.stringify({profiles:[lo.meta,hi.meta],assets,meshes,marks}).replaceAll('<','\\u003c')
  const license=[root('LICENSE'),read('../characters/misa-taichi/ASSETS.md'),read('../characters/THREE-LICENSE.txt')]
  const code=['"use strict"','/*'+license.join('\n')+'*/',gymEngine(undefined,files),
    referenceSource(three),'startEditor('+data+')'].join('\n')
  new Script(code)
  if(/<\/script/i.test(code))throw Error('Unsafe inline script')
  return read('index.html.in').replace('<!-- MARK -->',()=>root('assets/brand/mark.svg'))
    .replace('/* STYLE */',()=>read('style.css')).replace('// EDITOR',()=>code)
}

const entryURL=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(import.meta.main??(entryURL&&(entryURL===import.meta.url||import.meta.resolve(entryURL)===import.meta.url))){
  const out=process.argv[2]
  if(!out||process.argv.length>4||process.argv[3]&&process.argv[3]!=='--cpu-only')
    throw Error('Usage: node examples/scene-editor/build.mjs NEW.html [--cpu-only]')
  const page=editorHTML({cpuOnly:!!process.argv[3]})
  writeFileSync(out,page,{flag:'wx'})
  console.log(out,page.includes('function makeReference(')?'CPU + Three.js r164':'CPU only')
}
