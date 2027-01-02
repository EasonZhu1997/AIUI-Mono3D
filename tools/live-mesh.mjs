// Generate a standalone Ink project using the checked-in, measured mesh.
import {bundleModules} from './bundle.mjs'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {join} from 'node:path'

const demoArgs=process.argv.slice(2)
if(await (await import('./demo-route.mjs')).routeDemo('live',demoArgs))process.exit(0)
const locales={
  zh:{moves:['肩部绕环','轻转躯干','扶稳提踵'],cues:['双肩慢慢向后绕圈','双脚踩稳，轻轻转动上身','扶稳固定栏杆，缓慢抬起脚跟'],loading:'正在载入',error:'载入失败',complete:'热身完成',replay:'轻点再练一次'},
  en:{moves:['Shoulder rolls','Torso turns','Heel raises'],cues:['Roll your shoulders slowly backward','Keep your feet still and turn gently','Hold a fixed rail and lift your heels slowly'],loading:'Loading',error:'Unable to load',complete:'Warm-up complete',replay:'Tap to repeat'},
  fr:{moves:['Cercles d’épaules','Rotation du buste','Montée sur pointes'],cues:['Roulez les épaules lentement vers l’arrière','Pieds au sol, tournez doucement le buste','Tenez la barre et levez lentement les talons'],loading:'Chargement',error:'Échec du chargement',complete:'Échauffement terminé',replay:'Touchez pour recommencer'},
  ja:{moves:['肩回し','上体ひねり','かかと上げ'],cues:['両肩をゆっくり後ろに回す','足を動かさずに上体を軽くひねる','手すりを持ってゆっくりかかとを上げる'],loading:'読み込み中',error:'読み込み失敗',complete:'ウォームアップ完了',replay:'タップでもう一度'}
}
const [dir,lang,...extra]=demoArgs
if(!dir?.trim()||extra.length||(lang!==undefined&&!Object.hasOwn(locales,lang)))
  throw Error('node tools/live-mesh.mjs <new directory> [zh|en|ja|fr]')

const read=file=>readFileSync(new URL('../'+file,import.meta.url))
const text=file=>read(file).toString('utf8').replaceAll('\r\n','\n')
const here='examples/characters/misa-live/'
const bytes=read(here+'misa.wasm')
if(!WebAssembly.validate(bytes))throw Error('Invalid Misa kernel')
const license=text('LICENSE')+'\nAIUI Canvas Boost 0.4.0\n'+text('vendor/canvas-boost/LICENSE')
const modules=['lib/matrix.js','lib/orientation.js','examples/dynamic/tracking.js',
  'lib/host-capabilities.js','lib/canvas-boost-host.js','vendor/canvas-boost/canvas-boost.js','lib/showcase.js',here+'misa-motion.js',here+'misa.js']
const engine=bundleModules([...modules,'lib/ink-gate.js'])
const page=text(here+'index.ink.in').replace('// ENGINE',()=>'/*\n'+license+'*/\n'+engine)

function build(target,language){
  mkdirSync(target)
  for(const p of ['assets','pages/index'])mkdirSync(join(target,p),{recursive:true})
  const write=(name,data)=>writeFileSync(join(target,name),data,{flag:'wx'})
  const name='Misa Live Mesh '+language.toUpperCase(),version='0.1.0'
  write('LICENSE',license)
  write('assets/misa.wasm',bytes)
  write('pages/index/index.ink',page.replace('/* LOCALE */null',JSON.stringify({language,...locales[language]})))
  const id=randomUUID()
  mkdirSync(join(target,'.aix'))
  write('.aix/agent-id',id+'\n')
  write('agent.json',JSON.stringify({id:'develop.rokid.agent.'+id,name,version}))
  write('app.json',JSON.stringify({pages:['pages/index/index'],agentName:name,nativeVersion:version,engine:'>=0.20.0'}))
}
if(lang)build(dir,lang)
else{
  mkdirSync(dir)
  for(const key of Object.keys(locales))build(join(dir,key),key)
}
