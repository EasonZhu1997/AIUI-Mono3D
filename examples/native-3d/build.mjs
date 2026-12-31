// Native <box> / <model> comparison project. Needs AIUI >= 0.22 (engine pinned
// to that, so older hosts refuse to install it instead of showing empty boxes).
// Usage: node examples/native-3d/build.mjs <new directory> [zh|en]
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {pathToFileURL} from 'node:url'

export const locales={
  zh:{box:'原生立方体 <box>',model:'原生模型 <model> · Misa',hint:'滑动或点按切换'},
  en:{box:'Native cube <box>',model:'Native <model> · Misa',hint:'Swipe or tap to switch'}
}
const root=new URL('../../',import.meta.url)
const read=p=>readFileSync(new URL(p,root))
const prefix='develop.rokid.agent.'
export function projectFiles(lang,id=prefix+randomUUID()){
  if(!Object.hasOwn(locales,lang))throw Error('lang must be zh or en')
  const name='Mono3D Native3D '+lang.toUpperCase(),version='0.1.0'
  return {
    'assets/Misa.glb':read('examples/characters/misa-360/Misa.glb'),
    'LICENSE':read('LICENSE'),
    'pages/index/index.ink':read('examples/native-3d/native.ink.in').toString()
      .replace('/* LOCALE */null',()=>JSON.stringify(locales[lang])),
    // The packer reads the bare ID here, independently of agent.json.
    ...(id.startsWith(prefix)&&{'.aix/agent-id':id.slice(prefix.length)+'\n'}),
    'agent.json':JSON.stringify({id,name,version}),
    'app.json':JSON.stringify({pages:['pages/index/index'],agentName:name,nativeVersion:version,engine:'>=0.22.0'})
  }
}
export function build(dir,lang){
  mkdirSync(dir)
  for(const [path,bytes] of Object.entries(projectFiles(lang))){
    const full=join(dir,path)
    mkdirSync(join(full,'..'),{recursive:true})
    writeFileSync(full,bytes,{flag:'wx'})
  }
}
const entry=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(entry===import.meta.url){
  const [dir,lang='zh',...extra]=process.argv.slice(2)
  if(!dir?.trim()||extra.length)throw Error('node examples/native-3d/build.mjs <new directory> [zh|en]')
  build(dir,lang)
}
