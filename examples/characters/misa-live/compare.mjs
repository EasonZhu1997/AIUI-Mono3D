// Rebuild the forward/reverse mesh comparison without bundling the extra
// 300 poses or the control mesh in the normal warm-up.
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {join} from 'node:path'

export function generate(dir,[source,compact]){
  const read=path=>readFileSync(path,'utf8').replaceAll('\r\n','\n')
  const vendor='../../../vendor/canvas-boost/'
  const license=read('../../../LICENSE')+'\nAIUI Canvas Boost 0.4.0\n'+read(vendor+'LICENSE')
  const renderer=read(vendor+'canvas-boost.js').replace(/^export /gm,'')
  const ink=read('compare.ink.in').replace('// ENGINE',()=>'/*\n'+license+'*/\n'+renderer)
  mkdirSync(dir)
  const name='Misa Mesh A B',version='0.1.0'
  const write=(path,data)=>writeFileSync(join(dir,path),data,{flag:'wx'})
  for(const path of ['assets','pages/index'])mkdirSync(join(dir,path),{recursive:true})
  write('assets/source.wasm',source)
  write('assets/compact.wasm',compact)
  write('pages/index/index.ink',ink)
  write('agent.json',JSON.stringify({id:'develop.rokid.agent.'+randomUUID(),name,version}))
  write('app.json',JSON.stringify({pages:['pages/index/index'],agentName:name,nativeVersion:version,engine:'>=0.20.0'}))
  write('LICENSE',license)
}
