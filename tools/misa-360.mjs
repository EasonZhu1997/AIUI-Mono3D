// Create an isolated single-character project. No developer credentials or network required.
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
const eye=process.argv[2]==='--eye-v3'
const title=eye?'Misa eye-v3':'Misa 360'
const [target,lang='zh',...extra]=process.argv.slice(eye?3:2)
const translations={
  zh:['挥手 踏步 向前点地 交替提膝 后勾腿 开合步 慢跑 放松踏步','滑动换角度 · 轻点切换自动旋转','模型加载失败'],
  en:['Hello March Target Knee Curl Open Jog Easy','Swipe to turn · Tap for auto orbit','Unable to load Misa'],
  ja:['手振り 足踏み つま先タッチ 膝上げ かかと上げ 開閉ステップ ジョギング 足踏み','スワイプで回転 · タップで自動回転の切替','読み込みに失敗しました'],
  fr:['Salut Marche Cible Genou Talon Ouverture Course Retour','Glisser pour pivoter · Toucher pour tourner','Chargement impossible']
}
if(!target?.trim()||!Object.hasOwn(translations,lang)||extra.length)throw Error('node tools/misa-360.mjs [--eye-v3] <new directory> [zh|en|ja|fr]')
const read=f=>readFileSync(new URL('../'+f,import.meta.url))
const text=f=>read(f).toString('utf8').replaceAll('\r\n','\n')
const base='examples/characters/misa-360/'
const license=text('LICENSE')+'\nAIUI Canvas Boost\n'+text('vendor/canvas-boost/LICENSE')
const src=['vendor/canvas-boost/canvas-boost.js','lib/showcase.js',base+'misa.js'].map(text).join('\n')
  .replace(/^import .*$/gm,'').replace(/^export /gm,'')
const [titles,hint,error]=translations[lang]
const page=text(base+'index.ink.in').replaceAll('__TITLE__',title).replace('// ENGINE',()=> '/*\n'+license+'*/\n'+src)
  .replace('/* LOCALE */null',JSON.stringify({names:titles.split(' '),hint,error}))
const wasm=read(eye?'examples/characters/misa-eye-v3/misa-eye-v3.wasm':base+'misa360.wasm')
if(!WebAssembly.validate(wasm))throw Error('Invalid Misa 360 kernel')
mkdirSync(target)
for(const dir of ['assets','pages/index'])mkdirSync(join(target,dir),{recursive:true})
const save=(file,data)=>writeFileSync(join(target,file),data,{flag:'wx'})
const name=title+' '+lang.toUpperCase(),version='0.15.0'
save('LICENSE',license)
save('assets/misa360.wasm',wasm)
save('pages/index/index.ink',page)
save('agent.json',JSON.stringify({id:'develop.rokid.agent.'+randomUUID(),name,version}))
save('app.json',JSON.stringify({pages:['pages/index/index'],agentName:name,nativeVersion:version,engine:'>=0.20.0'}))
