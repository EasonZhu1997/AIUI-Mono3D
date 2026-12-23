import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {Misa360,motions360,duration360} from '../misa-360/misa.js'
import {inspect} from '../misa-360/inspect.mjs'
import {groups,idx,vertices,model,clips,slotToJoint} from './model.mjs'

const wasm=readFileSync(new URL('./misa-eye-v3.wasm',import.meta.url))
const module=new WebAssembly.Module(wasm)
const open=()=>new Misa360(new WebAssembly.Instance(module,{}).exports)
const positions=bone=>vertices.filter(v=>v.bone===bone)
const key=v=>v.p.slice(0,3).join(',')
const ring=positions(3).filter(v=>v.tone===16)

test('1,000 distinct non-degenerate triangles and 27 active joints in 28 slots',()=>{
  const faces=new Set()
  for(let i=0;i<idx.length;i+=3){
    const triangle=idx.slice(i,i+3).map(k=>vertices[k])
    const [a,b,c]=triangle
    assert(a.bone===b.bone&&a.bone===c.bone)
    const [x,y,z]=b.p.map((n,k)=>n-a.p[k]),[u,v,w]=c.p.map((n,k)=>n-a.p[k])
    assert(Math.hypot(y*w-z*v,z*u-x*w,x*v-y*u)>1e-10)
    faces.add(a.bone+'|'+triangle.map(key).sort().join('|'))
  }
  assert.equal(faces.size,1000)
  assert.equal(new Set(idx).size,869)
  assert.deepEqual([...new Set(vertices.map(v=>v.bone))].sort((a,b)=>a-b),Array.from({length:27},(_,j)=>j))
  assert.deepEqual([slotToJoint.length,slotToJoint[17],slotToJoint[26],slotToJoint[27]],[28,null,17,26])
  for(const eye of [0,1])assert.deepEqual(groups.filter(g=>g[0]===eye).map(g=>g[3].length/3),[6,10,4,3])
  for(const arm of [8,15])assert.deepEqual(groups.filter(g=>g[0]===arm).map(g=>g[1]),[198])
  assert.deepEqual(groups.filter(g=>g[1]===16).map(g=>[g[0],g[3].length/3]),[[3,12]])
  const seam=new Set(positions(3).filter(v=>v.tone!==16).map(key))
  assert.equal(ring.length,12)
  assert(ring.every(v=>seam.has(key(v))))
})

test('the loaded Wasm contains this mesh and its complete animation table',()=>{
  const {memory}=open().wasm
  for(const [at,bytes] of [[8192,model()],[1664000,clips()]])
    assert(bytes.equals(new Uint8Array(memory.buffer,at,bytes.length)))
  const actor=open()
  for(const i of motions360.keys()){
    const first=actor.frame(i,0).slice()
    assert(first.some(n=>n>0))
    assert.notDeepEqual(actor.frame(i,.6),first)
    assert.deepEqual(actor.frame(i,duration360(i)),first)
  }
})

test('both pupils, glints and the right index ring contribute pixels at 0° and ±45°',()=>{
  const actor=open()
  for(const [bone,tone,skip] of [[0,14,0],[1,14,0],[0,255,8],[1,255,8],[3,16,0]]){
    // Only the second white group is the glint. Change its luminance in a
    // separate instance and compare the visible pixels after depth testing.
    const probe=open(),memory=new DataView(probe.wasm.memory.buffer)
    const ids=vertices.flatMap((v,i)=>v.bone===bone&&v.tone===tone?[i]:[]).slice(skip)
    for(const i of ids)memory.setUint16(8192+16+28*i+26,tone===255?4:255,true)
    for(const yaw of [-Math.PI/4,0,Math.PI/4]){
      const draw=a=>a.frame(0,40/60,yaw)
      assert.notDeepEqual(draw(actor),draw(probe),'Invisible detail on joint '+bone)
    }
  }
})

test('eye sockets stay fixed and the ring clears the other digits, palm and forearm in 1,350 poses',()=>{
  const actor=open()
  const parts=[4,5,6,7,8,17].map(positions)
  for(let frame=0;frame<1350;frame++){
    actor.frame(Math.min(7,Math.floor(frame/150)),(frame<1050?frame%150:frame-1050)/60)
    const m=new Float32Array(actor.wasm.memory.buffer,4096,26*12)
    const world=({bone,p})=>[0,4,8].map(r=>{
      const b=bone*12+r
      return p[0]*m[b]+p[1]*m[b+1]+p[2]*m[b+2]+m[b+3]
    })
    for(const eye of [0,1]){
      const socket=world({bone:2,p:[eye ? .162 : -.162,-.115,.302]})
      const center=world({bone:eye,p:[0,0,0]})
      assert(Math.hypot(...center.map((n,j)=>n-socket[j]))<.0002,'Eye drift at frame '+frame)
    }
    // Any disjoint pair of projected intervals proves geometric separation.
    // Compare along the hand axes and oblique directions around the knuckle.
    const axis=(bone,x,y,z)=>[0,4,8].map(i=>{
      const r=bone*12+i
      return x*m[r]+y*m[r+1]+z*m[r+2]
    })
    const axes=[[0,0,1],[0,1,0],[0,1,1],[0,3,1],[1,-1,0],[1,-3,2],[1,-1,1]]
      .map(direction=>axis(7,...direction))
    axes.push(axis(8,0,1,0))
    const band=ring.map(world)
    for(const part of parts){
      const points=part.map(world)
      assert(axes.some(([x,y,z])=>{
        const project=p=>p[0]*x+p[1]*y+p[2]*z
        const a=band.map(project),b=points.map(project)
        return Math.min(...a)>Math.max(...b)||Math.min(...b)>Math.max(...a)
      }),'Check frame '+frame+' and joint '+part[0].bone)
    }
  }
})

test('16 views of all 8 clips at 480 × 352',t=>{
  const result=inspect(true,wasm)
  t.diagnostic(JSON.stringify(result))
  assert.equal(result.frames,21600)
  assert.equal(result.clipped,0)
  assert.equal(result.gaps,0)
})

test('standalone player and AIUI page both embed the eye-v3 module',t=>{
  const dir=mkdtempSync(join(tmpdir(),'misa-eye-v3-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const html=join(dir,'player.html'),app=join(dir,'agent')
  const run=(file,...args)=>execFileSync(process.execPath,[fileURLToPath(new URL(file,import.meta.url)),'--eye-v3',...args])
  run('../misa-360/preview.mjs',html)
  const text=readFileSync(html,'utf8')
  assert.match(text,/<title>Misa eye-v3/)
  assert(text.includes(wasm.toString('base64')))
  assert.doesNotMatch(text,/__[A-Z_]+__|<script[^>]+src=/)
  run('../../../tools/misa-360.mjs',app,'zh')
  assert(readFileSync(join(app,'assets/misa360.wasm')).equals(wasm))
  assert.match(readFileSync(join(app,'pages/index/index.ink'),'utf8'),/navigationBarTitleText":"Misa eye-v3/)
  assert.equal(JSON.parse(readFileSync(join(app,'app.json'))).agentName,'Misa eye-v3 ZH')
})
