import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {misaSlots} from '../../lib/character.js'
import {packMotions} from '../character.mjs'
import {misaSession} from '../inspect/misa.mjs'
import {writeReview} from '../inspect/review.mjs'
import {bakeMotion} from './bake.mjs'

// Raise the first right-hand wave and ease back to the untouched source.
export function wave(){
  const {models,clips,options}=misaSession()
  const {action,fps,tracks}=clips.find(c=>c.action==='Hello')
  const frames=tracks[1],count=frames.length
  const source={id:action,count,fps,poseKey:i=>frames[i]}
  const baked=bakeMotion({...source,events:[{id:'wave.R',row:37},{id:'wave.R',row:67}],
    constraints:row=>{
      if(row<=22||row>=52)return []
      const weight=.5+.5*Math.cos(Math.PI*(row-37)/15)
      return [{chain:'arm.R',target:[-.55,1.54,.12],weight}]
    }})
  return {source,baked,model:models[1],options}
}

const entryURL=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(import.meta.main??(entryURL&&(entryURL===import.meta.url||import.meta.resolve(entryURL)===import.meta.url))){
  const dir=process.argv[2]
  if(!dir)throw Error('Usage: node tools/authoring/wave.mjs NEW_DIRECTORY')
  const {source,baked,model,options}=wave()
  const {id:action,count,fps,poseKey}=source
  const {bytes,records}=packMotions([baked])
  const before=Array.from({length:count},(_,i)=>poseKey(i).map(Math.fround))
  const after=before.map((_,i)=>Array.from({length:324},(_,k)=>
    baked.bytes.readFloatLE(i*1344+48*misaSlots[Math.floor(k/12)]+4*(k%12))))
  writeReview(dir,{models:[model,{...model,name:model.name+' · IK'}],options,
    clips:[{action,fps,loop:true,tracks:[before,after]}],focus:{action,frame:37,view:0}})
  const save=(name,data)=>writeFileSync(join(dir,name),data,{flag:'wx'})
  save('motion.wasm',bytes)
  save('motion.json',JSON.stringify({...records[0],markers:baked.markers},null,2)+'\n')
}
