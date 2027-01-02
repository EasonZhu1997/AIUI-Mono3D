// Build a fixed-mode or counterbalanced AIX test of per-frame rendering.
// Reuse the public asset builders and the pinned Canvas Boost implementation.
import {identity,prefix} from './rg-identity.mjs'
import {bundleModules} from './bundle.mjs'
import {execFileSync} from 'node:child_process'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {motions} from '../examples/characters/misa-4062/render.mjs'

const [dir,subject,mode,...extra]=process.argv.slice(2)
const horse=subject==='Horse'
const previous=extra[0]==='--identity-from'&&extra[1]?.trim()?extra[1]:null
if(!dir?.trim()||extra.length!==(previous?2:0)||!['Horse','Jog','Open'].includes(subject)||
   !['native','direct','buffered','cycle'].includes(mode))
  throw Error('node tools/rg-realtime.mjs <new directory> Horse|Jog|Open native|direct|buffered|cycle [--identity-from <existing RG project>]')

const tool=horse?'showcase.mjs':'dynamic.mjs'
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8').replaceAll('\r\n','\n')
const license=read('LICENSE')+'\nAIUI Canvas Boost 0.4.0\n'+read('vendor/canvas-boost/LICENSE')
const files=['lib/host-capabilities.js','lib/canvas-boost-host.js','vendor/canvas-boost/canvas-boost.js']
if(horse)files.push('lib/matrix.js','lib/mono3d.js','examples/horse.js')
const code=bundleModules(files)
let start=0
for(const [name,n] of motions){
  if(name===subject)break
  start+=n
}
const clip=motions.find(([name])=>name===subject)
const assets=horse
  ? "import scene from '../../assets/scene.wasm'\nimport kernel from '../../assets/mono3d.wasm'"
  : "import model from '../../assets/model.wasm'\nimport kernel from '../../assets/live.wasm'"

const setup=horse?`
      const asset=await WebAssembly.instantiate(await scene.arrayBuffer(),{})
      if(this.dead)return
      const room=await preparePasture((asset.instance||asset).exports,await kernel.arrayBuffer())
      const camera=transform(),[distance,offset,pitch,yaw]=stations[0]
      const x=0,y=0,w=480,h=352
      const rgba=room.renderer.pixels
      function reset(){}
      function render(ms){
        const t=ms/1000
        room.frame(camera,[distance,offset,pitch,yaw+.24*Math.sin(t*Math.PI/2)],t,1)
      }`:`
      const [n,x,y,w,h]=${JSON.stringify(clip.slice(1))}
      const memory=new WebAssembly.Memory({initial:42,maximum:42})
      const mod=await WebAssembly.instantiate(await kernel.arrayBuffer(),{env:{memory}})
      const wasm=(mod.instance||mod).exports
      if(this.dead)return
      const bytes=await model.arrayBuffer()
      if(this.dead)return
      if(bytes.byteLength!==971616)throw Error('Invalid rig size')
      new Uint8Array(memory.buffer,4096,971600).set(new Uint8Array(bytes,16))
      wasm.begin()
      const rgba=new Uint8Array(memory.buffer,2000000,w*h*4)
      let last=-1
      function reset(){last=-1}
      function render(ms){
        last=Math.max(last+1,Math.round(ms*.06))
        const size=wasm.render(${start}+last%n,x,y,w,h)
        wasm.expand(size,w*h)
      }`

const name='RG '+subject+' '+mode
const original=previous&&identity(previous,name)
const page=read('examples/rg-realtime.ink.in')
  .replace('// ASSETS',()=>assets)
  .replace('// ENGINE',()=>'/*\n'+license+'*/\n'+code)
  .replace('// SETUP',()=>setup)
  .replace("'MODE'",JSON.stringify(mode))
  .replaceAll('SUBJECT',subject)
  .replace('ORDER',horse?'012210':'012210120021201102')
  .replace('PERIOD',horse?'12000':'6000')
execFileSync(process.execPath,[fileURLToPath(new URL(tool,import.meta.url)),dir,'zh'])
// The dynamic builder already pins its fresh identity. Verify before
// replacing it with the caller's retained RG identity, never a stale ID.
if(!horse){
  const fresh=JSON.parse(readFileSync(join(dir,'agent.json'))).id
  if(prefix+readFileSync(join(dir,'.aix/agent-id'),'utf8').trim()!==fresh)throw Error('Dynamic identity mismatch')
}
const write=(file,data)=>writeFileSync(join(dir,file),data)
write('pages/index/index.ink',page)
write('LICENSE',license)
for(const [file,key] of [['agent.json','name'],['app.json','agentName']]){
  const config=JSON.parse(readFileSync(join(dir,file),'utf8'))
  config[key]=name
  if(original&&file==='agent.json')config.id=original
  write(file,JSON.stringify(config))
}
// The CLI reads the bare ID from this file independently of agent.json.
const id=identity(dir,name)
mkdirSync(join(dir,'.aix'),{recursive:true})
if(horse)writeFileSync(join(dir,'.aix/agent-id'),id.slice(prefix.length)+'\n',{flag:'wx'})
else if(original)write('.aix/agent-id',id.slice(prefix.length)+'\n')
