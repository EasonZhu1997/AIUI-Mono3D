// Produce a self-contained local file. No server, network or extra package.
import {readFileSync,writeFileSync} from 'node:fs'
import {bundleModules,checkOfflineScript} from './bundle.mjs'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'

const out=process.argv[2]
if(!out)throw Error('Usage: node tools/stage-preview.mjs <new file.html>')
const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8')
const modules=['orientation','camera','mono3d','input','character','asset-io','assets','playback-metrics',
  'pacing','playback-power','playback-jobs','playback-deadlines','playback','host-capabilities','markers','stage-data','stage-surface','stage-plugins','stage-keys','stage-input','stage']
  .map(n=>'lib/'+n+'.js').concat('examples/characters/misa-gym/tracks.js',
    'examples/stage-lab/training.js','examples/stage-lab/app.js')
const engine=bundleModules(modules,[],{load(path){
  const source=read(path)
  if(path!=='lib/asset-io.js')return source
  const [stores,http]=source.split('// Optional HTTP transports')
  if(!http)throw Error('Missing offline boundary')
  return stores+"export function webReader(){throw Error('Offline')}\nexport const inkReader=webReader"
}})
const {files,meta}=gymAssets()
const assets=Object.fromEntries(['original','boxing','motion'].map(id=>[id,files[id].toString('base64')]))
const parts={ENGINE:engine,LICENSE:read('LICENSE'),MARK:read('assets/brand/mark.svg'),
  META:JSON.stringify(meta),FILES:JSON.stringify(assets)}
const html=read('examples/stage-lab/index.html.in').replace(/__([A-Z]+)__/g,(_,k)=>parts[k])
checkOfflineScript(html.split('<script>')[1].split('</script>')[0],out,'script')
writeFileSync(out,html,{flag:'wx'})
