// Reproduce the B experiment on public geometry only. No timing trace required.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {performance} from 'node:perf_hooks'
function open(file){
  const src=new URL('../examples/characters/misa-eye-v3/'+file+'.wasm',import.meta.url)
  const w=new WebAssembly.Instance(new WebAssembly.Module(readFileSync(src))).exports
  w.init()
  const plane=p=>Buffer.from(w.memory.buffer,p,480*352*4)
  return {w,color:plane(960000),depth:plane(280000)}
}
const stock=open('misa-eye-v3'),a=open('r2'),b=open('b')
const camera=(k,yaw,z=1.025,pitch=0)=>[k,Math.cos(yaw),Math.sin(yaw),Math.cos(pitch),Math.sin(pitch),z,480,352]
const paths={hello:[],jog:[],turn:[],boundary:[],fallback:[]}
for(let k=0;k<150;k++){
  paths.hello.push(camera(k,0))
  paths.jog.push(camera(900+k,Math.PI/2))
  for(let i=0;i<=240;i++)paths.turn.push(camera(900+k,(78+i*.1)*Math.PI/180))
  for(const angle of [Math.acos(.21),Math.acos(-.21),84.375*Math.PI/180,95.625*Math.PI/180,Math.PI/2])
    for(const eps of [-1e-6,-1e-8,-1e-12,0,1e-12,1e-8,1e-6])paths.boundary.push(camera(900+k,angle+eps))
}
let seed=0x11abc123
const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
for(let j=0;j<8000;j++)paths.turn.push(camera(900+j%150,(76+random()*28)*Math.PI/180))
for(let j=0;j<1350;j++)paths.fallback.push(camera(j,random()*Math.PI*2,.95),
  camera(j,Math.PI/2,1.025,(random()-.5)*.01),camera(j,0),camera(j,Math.PI/2))
for(const [name,rows] of Object.entries(paths)){
  for(const args of rows){
    stock.w.render(...args)
    for(const engine of [a,b]){
      engine.w.render(...args)
      for(const plane of ['color','depth'])if(!stock[plane].equals(engine[plane]))
        assert.fail(JSON.stringify({profile:engine===a?'r2':'b',plane,args}))
    }
  }
  console.log(name,rows.length,'RGBA + depth pairs matched the reference for R2 and B')
}
if(process.argv.includes('--bench')){
  // Warm Wasm, uncached renders, alternating execution order. Exclude JS Canvas and scheduling.
  for(const name of ['hello','jog','turn']){
    const cases=paths[name]
    const rows=name==='turn'?cases.slice(-1500):Array.from({length:1500},(_,i)=>cases[i%150])
    const measure=({w})=>{
      const start=performance.now()
      for(const args of rows)w.render(...args)
      return (performance.now()-start)*1000/rows.length
    }
    const samples=[]
    for(let i=0;i<10;i++)samples.push(i%2?[measure(b),measure(a)].reverse():[measure(a),measure(b)])
    console.log(name,'Node '+process.version+' uncached μs/render [R2,B] by pair',JSON.stringify(samples))
  }
}
