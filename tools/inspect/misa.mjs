// Explicit local example, using the stock geometry and compressed animation
// builders. Do not copy example assets into the library or the synthetic demo.
import {groups,tracks} from '../../examples/characters/misa-360/model.mjs'
import {groups as eye,clips,slotToJoint} from '../../examples/characters/misa-eye-v3/model.mjs'
import {motions} from '../../examples/characters/misa-4062/render.mjs'
import {unpackGroups} from '../../lib/inspection.js'

function model(name,parts){
  const names=filter=>parts.filter(filter).map(p=>p.name)
  const hands=names(({slot})=>[3,4,5,6,7,10,11,12,13,14,17,26].includes(slot))
  const rim=names(p=>p.name.startsWith('glasses.'))
  const cheek=names(p=>p.slot===2&&p.tone===201)
  return {name,parts,groups:{hands,rim,cheek}}
}

export function misaSession(){
  const original=groups.map(({name,bone,tone,points,indices},i)=>({
    name:name+'.'+i,slot:bone,tone,points:points.map(p=>p.slice(0,3)),indices
  }))
  const candidate=unpackGroups(eye,{slots:slotToJoint,
    names:eye.map(([slot,tone],i)=>(slot===2&&tone===12?'glasses.':'g.')+i)})
  const streams=[tracks(),clips()]
  let start=0
  const actions=motions.map(([action,count])=>{
    const frames=streams.map(data=>Array.from({length:count},(_,f)=>Array.from({length:324},
      (_,k)=>data.readInt16LE((start+f)*648+k*2)/(k%4===3?10000:30000))))
    start+=count
    return {action,fps:60,loop:true,tracks:frames}
  })
  return {models:[model('Misa 360',original),model('Misa eye-v3',candidate)],clips:actions,
    options:{pairs:[{a:'hands',b:'cheek'},{a:'hands',b:'rim'}],bounds:[[-2,-.2,-2],[2,3,2]]},
    focus:{action:'Hello',frame:40,view:0}}
}
