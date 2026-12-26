// Original test rig. Both probes follow exactly the same sweep; only the
// candidate's standoff changes. Both can cover the target in the front view.
import {transform} from '../../lib/matrix.js'

// Transcendentals can differ in the last bit between CPU architectures.
// Pin this generated fixture before analysis, well below the 1e-8 geometric
// tolerance. Imported models, raw motion and inspection results stay exact.
const fixtureValue=x=>Math.round(x*1e12)/1e12

function turn(name,slot,tone,rings){
  const points=[],indices=[],n=20
  rings.forEach(([y,r],j)=>{
    for(let k=0;k<n;k++){
      const a=k*2*Math.PI/n,i=j*n+k,l=j*n+(k+1)%n
      points.push([r*Math.cos(a),y,r*Math.sin(a)].map(fixtureValue))
      if(j)indices.push(i-n,i,l,l,l-n,i-n)
    }
  })
  for(let i=1,j=points.length-n;i<n-1;i++)indices.push(0,i,i+1,j,j+i+1,j+i)
  return {name,slot,tone,points,indices}
}

export function sampleSession(){
  const parts=[
    turn('base',0,112,[[-.22,.44],[-.17,.49],[-.1,.49],[-.04,.39],[-.03,.19]]),
    turn('pivot',0,190,[[-.03,.14],[.02,.2],[.14,.2],[.18,.16]]),
    turn('target',0,172,[[.79,.11],[.84,.21],[.96,.29],[1.09,.29],[1.21,.21],[1.26,.11]]),
    turn('arm',1,120,[[0,.06],[.12,.08],[.18,.055],[.7,.055],[.74,.08],[.78,.08]]),
    turn('probe',1,242,[[.78,.07],[.81,.115],[.88,.16],[.99,.16],[1.07,.115],[1.1,.07]])
  ]
  const frames=z=>Array.from({length:72},(_,i)=>[
    ...transform(),...transform(0,.09,z,0,0,.92*Math.cos(i*Math.PI/36))
  ].map(fixtureValue))
  function model(name,z){
    const shaft=turn('shaft',0,169,[[0,.08],[z,.08],[z+.04,.11],[z+.08,.09]])
    shaft.points=shaft.points.map(([x,y,d])=>[x,.09+d,y])
    const post=turn('post',0,114,[[.1,.079],[.73,.079],[.79,.11]])
    return {name,parts:[...parts,shaft,post]}
  }
  return {models:[model('R1',.31),model('R2',.54)],
    clips:[{action:'Sweep',fps:24,loop:true,tracks:[frames(.31),frames(.54)]}],
    options:{pairs:[{a:'probe',b:'target'}],views:[0,45,-45,90],bounds:[[-2,-1,-2],[2,2,2]]},
    focus:{frame:18,view:45}}
}
