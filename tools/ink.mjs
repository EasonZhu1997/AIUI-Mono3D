import {parseArgs} from 'node:util'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {buildInkProject} from './ink-project.mjs'

// npm demo shortcuts keep explicit historical profiles, HTML and diagnostic
// options intact. Bare AIUI builds follow the same policy as build:ink.
const args=process.argv.slice(2)
const preset=args[0]?.startsWith('--scene=')?args.shift().slice(8):null
const positional=args.filter(a=>!a.startsWith('--'))
const legacy=preset&&(positional.length>2||args.some(a=>
  /^--(retained|html|trace|smooth-turn|turn-kernel|stock-kernel|duty-limit|turn-hz|angle-step|no-half-rows|span-light|turn-threshold-ms)(=|$)/.test(a)))
if(legacy){
  const character=['eye','360'].includes(preset)
  const builder=character?'misa-360':preset
  execFileSync(process.execPath,[fileURLToPath(new URL(builder+'.mjs',import.meta.url)),
    ...preset==='eye'?['--eye-v3']:[],...args],{stdio:'inherit',env:{...process.env,MONO3D_LOCAL_GYM:''}})
}else{
  const flag={type:'boolean'},value={type:'string'}
  const {values,positionals:[dest,key,...extra]}=parseArgs({args,allowPositionals:true,options:{
    renderer:value,light:value,host:value,lang:value,actions:value,model:value,glb:value,'local-gym':value,forms:flag,
    spatial:flag,orbit:flag,paused:flag,bench:flag,pack:flag,'strict-green':flag,'exact-light':flag,'no-native':flag
  }})
  if(!dest?.trim()||extra.length||preset&&key&&values.lang)
    throw Error('node tools/ink.mjs NEW_DIRECTORY [eye|360|gym|taichi|geometry|dynamic|model] [--renderer=auto|native|wasm] [--lang=zh|en|ja|fr]')
  const scene=preset||key||'eye',lang=values.lang??(preset?key:undefined)??'zh'
  const glb=values.glb&&readFileSync(values.glb)
  const local=values['local-gym']
  if(local||glb)console.warn('Local review only. Do not redistribute imported assets.')
  const result=await buildInkProject(dest,{scene,lang,local,glb,forms:!!values.forms,model:values.model,renderer:values.renderer,
    ink:values.host??'0.22.0',available:!values['no-native'],strictGreen:values['strict-green'],
    exactLight:values['exact-light'],actions:values.actions?.split(','),light:values.light??'original',
    orbit:!!values.orbit,spatial:!!values.spatial,paused:!!values.paused,bench:!!values.bench})
  if(values.pack){
    const {packInkProject}=await import('./ink-pack.mjs')
    result.package=packInkProject(dest,result.engine)
  }
  console.log(JSON.stringify(result))
}
