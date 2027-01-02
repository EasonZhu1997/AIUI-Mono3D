import {stagePage,browserInput} from './quality-input.mjs'
// Node 22/24. With a language, build a single AIX source tree.
// Without it, build all four. The fixed-view demo also includes an offline HTML.
import {bundleModules} from './bundle.mjs'
import {readFileSync as read,writeFileSync as write,mkdirSync as mkdir} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {join,resolve} from 'node:path'
import {motions} from '../examples/characters/misa-4062/render.mjs'

const replay=process.argv[2]==='--trajectory'
const spatial=replay||process.argv[2]==='--spatial'
const demoArgs=process.argv.slice(spatial?3:2)
if(await (await import('./demo-route.mjs')).routeDemo(replay?'trajectory':spatial?'spatial':'dynamic',demoArgs))process.exit(0)
const [dir,lang,...extra]=demoArgs,langs=['zh','en','ja','fr']
if(!dir?.trim()||extra.length||(lang!==undefined&&!langs.includes(lang)))
  throw Error('node tools/dynamic.mjs [--spatial|--trajectory] <new directory> [zh|en|ja|fr]')
const dest=resolve(dir)
const file=path=>read(new URL('../'+path,import.meta.url))
const text=path=>file(path).toString('utf8').replaceAll('\r\n','\n')
const license=text('LICENSE')
const kernel=file('examples/dynamic/live.wasm')
const raw=file('examples/characters/misa-4062/poses.bin')
if(raw.length!==971600)throw Error('Misa mesh + pose data')
// Single non-executable custom section named RIG. No frame stream.
const n=raw.length+4
const model=Buffer.concat([Buffer.from([0,97,115,109,1,0,0,0,0,128|(n&127),128|((n>>7)&127),n>>>14,3,82,73,71]),raw])
if(!WebAssembly.validate(model)||!WebAssembly.validate(kernel))throw Error('invalid Wasm assets')
let start=0
const clips=motions.map(([id,count,x,y,width,height])=>{
  const c={id,start,count,x,y,width,height,maxBytes:(width+4)*height}
  start+=count
  return c
})
const modules=['lib/host-capabilities.js','lib/pose-cache.js','lib/transition.js','lib/playback-jobs.js','lib/dynamic.js',
               'examples/motion/labels.js','examples/dynamic/player.js']
if(spatial)modules.push('lib/mono3d.js','lib/spatial.js','lib/orientation.js',replay?'examples/dynamic/trajectory.js':'examples/dynamic/tracking.js')
const engine=bundleModules([...modules,'lib/ink-gate.js'],spatial?[]:['lib/spatial.js#createSpatialLayer'])
const code='/*\n'+license.trim()+'\n*/\nconst scene='+JSON.stringify({name:'Misa',clips})+'\n'+engine
const page=stagePage(text('examples/dynamic/index.ink.in'),'dynamic').replace('// ENGINE',()=>code)
  .replace('/* TRACKING */null',replay?
    "trajectory('LANGUAGE',s=>this.setData({brand:'Misa  ·  '+s}),clock)":spatial?
    "tracking('LANGUAGE',s=>this.setData({brand:'Misa  ·  '+s}))":'null')
function build(target,locale){
  mkdir(target)
  for(const p of ['assets','pages/index'])mkdir(join(target,p),{recursive:true})
  write(join(target,'assets/model.wasm'),model)
  write(join(target,'assets/live.wasm'),kernel)
  write(join(target,'LICENSE'),license)
  write(join(target,'pages/index/index.ink'),page.replaceAll("'LANGUAGE'","'"+locale+"'"))
  const name=(replay?'Misa Replay ':spatial?'Misa 3DoF ':'Misa Live ')+locale.toUpperCase(),version=spatial?'0.4.0':'0.3.1'
  const id=randomUUID()
  mkdir(join(target,'.aix'))
  write(join(target,'.aix/agent-id'),id+'\n')
  write(join(target,'agent.json'),JSON.stringify({id:'develop.rokid.agent.'+id,name,version}))
  write(join(target,'app.json'),JSON.stringify({pages:['pages/index/index'],agentName:name,nativeVersion:version,engine:'>=0.20.0'}))
}
if(lang)build(dest,lang)
else{
  mkdir(dest)
  for(const locale of langs)build(join(dest,locale),locale)
  if(!spatial){
    const html=text('examples/dynamic/preview.html.in').replace('// ENGINE',()=>code+browserInput())
      .replace('__MODEL__',model.toString('base64')).replace('__KERNEL__',kernel.toString('base64'))
    write(join(dest,'Mono3D-Misa-Live.html'),html)
  }
  write(join(dest,'LICENSE'),license)
}
