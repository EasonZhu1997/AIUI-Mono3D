// Only the opt-in display example includes Canvas Boost. The camera is scripted.
import {bundleModules} from './bundle.mjs'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {join} from 'node:path'

const demoArgs=process.argv.slice(2)
if(await (await import('./demo-route.mjs')).routeDemo('showcase',demoArgs))process.exit(0)
const locales={
  zh:{loading:'载入场景',failed:'载入失败',names:['四环','马匹 · 全身','马匹 · 肩侧','马匹 · 头部'],buffered:'双缓冲',direct:'直接提交',fallback:'直接提交 · 回退',hint:'滑动切换镜头　·　轻点对比提交方式'},
  en:{loading:'Loading scene',failed:'Load failed',names:['Rings','Horse · Body','Horse · Shoulder','Horse · Head'],buffered:'Buffered',direct:'Direct',fallback:'Direct · Fallback',hint:'Swipe for view   ·   Tap to compare modes'},
  fr:{loading:'Chargement',failed:'Échec du chargement',names:['Anneaux','Cheval · Ensemble','Cheval · Épaule','Cheval · Tête'],buffered:'Double tampon',direct:'Direct',fallback:'Direct · Secours',hint:'Balayez pour changer de vue · Touchez pour comparer'},
  ja:{loading:'読み込み中',failed:'読み込み失敗',names:['四重リング','馬 · 全身','馬 · 肩','馬 · 頭部'],buffered:'ダブルバッファ',direct:'直接描画',fallback:'直接描画に切替',hint:'スワイプで視点変更　·　タップで方式比較'}
}
const [dir,lang,...extra]=demoArgs
if(!dir?.trim()||extra.length||(lang!==undefined&&!Object.hasOwn(locales,lang)))
  throw Error('node tools/showcase.mjs <new directory> [zh|en|ja|fr]')
const read=p=>readFileSync(new URL('../'+p,import.meta.url))
const text=p=>read(p).toString('utf8').replaceAll('\r\n','\n')
const files=['lib/matrix.js','lib/mono3d.js','examples/horse.js',
             'lib/tubes.js','examples/orbit.js','examples/tubes.js',
             'lib/host-capabilities.js','lib/canvas-boost-host.js','vendor/canvas-boost/canvas-boost.js','lib/showcase.js']
const engine=bundleModules([...files,'lib/ink-gate.js'])
const license=text('LICENSE')+'\nAIUI Canvas Boost 0.4.0\n'+text('vendor/canvas-boost/LICENSE')
const page=text('examples/showcase.ink.in').replace('// ENGINE',()=>'/*\n'+license+'*/\n'+engine)
const scene=Buffer.from(text('demo.html').match(/const scene=.*?bytes\('([A-Za-z0-9+/=]+)'\)/)[1],'base64')
if(!WebAssembly.validate(scene))throw Error('invalid horse scene')
function build(target,key){
  mkdirSync(target)
  const write=(name,bytes)=>writeFileSync(join(target,name),bytes,{flag:'wx'})
  for(const p of ['assets','pages/index'])mkdirSync(join(target,p),{recursive:true})
  const name='Mono3D Showcase '+key.toUpperCase(),version='0.1.0'
  write('assets/scene.wasm',scene)
  write('assets/mono3d.wasm',read('assets/mono3d.wasm'))
  write('LICENSE',license)
  write('pages/index/index.ink',page.replace('/* LOCALE */null',JSON.stringify(locales[key])))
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
