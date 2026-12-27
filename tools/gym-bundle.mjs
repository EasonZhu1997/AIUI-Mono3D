// Shared build helper for the offline HTML and Ink gym. Keep transport
// stubs explicit exports so the same import checks apply to offline builds.
import {readFileSync} from 'node:fs'
import {bundleModules} from './bundle.mjs'

const files=[
  ...['host-capabilities','orientation','camera','character','pacing','playback-metrics','playback-power','playback','rigid-blend','asset-io','assets']
    .map(name=>'lib/'+name+'.js'),
  ...['studio','tracks','gym'].map(name=>'examples/characters/misa-gym/'+name+'.js')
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
