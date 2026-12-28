import {readFileSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {bundleModules,checkOfflineScript} from '../../tools/bundle.mjs'

// Both offline hosts use the same scene and playback graph. Only the
// browser appends the DOM entry point. Keep Ink free of page.js.
export const cubeModules=Object.freeze([
  'lib/mono3d.js','lib/matrix.js','lib/orientation.js','lib/camera.js','lib/input.js',
  'lib/stage-keys.js','lib/stage-input.js','lib/stage-data.js','lib/markers.js',
  'lib/host-capabilities.js','lib/playback-power.js','lib/scene.js','lib/pacing.js','lib/playback-metrics.js',
  'lib/playback-jobs.js','lib/playback-deadlines.js','lib/playback.js',
  'examples/cube.js','examples/scanout.js','examples/cube-lab/scene.js'
])

export function cubePage(){
  const bytes=readFileSync(new URL('../../assets/mono3d.wasm',import.meta.url))
  if(!WebAssembly.validate(bytes))throw Error('Invalid cube kernel')
  const code=bundleModules([...cubeModules,'examples/cube-lab/page.js'])
  const script='"use strict";\n'+code+"\n;cubeLab(Uint8Array.from(atob('"+bytes.toString('base64')+"'),c=>c.charCodeAt(0)))"
  checkOfflineScript(script,'cube-lab','script')
  if(/<\/script/i.test(script))throw Error('Invalid embedded script')
  const template=readFileSync(new URL('index.html.in',import.meta.url),'utf8')
  return template.replace('/* LAB */',()=>script)
}
const entryURL=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(import.meta.main??(entryURL&&(entryURL===import.meta.url||import.meta.resolve(entryURL)===import.meta.url))){
  const out=process.argv[2]??'cube-lab.html'
  if(!out.endsWith('.html'))throw Error('Expected an HTML output file')
  writeFileSync(out,cubePage())
  console.log('Built '+out)
}
