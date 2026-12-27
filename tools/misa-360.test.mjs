import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {runInNewContext} from 'node:vm'
import {viewer} from '../examples/characters/misa-360/viewer.mjs'
import {Misa360,motions360,duration360} from 'aiui-mono3d/misa-360'
import {inspect,topology} from '../examples/characters/misa-360/inspect.mjs'
import {model,tracks} from '../examples/characters/misa-360/model.mjs'
const wasm=readFileSync(new URL(import.meta.resolve('aiui-mono3d/misa-360.wasm')))
const open=()=>new WebAssembly.Instance(new WebAssembly.Module(wasm),{}).exports
const hash=buf=>createHash('sha256').update(buf).digest('hex')

for(const eye of [false,true])test('offline '+(eye?'eye-v3':'360')+' holds pose on RAF rollback and resumes on the next sample',()=>{
  const nodes=new Map(),frames=[]
  let pending
  const ctx={createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
    putImageData(image){frames.push(hash(image.data))}}
  const element=()=>({children:[],style:{},setAttribute(){},getContext:()=>ctx,
    append(child){this.children.push(child)},replaceChildren(){this.children=[]}})
  const get=id=>{
    if(!nodes.has(id))nodes.set(id,element())
    return nodes.get(id)
  }
  const frame=now=>{
    const callback=pending
    pending=null
    callback(now)
    assert.equal(typeof pending,'function')
    return get('time').value
  }
  const script=viewer(eye).split('<script>')[1].split('</script>')[0]
  runInNewContext(script,{atob,navigator:{language:'zh'},matchMedia:()=>({matches:false}),
    document:{documentElement:{},getElementById:get,createElement:element,querySelector:get,addEventListener(){}},
    requestAnimationFrame(fn){assert(!pending,'one queued frame');pending=fn}})
  assert.equal(frame(725),0)
  assert.equal(frame(750),1)
  assert.equal(frame(0),1)
  assert.equal(frames[1],frames[2])
  assert.equal(frame(25),3)
  get('clips').children[6].onclick()
  assert.equal(frame(50),1)
  get('pause').onclick()
  assert.equal(frame(75),1)
  const count=frames.length
  assert.equal(frame(-675),1)
  assert.equal(frame(-650),1)
  assert.equal(frames.length,count)
  get('pause').onclick()
  assert.equal(frame(-625),3)
  assert.equal(frame(-600),4)
  assert.equal(frames.length,count+2)
  ctx.putImageData=()=>{throw Error('canvas write failed')}
  assert.throws(()=>frame(-575),/canvas write failed/)
  assert.equal(pending,null)
})
test('1,000 faces and paired body, hair, shoe, hand and eyeglass edges',()=>{
  const r=topology()
  assert.equal(r.joints,27)
  assert.equal(r.triangles,1000)
  assert(r.solidParts.includes('glasses'))
  const w=open()
  for(const [offset,buffer] of [[8192,model()],[1664000,tracks()]])
    assert.equal(hash(new Uint8Array(w.memory.buffer,offset,buffer.length)),hash(buffer))
})
test('8 clips render, advance and loop across all camera quadrants',()=>{
  const actor=new Misa360(open())
  for(let i=0;i<motions360.length;i++){
    const frame=(t,a)=>hash(actor.frame(i,t,a))
    const front=frame(0,0)
    assert.notEqual(front,frame(.55,0))
    assert.equal(front,frame(duration360(i),0))
    assert.equal(new Set([0,1,2,3].map(n=>frame(.23,Math.PI*n/2))).size,4)
  }
  const results=inspect()
  assert.equal(results.first,null,JSON.stringify(results))
  assert.equal(results.frames,540)
})
test('paint reuses a frame, checks bounds and respects the selected viewport',()=>{
  let created=0,painted=0
  const ctx={createImageData(w,h){created++;return {data:new Uint8Array(w*h*4)}},
    putImageData(pic,x,y){assert.equal(x,7);assert.equal(y,6);assert(pic.data.some(x=>x>0));painted++}}
  const actor=new Misa360(open(),196,256)
  actor.paint(ctx,1,.1,Math.PI,.17,1,7,6)
  actor.paint(ctx,3,1.3,-Math.PI,-.17,1,7,6)
  assert.deepEqual([created,painted],[1,2])
  for(const args of [[-1,1],[8,0],[1,NaN],[1,0,Infinity],[0,-1],[1,0,0,0,0]])
    assert.throws(()=>actor.frame(...args),RangeError)
  assert.throws(()=>new Misa360(open(),481),RangeError)
  assert.throws(()=>open().pose(1350),WebAssembly.RuntimeError)
})
