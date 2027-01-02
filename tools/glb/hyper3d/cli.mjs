import {parseArgs} from 'node:util'
import {writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {setTimeout as delay} from 'node:timers/promises'
import {cloud} from './api.mjs'
import {budgets,check,integer,Problem,readLocal} from './common.mjs'
import {sample} from './sample.mjs'

const help=`Mono3D · optional Hyper3D / Rodin developer tool (Node 22 or 24)
  npm ci --ignore-scripts --prefix tools/glb      # existing optional GLB dependencies
  npm run hyper3d -- sample surveyor.glb          # original offline MIT robot
  npm run hyper3d -- import surveyor.glb NEW_DIR [--preset prop|character|coach]
      [--allow-over] [--rest | --clip INDEX] [--renderer auto|native|wasm] [--host VERSION] [--pack]
  npm run hyper3d -- generate (--prompt TEXT | --image PNG_JPEG_WEBP ...) [--tier Gen-2.5-Low]
  npm run hyper3d -- polygen (--model FILE.glb | --asset UUID | --prompt TEXT | --image FILE ...) [--faces N]
  npm run hyper3d -- rig (--model FILE.glb | --asset UUID) [--animation human_000017]
  npm run hyper3d -- status --job PRIVATE.rodin-job.json
  npm run hyper3d -- download --job PRIVATE.rodin-job.json --out NEW_DIR [import options]
      [--timeout 300] [--file NAME.glb] [--cdn-host EXACT_HOST]

Offline by default. Cloud commands print a redacted plan. Real API calls need
--online, RODIN_API_KEY in the environment and --job outside Git. Uploads and
billable submissions ALSO require --confirm-charge. Submit once, then resume
with the same private job file. Never publish that file or signed links.

Local triangle targets (--preset): prop 300, character 750, coach 1200.
Rodin Raw GLB requests at least 500, default tier Gen-2.5-Extreme-Low.
PolyGen requires Full access (200–10000). No automatic decimation.
Rigging targets humans. Choose --rest for a static pose or --clip 0 to bake
one real action. Output includes mesh.bin, mesh.json, poster.png, preview.html
and aiui/. See docs/HYPER3D.md for downloads, limits, CLI and MCP.
`
const imports=['preset','allow-over','rest','clip']
const online=['online','job','timeout']
const submit=[...online,'confirm-charge','preset']
const flags={
  sample:[],import:[...imports,'renderer','host','no-native','pack'],
  generate:[...submit,'prompt','image','tier'],
  polygen:[...submit,'model','asset','prompt','image','faces'],
  rig:[...submit,'model','asset','animation'],
  status:online,download:[...online,...imports,'out','cdn-host','file']
}
async function builder(){
  try{return (await import('./build.mjs')).build}
  catch(e){
    if(e.code==='ERR_MODULE_NOT_FOUND')throw new Problem('Run npm ci --ignore-scripts --prefix tools/glb before importing')
    throw e
  }
}

export async function run(args,io={fetch:globalThis.fetch,sleep:delay,now:Date.now,readKey:()=>process.env.RODIN_API_KEY}){
  if(!args.length||args.includes('--help')||args.includes('-h'))return help
  const [command,...rest]=args
  check(Object.hasOwn(flags,command),'Unknown command. See --help')
  const options=Object.fromEntries(flags[command].map(k=>[k,{
    type:['online','confirm-charge','allow-over','rest','no-native','pack'].includes(k)?'boolean':'string',multiple:k==='image'
  }]))
  let parsed
  try{parsed=parseArgs({args:rest,options,allowPositionals:true,tokens:true})}
  catch{throw new Problem('Invalid flag or missing value. See --help')}
  const {values:o,positionals,tokens}=parsed
  const keys=tokens.filter(t=>t.kind==='option'&&t.name!=='image').map(t=>t.name)
  check(new Set(keys).size===keys.length,'Only --image may be repeated')
  check(positionals.length===(command==='sample'?1:command==='import'?2:0),'Unexpected arguments. See --help')
  const preset=o.preset??'prop'
  check(Object.hasOwn(budgets,preset),'Expected --preset prop, character or coach')
  check(!o.rest||o.clip===undefined,'Choose --rest or --clip')
  const settings={preset,budget:budgets[preset],allowOver:o['allow-over'],rest:o.rest,
    clip:o.clip===undefined?undefined:integer(o.clip,0,65535,'--clip')}
  if(command==='sample'){
    check(/\.glb$/i.test(positionals[0]),'Expected a new .glb file')
    const bytes=sample()
    writeFileSync(positionals[0],bytes,{flag:'wx'})
    return {source:'Mono3D Surveyor · original MIT sample',bytes:bytes.length}
  }
  if(command==='import'){
    const build=await builder()
    return build(readLocal(positionals[0]),positionals[1],{...settings,renderer:o.renderer,
      ink:o.host,available:!o['no-native'],pack:o.pack})
  }
  return cloud(command,o,settings,{...io,build:async(...args)=>(await builder())(...args)})
}

export function diagnostic(e){
  if(e instanceof Problem)return e.message
  if(e.code==='EEXIST')return 'Destination already exists. Use a new file or directory.'
  if(['ENOENT','EACCES','EPERM','ENOTDIR'].includes(e.code))return 'Check input, output parent and file permissions.'
  return 'Operation failed. Check the GLB, local setup and output path.'
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  // The GLB loader may echo arbitrary model metadata in warnings. Keep
  // its diagnostics off the JSON stream and redact them in the CLI only.
  const {log,warn,error}=console
  let warned=false
  console.log=console.warn=console.error=()=>{
    if(!warned)warn('A dependency reported a diagnostic. Details omitted to protect private data.')
    warned=true
  }
  try{
    const result=await run(process.argv.slice(2))
    log(typeof result==='string'?result:JSON.stringify(result,null,2))
  }catch(e){
    error(diagnostic(e))
    process.exitCode=1
  }finally{
    Object.assign(console,{log,warn,error})
  }
}
