// No installation required. Keep the default offline file:// entry points.
import {createHash} from 'node:crypto'
import {lstatSync,mkdirSync,mkdtempSync,readFileSync,renameSync,rmSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {parseArgs} from 'node:util'
import {fileURLToPath} from 'node:url'
import {gymOffline} from '../examples/characters/misa-gym/generate.mjs'
import {gymEngine} from './gym-bundle.mjs'
import {browserInput} from './quality-input.mjs'
import {syncHorse} from './horse-kernel.mjs'
import {bundleModules,checkInlinePage as script,checkOfflineScript} from './bundle.mjs'
import {developmentEntry} from './gym-entry.mjs'
import {readProfiles} from './profiles.mjs'

const {values:{check,manifest,split,development,standalone}}=parseArgs({options:{
  check:{type:'boolean'},manifest:{type:'boolean'},split:{type:'string'},
  development:{type:'boolean'},standalone:{type:'boolean'}
}})
if(split!==undefined&&(!split.trim()||check))throw Error('Use --split <new directory> separately from --check')
if(standalone&&(development||split))throw Error('Use --standalone separately from --development or --split')
const target=split&&resolve(split)
process.chdir(fileURLToPath(new URL('../',import.meta.url)))
const read=name=>readFileSync(name,'utf8').replaceAll('\r\n','\n')
const {version,mono3d}=JSON.parse(read('package.json'))
if(mono3d?.demo!==undefined&&!['standalone','development'].includes(mono3d.demo))
  throw Error('Unknown package.json mono3d.demo layout')
// Select the root layout from source, never from possibly stale outputs.
// Keep the original --split copy format independent of the root policy.
const dev=development||(!target&&!standalone&&mono3d?.demo==='development')
// The CLI-free gate and local distribution must agree on every release
// target, even when the caller only builds the browser copy.
readProfiles()
const digest=data=>createHash('sha256').update(data).digest('hex')
const kernel=readFileSync('assets/mono3d.wasm')
const files=['lib/matrix.js','lib/mono3d.js','lib/pacing.js','lib/tubes.js','examples/orbit.js','examples/tubes.js']

function template(file,parts){
  let text=read(file)
  for(const [key,value] of Object.entries(parts)){
    if(!text.includes(key)||text.indexOf(key)!==text.lastIndexOf(key))
      throw Error(file+': expected exactly one '+key)
    text=text.replace(key,()=>value)
  }
  return text
}

const page=template('examples/lab.html.in',{
  __VERSION__:version,__LOGO__:read('assets/brand/mono3d-dark.svg'),
  __MARK__:readFileSync('assets/brand/mark.svg').toString('base64'),
  "'WASM'":"'"+kernel.toString('base64')+"'",'// BUNDLE':bundleModules([...files,'examples/lab-report.js'])
})
const ink=template('examples/replay.ink.in',{
  BINARY:JSON.stringify([...kernel]),'// BUNDLE':bundleModules([...files,'lib/host-capabilities.js','examples/scanout.js','examples/replay.js'])
})
script('recording.html',page,'<script type="module">')
const def=ink.match(/<script def>([\s\S]*?)<\/script>/)
const setup=ink.match(/<script setup>([\s\S]*?)<\/script>/)
if(!def||!setup||ink.match(/<\/?script\b/gi).length!==4)throw Error('recording.ink: expected def and setup')
JSON.parse(def[1])
const {body}=checkOfflineScript(setup[1],'recording.ink','module',['wx'])
if(!body.some(n=>n.type==='ExportDefaultDeclaration'))throw Error('recording.ink: missing default export')

if(!lstatSync('demo.html').isFile())throw Error('Refusing non-file output: demo.html')
const snapshot=read('demo.html')
const horse=syncHorse(snapshot,kernel)
script('demo.html',horse,'<script type="module">')
const scene=horse.match(/const scene=.*?bytes\('([A-Za-z0-9+/=]+)'\)/)
if(!scene||!WebAssembly.validate(Buffer.from(scene[1],'base64')))throw Error('demo.html: invalid horse scene')

const sources=[],sourcesContent=[]
function recordSource(file,source){sources.push(file);sourcesContent.push(source)}
// Match the complete web engine in gymOffline, including the shared keys.
// Keep both the script boundary and the line map correct in legacy mode.
const engine=gymEngine(recordSource)+browserInput(recordSource)
const viewer='examples/characters/misa-gym/viewer.html.in'
const slots=read(viewer).match(/__[A-Z]+__/g)??[]
for(const name of ['ENGINE','VERSION','INITIAL','META','LABELS','MARK','WORD','FILES','LEGACY']){
  if(slots.filter(x=>x==='__'+name+'__').length!==1)throw Error(viewer+': expected one '+name+' slot')
}
const home=gymOffline()
const inline=script('index.html',home,'<script>')
if(!inline[1].includes(engine))throw Error('index.html: offline gym engine differs from checked modules')
const pages={'index.html':home,'recording.html':page,'recording.ink':ink,'demo.html':horse}

// Classic scripts keep file:// support even in a split development build.
// Emit one source-map segment per line. Rewrites preserve line boundaries,
// not columns, and asset-io is the offline source with its two local stubs.
function sourceMap(file='engine.js',prefix=0){
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  function vlq(delta){
    let n=delta<0?1-2*delta:2*delta,out=''
    do{out+=alphabet[(n&31)|(n>=32?32:0)];n>>>=5}while(n)
    return out
  }
  const lines=[]
  let previous=0
  for(const [i,source] of sourcesContent.entries()){
    for(let row=0,n=source.split('\n').length;row<n;row++){
      lines.push('A'+(i&&!row?'C':'A')+vlq(row-previous)+'A')
      previous=row
    }
  }
  const map={version:3,file,sources,sourcesContent,names:[],mappings:';'.repeat(prefix)+lines.join(';')}
  return JSON.stringify(map)+'\n'
}
function splitEntry(){
  const script=inline[1].replace(engine,'')
  checkOfflineScript(script,'index.js','script')
  return {
    'index.html':home.replace(inline[0],'<script src="engine.js"></script><script src="index.js"></script>'),
    'engine.js':engine+'\n//# sourceMappingURL=engine.js.map\n',
    'engine.js.map':sourceMap(),'index.js':script
  }
}

const outputs=target?{}:pages
if(dev)Object.assign(outputs,developmentEntry(home,inline,engine,sourceMap))
else if(target)Object.assign(outputs,splitEntry())
const entries=Object.entries(outputs).map(([file,content])=>{
  const bytes=Buffer.from(content)
  return {file,bytes:bytes.length,sha256:digest(bytes)}
})
if(target){
  mkdirSync(target)
  for(const [file,data] of Object.entries(outputs))writeFileSync(join(target,file),data,{flag:'wx'})
}else{
  const stale=[]
  for(const {file,sha256} of entries){
    const stat=lstatSync(file,{throwIfNoEntry:false})
    if(stat&&!stat.isFile())throw Error('Refusing non-file output: '+file)
    const actual=stat?digest(readFileSync(file)):'missing'
    if(actual!==sha256)stale.push({file,actual,sha256})
  }
  if(check&&stale.length)throw Error(stale.map(({file,actual,sha256})=>
    'Stale '+file+' (got '+actual+', expected '+sha256+')').join('\n')+'\nRun npm run demo'+
    (development?' -- --development':standalone?' -- --standalone':''))
  if(stale.length){
    // Complete every parse, check every destination and stage all writes
    // before replacing any file. Each rename is on the same filesystem.
    const staging=mkdtempSync('.mono3d-demo-')
    try{
      for(const {file} of stale)writeFileSync(join(staging,file),outputs[file],{flag:'wx'})
      // Install the shell after its local resources. Unchanged files retain
      // their original inode and mtime, including the large legacy payload.
      stale.sort((a,b)=>Number(a.file==='index.html')-Number(b.file==='index.html'))
      for(const {file} of stale)renameSync(join(staging,file),file)
    }finally{rmSync(staging,{recursive:true,force:true})}
  }
}
if(manifest)console.log(JSON.stringify({version,files:entries},null,2))
