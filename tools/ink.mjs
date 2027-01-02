import {parseArgs} from 'node:util'
import {readFileSync} from 'node:fs'
import {buildInkProject} from './ink-project.mjs'

const flag={type:'boolean'},value={type:'string'}
const {values,positionals:[dest,key,...extra]}=parseArgs({allowPositionals:true,options:{
  descriptor:value,stage:flag,renderer:value,light:value,host:value,lang:value,actions:value,model:value,glb:value,hurdle:flag,'local-gym':value,forms:flag,
  'native-contact':flag,spatial:flag,orbit:flag,paused:flag,bench:flag,pack:flag,'strict-green':flag,'exact-light':flag,'no-native':flag
}})
if(!dest?.trim()||extra.length)
  throw Error('node tools/ink.mjs NEW_DIRECTORY [eye|360|gym|taichi|geometry|dynamic|model] [--renderer=auto|native|wasm] [--lang=zh|en|ja|fr]')
const scene=key||'eye',lang=values.lang??'zh'
const layers=values.hurdle?(await import('../examples/stage-lab/hurdle.js')).hurdle().map(mesh=>({mesh})):undefined
const glb=values.glb&&readFileSync(values.glb)
const local=values['local-gym']
if(local||glb)console.warn('Local review only. Do not redistribute imported assets.')
const descriptor=values.descriptor===undefined?undefined:JSON.parse(readFileSync(values.descriptor))
const result=await buildInkProject(dest,{scene,descriptor,pack:values.pack,stage:values.stage,lang,local,glb,layers,forms:!!values.forms,model:values.model,renderer:values.renderer,
  ink:values.host??'0.22.0',available:!values['no-native'],strictGreen:values['strict-green'],
  exactLight:values['exact-light'],actions:values.actions?.split(','),light:values.light??'original',
  nativeContact:!!values['native-contact'],orbit:!!values.orbit,spatial:!!values.spatial,paused:!!values.paused,bench:!!values.bench})
console.log(JSON.stringify(result))
