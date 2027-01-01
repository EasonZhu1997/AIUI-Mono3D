import test from 'node:test'
import assert from 'node:assert/strict'
import {createTubes} from '../../lib/tubes.js'
import {transform} from '../../lib/matrix.js'
import {drawDepthSegment} from '../../lib/lighting-lines.js'
import {createDepthTubes,drawDepthTube,tubeBytes} from '../../lib/depth-tubes.js'
import {fixture,identity,rect,samples} from './fixture.mjs'

const vertices=12000
const rod={vertices,from:[-.5,0,-2],to:[.5,0,-2],green:202,width:.25}
const ribbon={vertices,from:[0,-1,-1.9375],to:[0,1,-1.9375],green:125,width:.1}
function bytes(a){return new Uint8Array(a.buffer,a.byteOffset,a.byteLength)}
function same(a,b){assert.equal(Buffer.compare(bytes(a),bytes(b)),0)}

// Independently construct the horizontal, capped rod as a regular mesh.
// Longitude runs around X. Only the stock projection and raster are shared.
function referenceRod(r){
  const xyzg=[-.625,0,-2,202],ix=[]
  for(let h=0;h<6;h++){
    const t=[-60,-30,0,0,30,60][h]*Math.PI/180
    for(let j=0;j<12;j++){
      const u=j*Math.PI/6
      xyzg.push((h<3?-.5:.5)+Math.sin(t)/8,Math.cos(t)*Math.cos(u)/8,
        -2+Math.cos(t)*Math.sin(u)/8,202)
      const a=1+h*12+j,b=j===11?a-11:a+1
      if(h===0)ix.push(0,b,a)
      if(h===5)ix.push(a,b,73)
      else ix.push(a,b,b+12,a,b+12,a+12)
    }
  }
  xyzg.push(.625,0,-2,202)
  new Float32Array(r.memory.buffer,30000,xyzg.length).set(xyzg)
  new Uint16Array(r.memory.buffer,32000,ix.length).set(ix)
  r.draw({vertices:30000,count:74,indices:32000,length:ix.length},identity,256)
}

for(const scale of [1,2]){
  test('silhouette samples match the full two-sided capsule at '+scale+'x',async()=>{
    // Camera-space segments from the four rings at frames 94 and 43.
    // A back face wins at a shared vertex in the first, an edge in the second.
    const input=scale===1?
      {from:[.565442145,-.27384454,-4.37129879],to:[.622234285,-.1950953,-4.43508148],width:.066}:
      {from:[-.405306548,.458763152,-4.16698217],to:[-.504644871,.355965495,-4.11708593],width:.042}
    const r=await fixture(),ref=await fixture()
    const both=ref.draw.bind(ref),draw=r.draw.bind(r)
    ref.draw=(mesh,m,f)=>both({...mesh,length:144*3,solid:0},m,f)
    r.draw=(mesh,m,f)=>{
      assert.equal(mesh.solid,144*3)
      assert(mesh.length>mesh.solid&&mesh.length<2*mesh.solid)
      draw(mesh,m,f)
    }
    for(const target of [r,ref]){
      target.begin(scale)
      assert(drawDepthTube(target,{vertices,...input},identity,1110.9))
    }
    assert.equal(r.finish(),ref.finish())
    const a=samples(r),b=samples(ref)
    assert(b.depth[scale===1?250*480+390:132*960+220]>0)
    same(r.pixels,ref.pixels)
    same(a.depth,b.depth)
    same(a.green,b.green)
  })

  test('a near-clipped open tube and a zero-length link stay two-sided at '+scale+'x',async()=>{
    const r=await fixture(),draw=r.draw.bind(r)
    let calls=0
    r.draw=(mesh,m,f)=>{
      assert.equal(mesh.solid,0)
      calls++
      draw(mesh,m,f)
    }
    for(const [from,to,width] of [[[0,0,.02],[0,0,-.45],.46],[[0,0,-1],[0,0,-1],.05]]){
      r.begin(scale)
      assert(drawDepthTube(r,{vertices,from,to,width},identity,256))
      assert(r.finish()>0)
      assert(samples(r).depth[scale*(176*480*scale+240)]>0)
    }
    assert.equal(calls,2)
  })

  test('tube front, sides and caps match a separate mesh, cutting a line and sheet at '+scale+'x',async()=>{
    const r=await fixture(),ref=await fixture()
    const background=t=>rect(t,100,50,280,236,2.25,29)
    const line=t=>drawDepthSegment(t,ribbon,identity,256)
    const tube=t=>drawDepthTube(t,rod,identity,256)
    ref.begin(scale);background(ref);line(ref);referenceRod(ref)
    const lit=ref.finish()
    for(const order of [[background,tube,line],[line,background,tube],[tube,line,background]]){
      r.begin(scale)
      for(const draw of order)draw(r)
      assert.equal(r.finish(),lit)
      same(r.pixels,ref.pixels)
      const a=samples(r),b=samples(ref)
      same(a.depth,b.depth)
      same(a.green,b.green)
      const at=(x,y)=>scale*(y*480*scale+x)
      // At y=176 the projected tube surface is nearer than the line.
      // A midpoint sort at z=2 puts the line in front over the whole tube.
      assert.equal(a.green[at(240,176)],202)
      assert.equal(a.green[at(240,191)],125)
      assert.equal(a.green[at(167,176)],202) // beyond flat cap
      assert.equal(a.green[at(150,176)],29)
      for(let j=0;j<6*scale;j++){
        const y=(j+.5)/scale
        const expected=(1-Math.tan(Math.PI/12)*y/256)/1.875
        assert(Math.abs(a.depth[at(240,176)+480*scale*j]-expected)<2e-6)
      }
    }
  })

  test('queued closed paths preserve 3DoF, order, transparent ties and memory growth at '+scale+'x',async()=>{
    const r=await fixture(),ref=await fixture()
    const pass={tubes:(n,l,v)=>createDepthTubes(pass,n,l,v),
      tube:(s,m,f)=>drawDepthTube(r,s,m,f)}
    const tubes=createTubes(3,256,{depth:pass,vertices})
    const points=[-3,0,0,3,0,0,.5,1,.5],matrix=transform(0,0,-2,.06,.04,.07)
    tubes.begin()
    tubes.path(points,matrix,.125,0,true)
    assert.throws(()=>tubes.path(points,matrix,.25),/capacity/)
    r.memory.grow(1)
    for(const target of [r,ref]){
      target.begin(scale)
      if(target===r)assert.equal(tubes.draw(),3)
      else for(let i=0;i<3;i++){
        const at=i*3,next=(at+3)%9
        drawDepthTube(ref,{...rod,from:points.slice(at,at+3),to:points.slice(next,next+3),
          width:.125,green:0},matrix,256)
      }
    }
    tubes.begin()
    tubes.path(points,matrix,.125,240,true)
    tubes.draw() // strict ties preserve the zero-colour occluder
    for(const target of [r,ref])rect(target,0,0,480,352,4,84)
    assert.equal(r.finish(),ref.finish())
    same(r.pixels,ref.pixels)
    same(samples(r).depth,samples(ref).depth)
    const z=samples(r).depth
    for(const x of [0,479])assert(z.some((d,i)=>i%(480*scale)===x*scale&&d>.25))
  })

  test('clip capsule faces at the near plane and handle end-on and zero-length links at '+scale+'x',async()=>{
    const r=await fixture()
    for(const [from,to] of [
      [[-.15,0,.05],[.5,0,-1]],[[0,0,-.25],[0,0,-4]],[[0,0,-1],[0,0,-1]]]){
      r.begin(scale)
      assert(drawDepthTube(r,{...rod,from,to,width:.05},identity,256))
      assert(r.finish()>0)
      const z=samples(r).depth
      assert(z.every(d=>Number.isFinite(d)&&d>=0&&d<1/.14+.001))
      assert(z[(176*480*scale+240)*scale]>0)
      if(from[2]>0)assert(z.some(d=>d>7))
    }
    r.begin(scale)
    assert(!drawDepthTube(r,{...rod,from:[0,0,.5],to:[0,0,.1]},identity,256))
    assert.equal(r.finish(),0)
  })
}

test('invalid or overlapping tube reservations do not modify any shared memory',async()=>{
  const r=await fixture(),draw=(s,m=identity,l=256)=>drawDepthTube(r,{...rod,...s},m,l)
  assert.throws(()=>draw({}),/begin/)
  r.begin(2)
  const data=new Uint8Array(r.memory.buffer),before=data.slice()
  for(const v of [-1,12001,r.scratch-tubeBytes+4,r.scratch,r.out,data.length-4])
    assert.throws(()=>draw({vertices:v}),RangeError)
  for(const s of [{width:0},{from:[0,0,NaN]},{green:256},{to:[1e31,0,-1]}])
    assert.throws(()=>draw(s),RangeError)
  assert.throws(()=>draw({},transform(Infinity)),RangeError)
  same(data,before)
  const tubes=createDepthTubes({tube:()=>{}},5,256,vertices)
  tubes.path([...rod.from,...rod.to],identity,.25)
  assert.throws(()=>tubes.path([...rod.from,...rod.to,0,0,NaN],identity,.25),RangeError)
  assert.equal(tubes.draw(),1)
})
