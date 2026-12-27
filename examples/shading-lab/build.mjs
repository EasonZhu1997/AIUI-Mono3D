import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {bundleModules,checkOfflineScript} from '../../tools/bundle.mjs'

const read=name=>readFileSync(new URL(name,import.meta.url),'utf8')
const scene=read('../../demo.html').match(/const scene=.*?bytes\('([A-Za-z0-9+/=]+)'\)/)
export const horse=Buffer.from(scene[1],'base64')

export function shadingPage(){
  const kernel=readFileSync(new URL('../../assets/mono3d.wasm',import.meta.url))
  if(![horse,kernel].every(bytes=>WebAssembly.validate(bytes)))throw Error('Invalid lab Wasm')
  const code=bundleModules([
    'lib/mono3d.js','lib/matrix.js','lib/lighting.js','lib/lighting-lines.js','lib/outline.js',
    'lib/tubes.js','lib/depth-tubes.js','lib/depth-pass.js','lib/raster-cache.js',
    'examples/horse.js','examples/shading-lab/scene.js','examples/shading-lab/depth-scene.js',
    'examples/shading-lab/page.js'
  ])
  const script='"use strict";\n'+code+"\n;shadingLab('"+horse.toString('base64')+"','"+
    kernel.toString('base64')+"').catch(e=>document.querySelector('#status').textContent=e.message)"
  checkOfflineScript(script,'shading-lab','script')
  if(/<\/script/i.test(script))throw Error('Unexpected script terminator')
  return read('index.html.in').replace('<!-- LOGO -->',()=>read('../../assets/brand/mark.svg'))
    .replace('<!-- MIT -->',()=>'<!--\n'+read('../../LICENSE')+'-->')
    .replace('/* LAB */',()=>script)
}
const entryURL=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(import.meta.main??(entryURL&&(entryURL===import.meta.url||import.meta.resolve(entryURL)===import.meta.url))){
  const dir=new URL('../../.gym-local/shading/',import.meta.url)
  mkdirSync(dir,{recursive:true})
  writeFileSync(new URL('index.html',dir),shadingPage())
  console.log('Built .gym-local/shading/index.html')
}
