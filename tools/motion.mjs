// Node.js only. Build an offline browser demo and four standalone Ink projects.
import {bundleModules} from './bundle.mjs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { parseArgs } from 'node:util'
import { bakeRows } from '../lib/rows.js'
import { actor, width, height, greens } from '../examples/motion/space.js'
import { misa } from '../examples/characters/misa-4062/render.mjs'

const demoArgs=process.argv.slice(2)
if(await (await import('./demo-route.mjs')).routeDemo('motion',demoArgs))process.exit(0)
const read=path=>readFile(new URL('../'+path,import.meta.url))
const source=async path=>(await read(path)).toString('utf8').replaceAll('\r\n','\n')
const {values,positionals}=parseArgs({args:demoArgs,options:{space:{type:'boolean'}},allowPositionals:true})
if(positionals.length!==1||!positionals[0].trim())throw Error('node tools/motion.mjs <new-directory> [--space]')
const dest=resolve(positionals[0])
const license=await source('LICENSE')
const example='examples/motion/'
const modules=['lib/host-capabilities.js','lib/transition.js','lib/rows.js',example+'labels.js',example+'player.js']
const bundle=bundleModules([...modules,'lib/ink-gate.js'])
const code='/*\n'+license.trim()+'\n*/\n'+bundle
const kernel=await read('assets/rows.wasm')
const scene={name:values.space?'Space':'Misa',first:values.space?0:6,clips:[]}
const model=values.space?{palette:greens(),clips:['Hello','Jog','Open'].map((id,i)=>{
  const count=[108,60,96][i]
  return {id,count,width,height,x:112,y:36,draw:k=>actor(i,k/count)}
})}:await misa()
scene.palette=Array.from(model.palette)
const assets=[]
function difference(a,b){
  let sum=0
  for(let i=0;i<a.length;i++)sum+=Math.abs(a[i]-b[i])
  return sum
}
// Non-executable custom section, padded so that offsets are u32 aligned.
// Its body contains the name, an offset table, and independent row frames.
function wrap(clip){
  const size=clip.data.length+clip.offsets.length*4+4
  if(size>=2**28)throw Error('clip too large')
  const header=Buffer.from([0,97,115,109,1,0,0,0,0,1,0,0,128|(size&127),
    128|((size>>>7)&127),128|((size>>>14)&127),size>>>21,3,82,79,87])
  const table=Buffer.alloc(clip.offsets.length*4)
  clip.offsets.forEach((o,i)=>table.writeUInt32LE(o+table.length,i*4))
  const file=Buffer.concat([header,table,clip.data])
  if(!WebAssembly.validate(file))throw Error('bad row asset')
  return {file,offset:header.length}
}
for(const {id,count,x,y,width:w,height:h,draw} of model.clips){
  let first,prev
  const change=[]
  const rows=bakeRows(w,h,count,index=>{
    const frame=draw(index)
    if(!index)first=frame
    else change[index]=difference(prev,frame)
    prev=frame
    return frame
  })
  change[0]=difference(prev,first)
  const threshold=change.slice().sort((a,b)=>a-b)[Math.floor(count*.34)]
  const quiet=change.map(x=>x<=threshold?'1':'0').join('')
  const {file,offset}=wrap(rows)
  scene.clips.push({id,x,y,width:w,height:h,count,quiet,offset,bytes:file.length-offset})
  assets.push(file)
}
const html=(await source(example+'preview.html.in')).replace('// ENGINE',()=>code)
  .replace('/* DATA */',()=>JSON.stringify({...scene,wasm:kernel.toString('base64'),data:assets.map(a=>a.toString('base64'))}))
const imports=scene.clips.map(({id},i)=>"import clip"+i+" from '../../assets/"+id+".wasm'").join('\n')
const names=scene.clips.map((c,i)=>'clip'+i).join(',')
const setup="import kernel from '../../assets/rows.wasm'\n"+imports+'\nconst clips=['+names+']\nconst scene='+JSON.stringify(scene)
const ink=(await source(example+'page.ink.in')).replace('// ASSETS',()=>setup).replace('// ENGINE',()=>code)
await mkdir(dest)
await writeFile(join(dest,'LICENSE'),license)
await writeFile(join(dest,'Mono3D-'+scene.name+'.html'),html)
for(const lang of ['zh','en','ja','fr']){
  const folder=join(dest,lang)
  await mkdir(join(folder,'pages','index'),{recursive:true})
  await mkdir(join(folder,'assets'))
  const put=(p,d)=>writeFile(join(folder,p),d)
  const name='Mono3D '+scene.name+' '+lang.toUpperCase()
  const id=randomUUID()
  await mkdir(join(folder,'.aix'))
  await put('.aix/agent-id',id+'\n')
  await put('agent.json',JSON.stringify({id:'develop.rokid.agent.'+id,name,version:'0.1.0'}))
  await put('app.json',JSON.stringify({pages:['pages/index/index'],agentName:name,nativeVersion:'0.1.0',engine:'>=0.20.0'}))
  await put('pages/index/index.ink',ink.replace("'LANGUAGE'","'"+lang+"'"))
  await put('LICENSE',license)
  await put('assets/rows.wasm',kernel)
  for(const [i,clip] of scene.clips.entries())await put('assets/'+clip.id+'.wasm',assets[i])
}
console.log('Built',scene.name,scene.clips.length,'motions in',dest)
