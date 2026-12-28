// Local-only, standalone page. Reuse an existing kernel and never regenerate it.
import {readFileSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {parseArgs} from 'node:util'
import {buildAssets} from '../../tools/assets.mjs'
import {bundleModules,checkInlinePage} from '../../tools/bundle.mjs'
import {motions360} from '../characters/misa-360/misa.js'

const read=file=>readFileSync(new URL('../../'+file,import.meta.url))
const text=file=>read(file).toString('utf8').replaceAll('\r\n','\n')
const files=[
  ...['host-capabilities','pacing','raster-cache','playback-metrics','playback-power',
    'playback-jobs','playback-deadlines','playback','rigid-blend','asset-io','assets'].map(id=>'lib/'+id+'.js'),
  'examples/characters/misa-360/misa.js','examples/characters/misa-360/direct.js',
  'examples/characters/misa-eye-v3/playback.js','examples/debug-panel/panel.js','examples/debug-panel/demo.js'
]

export function debugEngine(){
  return bundleModules(files,[],{load(file){
    const source=text(file)
    if(file!=='lib/asset-io.js')return source
    const parts=source.split('// Optional HTTP transports')
    if(parts.length!==2)throw Error(file+': expected one offline boundary')
    return parts[0]
  }})
}

export function debugPage(r2=false){
  const actor=read('examples/characters/misa-eye-v3/'+(r2?'r2':'misa-eye-v3')+'.wasm')
  if(!WebAssembly.validate(actor))throw Error('Invalid eye-v3 kernel')
  const {version}=JSON.parse(text('package.json'))
  const {manifest}=buildAssets({version,assets:{actor}})
  const {names}=JSON.parse(text('examples/characters/misa-360/ui.json')).zh
  if(names.length!==motions360.length)throw Error('Invalid motion labels')
  const source=JSON.stringify({version,manifest,names,r2,bytes:actor.toString('base64')}).replaceAll('<','\\u003c')
  const script='"use strict";\n/*\n'+text('LICENSE')+'*/\n'+debugEngine()+
    '\n;startPanelDemo(document,'+source+')\n'
  const html=text('examples/debug-panel/index.html.in')
  if(html.split('/* PANEL */').length!==2||html.split('__MARK__').length!==2)
    throw Error('Expected one debug script and one brand slot')
  const page=html.replace('__MARK__',()=>text('assets/brand/mark.svg')).replace('/* PANEL */',()=>script)
  checkInlinePage('debug-panel.html',page)
  return page
}

// Early Node 22 lacks import.meta.main. argv keeps links that ESM resolves.
const entryURL=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(import.meta.main??(entryURL&&(entryURL===import.meta.url||import.meta.resolve(entryURL)===import.meta.url))){
  const {positionals:[file,...extra],values:{r2}}=parseArgs({
    options:{r2:{type:'boolean'}},allowPositionals:true})
  if(!file?.endsWith('.html')||extra.length)
    throw Error('node examples/debug-panel/build.mjs <new-file.html> [--r2]')
  writeFileSync(file,debugPage(r2),{flag:'wx'})
  console.log(file)
}
