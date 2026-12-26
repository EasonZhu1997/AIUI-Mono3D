// Build a single local file without a web server or an external loader.
import {readFileSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {bundleModules,checkOfflineScript} from '../../tools/bundle.mjs'
import {bakeSequence} from '../../lib/sequence.js'
import {createStage} from '../../lib/stage.js'
import {gymAssets} from '../characters/misa-gym/source.mjs'
import {cubeModules} from '../cube-lab/build.mjs'
import {menuClips,menuScene,previewBox} from './menu.js'

const local=file=>readFileSync(new URL('../../'+file,import.meta.url))
export async function menuSequence({meta,files},id){
  const track=meta.tracks.find(t=>t.id===id)
  const fps=12,stride=track.fps/fps,count=track.frames/stride
  if(!Number.isInteger(stride)||!Number.isInteger(count))throw Error('Expected exact source rows')
  const {width,height}=previewBox
  const {asset,id:layer}=menuScene.layers[0]
  const scene={viewport:previewBox,ownsSurface:false,
    layers:[{asset,id:layer,clip:id,transform:{scale:.41}}]}
  let frame,error
  const target={
    createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
    putImageData(image){frame=image.data}
  }
  const host={now:()=>0,setTimeout:()=>0,clearTimeout(){}}
  const stage=createStage(target,{scene,host,meta,read:id=>files[id],onError:e=>{error=e}})
  try{
    if(!await stage.show())throw error??Error('Cannot prepare menu')
    stage.setPaused(true)
    return bakeSequence({count,width,height,fps,draw(i){
      frame=null
      if(!stage.seek(layer,i*stride)||!frame||error||stage.stats().layers[0].row!==i*stride)
        throw error??Error('Missing source frame')
      return frame
    }})
  }finally{await stage.dispose()}
}

export async function templatePage(assets=gymAssets()){
  const files={original:assets.files.original,motion:assets.files.motion,cube:local('assets/mono3d.wasm')}
  for(const id of menuClips)files[id]=await menuSequence(assets,id)
  const encoded=Object.fromEntries(Object.entries(files).map(([id,bytes])=>[id,Buffer.from(bytes).toString('base64')]))
  const modules=[...cubeModules,...['character','asset-io','assets','stage-data','stage-surface','stage-plugins',
    'stage-keys','stage-input','stage','transition','pose-cache','dynamic','sequence'].map(n=>'lib/'+n+'.js'),
    'examples/characters/misa-gym/tracks.js','examples/characters/misa-gym/studio.js',
    'tools/authoring/markers.js','examples/stage-lab/menu.js',
    'examples/interaction-lab/menu.js','examples/interaction-lab/templates.js','examples/interaction-lab/page.js']
  const code=bundleModules(modules,[],{load(path){
    const source=local(path).toString()
    if(path!=='lib/asset-io.js')return source
    const [stores,http]=source.split('// Optional HTTP transports')
    if(!http)throw Error('Missing offline boundary')
    return stores+"export function webReader(){throw Error('Offline')}\nexport const inkReader=webReader"
  }})
  const script='"use strict";\n'+code+'\n;interactionLab('+JSON.stringify(assets.meta)+','+JSON.stringify(encoded)+')'
  if(/<\/script/i.test(script))throw Error('Embedded script boundary')
  checkOfflineScript(script,'interaction-lab','script')
  return local('examples/interaction-lab/index.html.in').toString()
    .replace('/* LICENSE */',()=>local('LICENSE').toString()).replace('/* LAB */',()=>script)
}
const entryURL=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(import.meta.main??(entryURL&&(entryURL===import.meta.url||import.meta.resolve(entryURL)===import.meta.url))){
  const out=process.argv[2]
  if(!out?.endsWith('.html'))throw Error('Supply a new .html path')
  writeFileSync(out,await templatePage(),{flag:'wx'})
}
