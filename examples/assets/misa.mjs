// Only the MIT-licensed Misa 4,062 example. No external files or services.
import {readFileSync} from 'node:fs'
import {motions} from '../characters/misa-4062/render.mjs'
import {buildAssets} from '../../tools/assets.mjs'
import {meshBytes,poseBytes} from './actor.js'

const read=name=>readFileSync(new URL('../characters/misa-4062/'+name,import.meta.url))
export const kernel=read('raster.wasm')
export const version='misa-4062-1'

export function misaPack(){
  const source=read('poses.bin'),mesh=source.subarray(0,meshBytes),assets={}
  let offset=meshBytes
  for(const [id,count] of motions){
    const end=offset+count*poseBytes
    assets[id]=[mesh,source.subarray(offset,end)]
    offset=end
  }
  if(offset!==source.length)throw Error('unexpected pose layout')
  assets.MarchJog=[mesh,assets.March[1],assets.Jog[1]]
  const pack=buildAssets({version,assets,chunkBytes:poseBytes*75})
  // The host always has a complete, network-independent movement.
  return {...pack,builtin:Buffer.concat(assets.Hello)}
}
