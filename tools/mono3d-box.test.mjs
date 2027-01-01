import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createMeshStage} from 'aiui-mono3d/stage/mesh'
import {loadMono3D,focalFor,workBytes,pixelBytes} from '../lib/mono3d.js'
import {transform,product} from '../lib/matrix.js'
import {transferStage,view} from './raster-transfer-fixtures.mjs'

const kernel=readFileSync(new URL('../assets/mono3d.wasm',import.meta.url))
const lens=focalFor()
const scratch=65536,out=scratch+workBytes(2)
const pages=Math.ceil((out+pixelBytes)/65536)

// Deterministic generator, no Math.random.
function rng(seed){return()=>((seed=Math.imul(seed^seed>>>15,2246822519)+1013904223|0)>>>0)/4294967296}

async function open(box){
  const memory=new WebAssembly.Memory({initial:pages+1,maximum:pages+1})
  const renderer=await loadMono3D(kernel,memory,scratch,out)
  if(box)renderer.boxClear(true,box===true?2048:box)
  return renderer
}
function mesh(random,triangles,spread=1.2){
  const count=triangles*3,vertices=new Float32Array(count*4),indices=new Uint16Array(count)
  for(let i=0;i<count;i++){
    vertices.set([(random()-.5)*spread,(random()-.5)*spread,(random()-.5)*spread,40+random()*215],i*4)
    indices[i]=i
  }
  return {vertices,indices,count,length:count}
}
const slots={vertices:4096,indices:32768}
function draw(renderer,m,matrix){
  const buffer=renderer.memory.buffer
  new Float32Array(buffer,slots.vertices,m.vertices.length).set(m.vertices)
  new Uint16Array(buffer,slots.indices,m.length).set(m.indices)
  renderer.begin(2)
  renderer.draw({vertices:slots.vertices,count:m.count,indices:slots.indices,solid:0,length:m.length},matrix,lens)
  renderer.finish()
  return renderer.pixels
}
const planes=r=>new Uint8Array(r.memory.buffer,scratch,workBytes(2))

test('box clear gives byte-identical output and scratch planes over varied frames',async()=>{
  const full=await open(false),boxed=await open(true),random=rng(7)
  const small=mesh(random,12,.5),wide=mesh(random,30,6),many=mesh(random,200,2)
  let narrow=0,rows=0
  for(let i=0;i<120;i++){
    const m=i%9===4?wide:i%17===16?many:small
    // Some frames are fully off screen or behind the camera.
    const z=i%11===10?3:i%13===12?-30:-3
    const matrix=product(transform(0,0,0,0,0,0),transform((random()-.5)*2,(random()-.5)*1.4,z,random()*3,random()*3,random()))
    const a=draw(full,m,matrix),b=draw(boxed,m,matrix)
    assert(Buffer.from(a.buffer,a.byteOffset,a.byteLength).equals(Buffer.from(b.buffer,b.byteOffset,b.byteLength)),'pixels '+i)
    assert(Buffer.from(planes(full)).equals(Buffer.from(planes(boxed))),'scratch '+i)
    // Every lit pixel row is inside the reported band.
    const band=boxed.litRows()
    if(band){
      if(band.bottom-band.top<352)narrow++
      rows+=band.bottom-band.top
      for(let y=0;y<352;y++){
        if(y>=band.top&&y<band.bottom)continue
        const line=Buffer.from(b.buffer,b.byteOffset+y*1920,1920)
        assert(!line.some(Boolean),'lit pixel outside band row '+y+' frame '+i)
      }
    }
  }
  assert(narrow>40,'box rarely narrower than the frame: '+narrow)
  assert(boxed.fillBytes>0&&boxed.fillBytes<full.fullClears*workBytes(2))
  assert.equal(boxed.fullClears,1,'only the first frame needs the full clear')
})

test('unknown state falls back to the full clear: buffer replacement, vertex limit, rejected draw, scale 1 and disabling',async()=>{
  const full=await open(false),boxed=await open(true),random=rng(11)
  const m=mesh(random,10,.6),matrix=transform(0,0,-3,.3,.4,.1)
  draw(full,m,matrix);draw(boxed,m,matrix)
  assert.equal(boxed.fullClears,1)
  // Replacing the buffer must not trust the old dirty rows.
  boxed.memory.grow(0)
  const a=draw(full,m,matrix),b=draw(boxed,m,matrix)
  assert.deepEqual(Buffer.from(b),Buffer.from(a))
  assert.equal(boxed.fullClears,2)
  // A mesh above the vertex limit clears every row next frame, still identical.
  const limited=await open(8)
  const big=mesh(random,20,1)
  draw(limited,big,matrix);draw(limited,big,matrix)
  const rows=limited.litRows()
  assert.deepEqual(rows&&rows.bottom-rows.top,352)
  // A draw rejected before the kernel runs leaves the planes untouched, so the rows stay known.
  const spare=await open(true)
  draw(spare,m,matrix)
  spare.begin(2)
  assert.throws(()=>spare.draw({vertices:slots.vertices,count:m.count,indices:slots.indices,solid:0,length:m.length},matrix,NaN),RangeError)
  spare.finish()
  const before=spare.fullClears
  draw(spare,m,matrix)
  assert.equal(spare.fullClears,before)
  // Scale 1 and disabling use the ordinary path.
  const one=await open(true)
  one.begin(1);one.finish()
  assert.equal(one.litRows(),null)
  boxed.boxClear(false)
  assert.equal(boxed.litRows(),null)
  assert.throws(()=>boxed.boxClear(true,0),RangeError)
  assert.throws(()=>boxed.boxClear(true,70000),RangeError)
})

test('default renderers are unchanged by the option',async()=>{
  const r=await open(false)
  assert.equal(r.boxed,false)
  assert.equal(r.litRows(),null)
  draw(r,mesh(rng(3),5),transform(0,0,-3,0,0,0))
  assert.equal(r.fillBytes,0)
})

// Review finding: a 1x pass or a 1x cache hit between two 2x frames wrote the shared
// depth planes without the 2x row tracking noticing, so the next 2x frame was not fully cleared.
test('2x after a 1x cache hit clears fully and matches the full-clear path',async()=>{
  const {RasterCache}=await import('../lib/raster-cache.js')
  async function run(box){
    const memory=new WebAssembly.Memory({initial:70,maximum:71})
    const r=await loadMono3D(kernel,memory,65536,65536+workBytes(2))
    const cache=new RasterCache(),frame={serial:0,poseKey:Uint8Array.of(42)}
    const state={camera:[0,1,2],geometry:1,material:1,lighting:1,depthState:1,generation:1}
    if(box)r.boxClear(true)
    const triangle=(renderer,m=transform())=>{
      new Uint16Array(memory.buffer,8192,3).set([0,1,2])
      new Float32Array(memory.buffer,4096,12).set([-.5,-.25,-2,211,.5,-.25,-2,211,0,.35,-2,211])
      renderer.draw({vertices:4096,indices:8192,count:3,length:3},m,500)
    }
    r.renderPose(cache,frame,state,triangle)
    r.begin(2);r.finish()
    assert.equal(r.renderPose(cache,frame,state,triangle).hit,true)
    r.begin(2);triangle(r,transform(-.5,.55,-.2));r.finish()
    return Buffer.from(r.pixels)
  }
  const reference=await run(false),boxed=await run(true)
  assert(reference.equals(boxed))
})

for(const [scale,tone] of [[1,200],[1,0],[2,200],[2,0]]){
  test(`mesh prefix restores and box clear match full redraw after camera moves (${scale}x, tone ${tone})`,async t=>{
    const camera={matrix:transform(0,0,-3),focal:280}
    const sheet=(y,g)=>({mesh:{indices:new Uint16Array([0,1,2]),
      vertices:new Float32Array([-.3,y-.2,0,g, .3,y-.2,0,g, 0,y+.2,0,g])}})
    // The prefix and suffix occupy disjoint rows. Even a zero-tone prefix writes depth.
    const layers=[sheet(.9,tone),sheet(-.9,120)]
    async function setup(box,prefix){
      const renderer=await open(box),ctx=transferStage(false)
      const stage=createMeshStage(ctx,{renderer,start:4096,end:scratch,scale,camera,layers,
        batch:true,prefixCache:prefix?{layers:1}:undefined})
      t.after(()=>stage.dispose())
      const depthBytes=pixelBytes*scale*scale
      return {stage,renderer,box,prefix,upload:view(ctx.pixels),rgba:view(renderer.pixels),
        depth:Buffer.from(renderer.memory.buffer,scratch,depthBytes),
        intensity:scale===2&&Buffer.from(renderer.memory.buffer,scratch+depthBytes,pixelBytes)}
    }
    const full=await setup(false,false)
    const variants=[await setup(true,false),await setup(false,true),await setup(true,true)]
    const planes=['upload','rgba','depth']
    if(scale===2)planes.push('intensity')
    let i=0
    // Hold through consecutive hits, move horizontally, then move the suffix offscreen.
    // End with three successive camera changes so row tracking must resume.
    for(const [x,y,count] of [[0,0,5],[1.2,0,5],[1.2,-1.5,7],[-1.2,0,1],[0,.5,1],[0,0,1]]){
      camera.matrix=transform(x,y,-3)
      for(let j=0;j<count;j++,i++){
        const frame={elapsedMs:i*25}
        assert(full.stage.draw(frame))
        for(const v of variants){
          assert(v.stage.draw(frame))
          for(const key of planes){
            assert(v[key].equals(full[key]),`${key} frame ${i} box=${v.box} prefix=${v.prefix}`)
          }
        }
      }
    }
    for(const {stage,renderer,box,prefix} of variants){
      const hits=prefix?stage.stats().prefix.hits:0
      if(prefix)assert.equal(hits,8) // 2 + 2 + 4 after three matching frames per hold
      if(box&&scale===2){
        assert(renderer.fillBytes>0)
        assert.equal(renderer.fullClears,1+hits)
        assert(renderer.litRows())
      }
    }
  })
}
