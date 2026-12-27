// Emit a single offline file, refusing to overwrite existing work.
import {readFileSync,writeFileSync} from 'node:fs'
import {posix} from 'node:path'
import {bundleModules,checkInlinePage,parseJS} from '../../tools/bundle.mjs'
import {eyeWorldPoses} from '../../tools/character-lod-preview.mjs'
import {groups} from '../characters/misa-eye-v3/model.mjs'

const out=process.argv[2]
if(!out||process.argv.length!==3)throw Error('Usage: node examples/stage-mesh/build.mjs NEW.html')
const read=(path,encoding='utf8')=>readFileSync(new URL('../../'+path,import.meta.url),encoding)
const modules=new Set()
function visit(file){
  if(modules.has(file))return
  modules.add(file)
  for(const node of parseJS(read(file),file).body)if(node.type==='ImportDeclaration'){
    const path=posix.join(posix.dirname(file),node.source.value)
    if(!/^(lib|examples)\//.test(path))throw Error('Expected local dependency')
    visit(path)
  }
}
visit('examples/stage-mesh/app.js')
const assets={hello:eyeWorldPoses(0),jog:eyeWorldPoses(900)}
const files={stock:read('assets/mono3d.wasm','base64')}
for(const kernel of ['r2','b']){
  const file='misa-eye-v3/'+kernel+'.wasm'
  files[file]=read('examples/characters/'+file,'base64')
}
for(const [id,data] of Object.entries(assets))files[id]=data.toString('base64')
const parts={ENGINE:bundleModules([...modules]),MARK:read('assets/brand/mark.svg'),
  FILES:JSON.stringify(files),GROUPS:JSON.stringify(groups),LICENSE:read('LICENSE')}
const html=read('examples/stage-mesh/index.html.in').replace(/__([A-Z]+)__/g,(_,id)=>parts[id])
checkInlinePage(out,html)
writeFileSync(out,html,{flag:'wx'})
