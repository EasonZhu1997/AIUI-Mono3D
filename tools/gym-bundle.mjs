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

// Keep the public HTML, source maps and license block intact. Only omit
// comments and redundant space from the engine embedded in an Ink project.
// Use the parser's token boundaries (including regex and template literals).
export function gymInkEngine(onModule){
  const original=gymEngine(onModule),tokens=[]
  const before=parse(original,{ecmaVersion:'latest',onToken:tokens})
  let output='',pos=0
  const punctuation='()[]{};,:'
  for(const {start,end} of tokens){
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
