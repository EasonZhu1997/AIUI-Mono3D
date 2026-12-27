// Create an isolated single-character project. No developer credentials or network required.
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {bundleModules} from './bundle.mjs'
const eye=process.argv[2]==='--eye-v3'
const title=eye?'Misa eye-v3':'Misa 360'
const [target,lang='zh',profile='stock',...extra]=process.argv.slice(eye?3:2)
const buffered=profile==='buffered'
const timed=eye&&['timed','adaptive','performance'].includes(profile)
const direct=timed||eye&&['r2','r2-zoom','b'].includes(profile)
const compare=profile==='r2-zoom'||profile==='b'
const translations=JSON.parse(readFileSync(new URL('../examples/characters/misa-360/ui.json',import.meta.url)))
if(!target?.trim()||!Object.hasOwn(translations,lang)||extra.length||
    (!direct&&!buffered&&!['stock','reuse'].includes(profile)))
  throw Error('node tools/misa-360.mjs [--eye-v3] <new directory> [zh|en|ja|fr] [stock|reuse|buffered|eye-v3 only: r2|r2-zoom|b|timed|adaptive|performance]')
const read=f=>readFileSync(new URL('../'+f,import.meta.url))
const text=f=>read(f).toString('utf8').replaceAll('\r\n','\n')
const base='examples/characters/misa-360/'
const license=text('LICENSE')+'\nAIUI Canvas Boost\n'+text('vendor/canvas-boost/LICENSE')
const modules=timed?['lib/host-capabilities.js','lib/pacing.js','lib/raster-cache.js','lib/playback-metrics.js','lib/playback-power.js','lib/playback.js','lib/rigid-blend.js',
  base+'misa.js',base+'direct.js','examples/characters/misa-eye-v3/playback.js']:direct?['lib/host-capabilities.js','lib/rg-direct.js',base+'misa.js',base+'direct.js']:
  ['lib/host-capabilities.js','lib/canvas-boost-host.js','vendor/canvas-boost/canvas-boost.js','lib/showcase.js',base+'misa.js']
const src=bundleModules(modules)
const cadence=profile==='performance'?'hz:40,performance:true,sustainedLoad:true,reuse:{limit:8388608,adaptive:true}':
  profile==='adaptive'?'hz:40,adaptive:true,reuse:true':'hz:44'
const page=text(timed?'examples/characters/misa-eye-v3/timed.ink.in':base+'index.ink.in').replaceAll('__TITLE__',title).replace('// ENGINE',()=> '/*\n'+license+'*/\n'+src)
  .replace('/* CADENCE */hz:44',cadence)
  .replace('/* LOCALE */null',JSON.stringify(translations[lang]))
  .replace('__ACTOR__',direct?'DirectMisa':'Misa360')
  .replace('/* OPTIONS */{}',JSON.stringify({reuse:profile==='reuse',sharedUpload:buffered}))
  .replace('__LOOP__',direct?'createDirectShowcase':'createShowcase')
  .replace('__TURN__',String(!compare)).replace('__ZOOM__',compare?'1.025':'.95')
  .replace('__BUFFERED__',String(buffered))
const variant=direct?(profile==='b'?'b':'r2'):'misa-eye-v3'
const wasm=read(eye?'examples/characters/misa-eye-v3/'+variant+'.wasm':base+(buffered?'speed.wasm':'misa360.wasm'))
if(!WebAssembly.validate(wasm))throw Error('Invalid Misa 360 kernel')
mkdirSync(target)
for(const dir of ['assets','pages/index'])mkdirSync(join(target,dir),{recursive:true})
const save=(file,data)=>writeFileSync(join(target,file),data,{flag:'wx'})
const name=title+' '+lang.toUpperCase()+(profile==='stock'?'':' '+profile)
const {version}=JSON.parse(read('package.json'))
save('AGENTS.md',title+' '+version+' · '+profile+'\n\nKeep the generated page, license and Wasm together. Run aix check before packing.\n')
save('LICENSE',license)
save('assets/icon.png',read('assets/brand/mark-128.png'))
save('assets/misa360.wasm',wasm)
save('pages/index/index.ink',page)
const uuid=randomUUID()
mkdirSync(join(target,'.aix'))
save('.aix/agent-id',uuid+'\n')
save('agent.json',JSON.stringify({id:'develop.rokid.agent.'+uuid,name,version}))
save('app.json',JSON.stringify({pages:['pages/index/index'],agentName:name,nativeVersion:version,engine:'>=0.20.0'}))
