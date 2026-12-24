import {viewer} from '../misa-360/viewer.mjs'
import {read} from './source.mjs'
const text=f=>read(f).toString().replaceAll('\r\n','\n')
export function offline(locale,embedded){
  const wasm=read('taichi-hd.wasm')
  if(!WebAssembly.validate(wasm))throw Error('Invalid HD kernel')
  const {version}=JSON.parse(read('../../../package.json'))
  const labels=JSON.parse(read('ui.json'))
  const license=text('../../../LICENSE')+'\n'+text('ASSETS.md')
  const engine='/*\n'+license+'*/\n'+text('actor.js').split('export class')[0].replace(/^export /gm,'')
  const resources={
    VERSION:version,INITIAL:locale??'auto',ENGINE:engine,LABELS:JSON.stringify(labels),MODEL:wasm.toString('base64'),
    MARK:read('../../../assets/brand/mark.svg').toString('base64'),WORD:text('../../../assets/brand/mono3d-dark.svg'),
    CLASSIC:embedded?.classic??Buffer.from(viewer(false)).toString('base64'),EYE:embedded?.eye??Buffer.from(viewer(true)).toString('base64')
  }
  const page=text('viewer.html.in').replace(/__([A-Z]+)__/g,(_,k)=>{
    if(!Object.hasOwn(resources,k))throw Error('Unknown field '+k)
    return resources[k]
  })
  return page
}
