// Shared build helper for the offline HTML and Ink gym. Keep transport
// stubs explicit exports so the same import checks apply to offline builds.
import {readFileSync} from 'node:fs'
import {parse} from './vendor/acorn/acorn.mjs'
import {bundleModules} from './bundle.mjs'

const files=[
  ...['host-capabilities','orientation','camera','character','pacing','playback-metrics','playback-power','playback-jobs','playback-deadlines','playback','rigid-blend','asset-io','assets']
    .map(name=>'lib/'+name+'.js'),
  ...['studio','tracks','rope-cache','gym'].map(name=>'examples/characters/misa-gym/'+name+'.js')
]
function offline(file){
  const text=readFileSync(new URL('../'+file,import.meta.url),'utf8')
  if(file!=='lib/asset-io.js')return text
  const [stores,http,extra]=text.split('// Optional HTTP transports')
  if(!http||extra!==undefined)throw Error(file+': expected one transport boundary')
  return stores+"export function webReader(){throw Error('Offline build')}\nexport const inkReader=webReader"
}
export function gymEngine(onModule,extra=[]){
  // The editor extends the same module graph. Validate all its imports
  // together so host adapters and power policy are emitted exactly once.
  return bundleModules([...files,...extra],[],{load:offline,onModule})
}

// Packaged poses still use AssetLoader, the memory store and the same
// digest checks. Only layered builds can open a persistent action cache.
// Drop standalone function declarations only, never initializers. A new
// import of a removed export will fail bundleModules' dependency check.
const storageFunctions=new Set(['chunkLimit','binary','digestMismatch','scanStep','checkScan',
  'runSnapshot','opfsStore','openAssetStore'])
function memoryOnly(source){
  const unused=new Set(storageFunctions)
  const {body}=parse(source,{sourceType:'module',ecmaVersion:'latest'})
  for(const node of body.reverse()){
    const fn=node.declaration??node
    if(fn.type==='FunctionDeclaration'&&unused.delete(fn.id.name))
      source=source.slice(0,node.start)+source.slice(node.end)
  }
  if(unused.size)throw Error('Unexpected Gym storage declarations: '+[...unused])
  return source
}

// Only the full Ink project uses private progress. Its display adapter
// never opens a browser canvas or binds the optional host event bridge.
// Keep the public HTML, source maps and license block intact.
function inkModule(file,storage){
  const source=offline(file)
  if(file==='lib/asset-io.js'&&!storage)return memoryOnly(source)
  if(file!=='lib/host-capabilities.js')return source
  const [display,rest,extra]=source.split('export function openContext(')
  if(!rest||extra!==undefined)throw Error(file+': expected one display boundary')
  return display
}

// Use the parser's token boundaries (including regex and template literals).
export function gymInkEngine(onModule,{storage=false}={}){
  const modules=[...files,'lib/ink-gate.js','lib/playback-checkpoint.js','examples/characters/misa-gym/checkpoint.js']
  const original=bundleModules(modules,[],{load:file=>inkModule(file,storage),onModule}),tokens=[]
  const before=parse(original,{ecmaVersion:'latest',onToken:tokens})
  let output='',pos=0
  const punctuation='()[]{};,:'
  for(const {start,end,type,value} of tokens){
    if(!storage&&type.label==='name'&&storageFunctions.has(value))
      throw Error('Gym Ink still references removed storage function: '+value)
    if(start>pos){
      const gap=original.slice(pos,start)
      if(/[\r\n\u2028\u2029]/.test(gap))output+='\n'
      else if(!punctuation.includes(original[pos-1])&&!punctuation.includes(original[start]))output+=' '
    }
    output+=original.slice(start,end)
    pos=end
  }
  const syntax=tree=>JSON.stringify(tree,(k,v)=>k==='start'||k==='end'?undefined:v)
  if(syntax(before)!==syntax(parse(output,{ecmaVersion:'latest'})))throw Error('Gym Ink changed syntax')
  return output
}
