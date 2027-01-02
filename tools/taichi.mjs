import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {bundleModules} from './bundle.mjs'
const base='examples/characters/misa-taichi/'
const read=f=>readFileSync(new URL('../'+f,import.meta.url))
const source=f=>read(f).toString().replaceAll('\r\n','\n')
const {version}=JSON.parse(read('package.json'))
const labels=JSON.parse(read(base+'ui.json'))
const demoArgs=process.argv.slice(2)
if(demoArgs[0]!=='--html'&&await (await import('./demo-route.mjs')).routeDemo('taichi',demoArgs))process.exit(0)
const html=demoArgs[0]==='--html'
const [target,locale,...extra]=demoArgs.slice(html?1:0)
const lang=locale??'zh'
if(!target?.trim()||!Object.hasOwn(labels,lang)||extra.length)
  throw Error('node tools/taichi.mjs [--html] <new path> [zh|en|ja|fr]')
const wasm=read(base+'taichi.wasm')
if(!WebAssembly.validate(wasm))throw Error('Invalid Tai Chi module')
const license=source('LICENSE')+'\n'+source(base+'ASSETS.md').split('\n\n松风')[0]+'\n'
if(html){
  const {offline}=await import('../examples/characters/misa-taichi/preview.mjs')
  writeFileSync(target,offline(locale),{flag:'wx'})
}else{
  const name='Misa Tai Chi '+lang.toUpperCase(),uuid=randomUUID()
  const engine='/*\n'+license+'*/\n'+bundleModules(['lib/ink-gate.js','lib/host-capabilities.js','lib/playback-jobs.js',
    'lib/rg-direct.js','lib/playback-checkpoint.js',base+'actor.js'])
  // Private to this release, locale and complete 24-form motion source.
  const profile='taichi-1.'+createHash('sha256').update(JSON.stringify([version,lang]))
    .update(source(base+'tracks.json')).update(wasm).digest('hex')
  const page=source(base+'index.ink.in').replace('// ENGINE',()=>engine)
    .replace('/* RESUME */null',JSON.stringify(profile))
    .replace('/* WASM_BYTES */0',String(wasm.length))
    .replace('/* LOCALE */null',()=>JSON.stringify(labels[lang]))
  mkdirSync(target)
  for(const dir of ['assets','pages/index','.aix'])mkdirSync(join(target,dir),{recursive:true})
  const save=(f,s)=>writeFileSync(join(target,f),s,{flag:'wx'})
  save('.aix/agent-id',uuid+'\n')
  save('agent.json',JSON.stringify({id:'develop.rokid.agent.'+uuid,name,version}))
  save('app.json',JSON.stringify({pages:['pages/index/index'],agentName:name,nativeVersion:version,engine:'>=0.20.0'}))
  save('AGENTS.md',name+' '+version+'\n\nKeep the page, license, icon and Wasm together. Run aix check before packing.\n')
  save('LICENSE',license)
  save('assets/icon.png',read('assets/brand/mark-128.png'))
  save('assets/taichi.wasm',wasm)
  save('pages/index/index.ink',page)
}
