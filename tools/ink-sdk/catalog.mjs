// Build every Ink project the repository generators can produce into <work dir>
// and write <work dir>/catalog.json. Writes nothing inside the repository and
// needs no AIX CLI: the 32 release projects are the directories distribute.mjs
// would pack (same tools/profiles.mjs arguments), just not packed.
// Usage: node tools/ink-sdk/catalog.mjs <work dir>
import {execFileSync} from 'node:child_process'
import {mkdirSync,writeFileSync,readFileSync,readdirSync,existsSync,statSync,copyFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {readProfiles,projectArgs,languages} from '../profiles.mjs'
const root=resolve(new URL('../../',import.meta.url).pathname)
if(!process.argv[2])throw Error('node tools/ink-sdk/catalog.mjs <work dir>')
const OUT=resolve(process.argv[2])
mkdirSync(OUT,{recursive:true})
const run=(args,opts={})=>execFileSync(process.execPath,args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:1<<28,...opts})
const catalog=[],failures=[]
const isProject=d=>existsSync(join(d,'app.json'))&&existsSync(join(d,'pages'))
function add(group,id,dir,how){catalog.push({group,id,dir,how})}
function addAll(group,base,how,prefix=group){
  for(const n of readdirSync(base).sort()){const d=join(base,n);if(statSync(d).isDirectory()&&isProject(d))add(group,prefix+'/'+n,d,how)}
}
// Wrap a single .ink file into a project.
function wrap(group,id,ink,assets={}){
  const d=join(OUT,'wrapped',id.replace(/\//g,'_'))
  mkdirSync(join(d,'pages/index'),{recursive:true});mkdirSync(join(d,'assets'),{recursive:true})
  writeFileSync(join(d,'pages/index/index.ink'),ink)
  for(const [k,v] of Object.entries(assets))writeFileSync(join(d,k),v)
  writeFileSync(join(d,'app.json'),JSON.stringify({pages:['pages/index/index'],agentName:id,nativeVersion:'0.1.0',engine:'>=0.20.0'}))
  writeFileSync(join(d,'agent.json'),JSON.stringify({id:'develop.rokid.agent.'+id.replace(/[^a-z0-9]/gi,''),name:id,version:'0.1.0'}))
  add(group,id,d,'wrapped single .ink')
}
function step(name,fn){
  try{fn();console.log('ok',name)}catch(e){failures.push({name,error:String(e.stderr||e.message).slice(0,2000)});console.log('FAIL',name,String(e.stderr||e.message).slice(0,300))}
}
step('starters',()=>{run(['tools/create-starters.mjs',join(OUT,'starters'),'zh','--projects']);addAll('starter',join(OUT,'starters/projects'),'tools/create-starters.mjs zh --projects')})
step('showcase',()=>{run(['tools/showcase.mjs',join(OUT,'showcase')]);addAll('showcase',join(OUT,'showcase'),'tools/showcase.mjs')})
step('dynamic',()=>{run(['tools/dynamic.mjs',join(OUT,'dynamic')]);addAll('dynamic',join(OUT,'dynamic'),'tools/dynamic.mjs')})
step('trajectory',()=>{run(['tools/dynamic.mjs','--trajectory',join(OUT,'trajectory')]);addAll('trajectory',join(OUT,'trajectory'),'tools/dynamic.mjs --trajectory')})
step('dyn-spatial',()=>{run(['tools/dynamic.mjs','--spatial',join(OUT,'dyn-spatial')]);addAll('dyn-spatial',join(OUT,'dyn-spatial'),'tools/dynamic.mjs --spatial')})
step('live-mesh',()=>{run(['tools/live-mesh.mjs',join(OUT,'live')]);addAll('live',join(OUT,'live'),'tools/live-mesh.mjs')})
step('motion',()=>{run(['tools/motion.mjs',join(OUT,'motion')]);addAll('motion',join(OUT,'motion'),'tools/motion.mjs')})
step('motion-space',()=>{run(['tools/motion.mjs',join(OUT,'motion-space'),'--space']);addAll('motion-space',join(OUT,'motion-space'),'tools/motion.mjs --space')})
step('sequence-app',()=>{run(['tools/sequence-bench.mjs','--app',join(OUT,'seq-app')]);add('sequence','sequence/app',join(OUT,'seq-app'),'tools/sequence-bench.mjs --app')})
step('sequence-hybrid',()=>{run(['tools/sequence-bench.mjs','--hybrid',join(OUT,'seq-hybrid')]);add('sequence','sequence/hybrid',join(OUT,'seq-hybrid'),'tools/sequence-bench.mjs --hybrid')})
for(const s of ['Horse','Jog','Open'])for(const m of ['native','direct','buffered','cycle'])
  step('rg-realtime '+s+' '+m,()=>{const d=join(OUT,'rg',s+'-'+m);mkdirSync(join(OUT,'rg'),{recursive:true});run(['tools/rg-realtime.mjs',d,s,m]);
    if(isProject(d))add('rg-realtime','rg/'+s+'-'+m,d,'tools/rg-realtime.mjs '+s+' '+m);else addAll('rg-realtime',d,'tools/rg-realtime.mjs '+s+' '+m)})
for(const style of ['misa','monkey','space','tianyi'])
  step('skill '+style,()=>{const d=join(OUT,'skill',style);mkdirSync(join(OUT,'skill'),{recursive:true});run(['skills/aiui-mono3d/scripts/create.mjs',d,'--style',style]);
    if(isProject(d))add('skill','skill/'+style,d,'skills/aiui-mono3d/scripts/create.mjs --style '+style);else addAll('skill',d,'skill create '+style,'skill/'+style)})
step('recording.ink',()=>wrap('recording','recording/root',readFileSync(join(root,'recording.ink'))))
step('ink-scenes',()=>{
  const targets=['gym-rope','gym-boxing','gym-jog','cube-1x','cube-2x','recording','eye-stock','eye-r2','eye-b']
  run(['tools/ink-scenes/build.mjs',join(OUT,'scenes'),...targets],{timeout:1800000})
  for(const t of targets)wrap('ink-scenes','scenes/'+t,readFileSync(join(OUT,'scenes',t+'.ink')))
})
step('spatial-mode',()=>{for(const l of ['zh','en'])run(['examples/spatial-mode/build.mjs',join(OUT,'proto-space-'+l),l]);for(const l of ['zh','en'])add('proto','proto/space-'+l,join(OUT,'proto-space-'+l),'examples/spatial-mode/build.mjs '+l)})
step('native-3d',()=>{for(const l of ['zh','en'])run(['examples/native-3d/build.mjs',join(OUT,'proto-native-'+l),l]);for(const l of ['zh','en'])add('proto','proto/native-'+l,join(OUT,'proto-native-'+l),'examples/native-3d/build.mjs '+l)})
mkdirSync(join(OUT,'release'),{recursive:true})
for(const [stem,[profile]] of Object.entries(readProfiles()))for(const lang of languages){
  const name=stem+'-'+lang,dir=join(OUT,'release',name)
  step('release '+name,()=>{run(projectArgs(stem,profile,dir,lang));add('release','release/'+name,dir,projectArgs(stem,profile,'DIR',lang).join(' '))})
}
writeFileSync(join(OUT,'catalog.json'),JSON.stringify({root,commit:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),catalog,failures},null,1))
console.log(catalog.length,'projects',failures.length,'failures')
if(failures.length)process.exitCode=1
