import test from 'node:test'
import assert from 'node:assert/strict'
import {deflateRawSync} from 'node:zlib'
import {buildNativeMisaGlb} from './native-misa-glb.mjs'
import {product} from '../lib/matrix.js'
import * as eye from '../examples/characters/misa-eye-v3/model.mjs'
import * as silk from '../examples/characters/misa-taichi/source.mjs'

function inspect(options,expected){
  const {glb:g,clips}=buildNativeMisaGlb(options)
  assert(Buffer.isBuffer(g)&&g.length<2_000_000)
  const size=g.readUInt32LE(12),d=JSON.parse(g.subarray(20,20+size))
  assert.deepEqual([0,4,8,16,20+size,24+size].map(i=>g.readUInt32LE(i)),
    [0x46546c67,2,g.length,0x4e4f534a,g.length-28-size,0x004e4942])
  assert.equal(d.buffers[0].byteLength,g.length-28-size)
  assert.deepEqual(clips,Object.keys(expected))
  assert.deepEqual(d.animations.map(a=>a.name),clips)
  const arrays=d.accessors.map(a=>{
    const v=d.bufferViews[a.bufferView],width={SCALAR:1,VEC3:3,VEC4:4,MAT4:16}[a.type]
    const Type={5121:Uint8Array,5123:Uint16Array,5126:Float32Array}[a.componentType]
    assert.equal(v.byteOffset%4,0)
    assert.equal(v.byteLength,width*a.count*Type.BYTES_PER_ELEMENT)
    assert(v.byteOffset+v.byteLength<=d.buffers[0].byteLength)
    const values=new Type(g.buffer,g.byteOffset+28+size+v.byteOffset,a.count*width)
    assert(values.every(Number.isFinite))
    return values
  })
  const rig=d.skins[0]
  assert.deepEqual(rig.joints,Array.from({length:27},(_,i)=>i+1))
  assert.deepEqual([17,26].map(i=>d.nodes[rig.joints[i]].name),['Thumb.R','Thumb.L'])
  assert.deepEqual(d.scenes[0].nodes,[0,28])
  assert(d.nodes[28].children.includes(rig.skeleton))
  const {attributes:attr,indices}=d.meshes[0].primitives[0]
  const positions=arrays[attr.POSITION],bones=arrays[attr.JOINTS_0],weights=arrays[attr.WEIGHTS_0]
  assert.equal(bones.length,positions.length/3*4)
  assert(bones.every((v,i)=>i%4===0?v<27:v===0))
  assert(weights.every((v,i)=>v===(i%4===0?1:0)))
  assert(arrays[attr.COLOR_0].some((v,i)=>i%3===1&&v>.3))
  // Mesh must cover a nontrivial area from both front and side.
  for(const {primitives} of d.meshes)for(const p of primitives){
    const a=arrays[p.attributes.POSITION],ix=arrays[p.indices]
    assert(ix.length%3===0&&ix.every(i=>i<a.length/3))
    if(p.indices!==indices)continue
    for(const x of [0,2]){
      let area=0
      for(let i=0;i<ix.length;i+=3){
        const u=ix[i]*3,v=ix[i+1]*3,w=ix[i+2]*3
        area+=Math.abs((a[v+x]-a[u+x])*(a[w+1]-a[u+1])-(a[w+x]-a[u+x])*(a[v+1]-a[u+1]))/2
      }
      assert(area>.3)
    }
  }
  for(const anim of d.animations){
    const [count,fps]=expected[anim.name]
    assert.deepEqual(anim.extras,{frames:count,fps})
    const targets=new Set()
    for(const {sampler,target:{node,path}} of anim.channels){
      assert(d.nodes[node]&&['translation','rotation','scale'].includes(path))
      const key=node+'/'+path
      assert(!targets.has(key))
      targets.add(key)
      const {input,output}=anim.samplers[sampler],times=arrays[input],out=arrays[output]
      assert.equal(out.length,times.length*(path==='rotation'?4:3))
      assert.equal(times[0],0)
      assert(times.every((x,i)=>!i||x>times[i-1]))
      assert(Math.abs(times.at(-1)-count/fps)<.00001)
      assert.deepEqual(d.accessors[input].max,[times.at(-1)])
      if(path==='rotation')for(let i=0;i<out.length;i+=4)
        assert(Math.abs(Math.hypot(out[i],out[i+1],out[i+2],out[i+3])-1)<1e-6)
    }
    assert(targets.size>20)
  }
  return {d,arrays,g,bones}
}

// Independent glTF sampler and forward kinematics, compared to source world
// transforms rather than trusting animation names or accessor metadata.
function world({d,arrays},anim,time){
  const pose=d.nodes.map(n=>({...n})),result=[]
  for(const {target:{node,path},sampler} of anim.channels){
    const {input,output,interpolation}=anim.samplers[sampler],t=arrays[input],v=arrays[output]
    let i=0
    while(i<t.length-1&&t[i+1]<=time+1e-6)i++
    const n=v.length/t.length,a=Array.from(v.slice(n*i,n*i+n))
    if(interpolation==='LINEAR'&&i<t.length-1){
      const b=v.slice(n*i+n,n*i+2*n),f=(time-t[i])/(t[i+1]-t[i])
      const cos=n===4?a.reduce((s,x,j)=>s+x*b[j],0):1
      const arc=cos<.999999?Math.acos(cos):0
      const u=arc?Math.sin((1-f)*arc)/Math.sin(arc):1-f,w=arc?Math.sin(f*arc)/Math.sin(arc):f
      pose[node][path]=a.map((x,j)=>u*x+w*b[j])
    }else pose[node][path]=a
  }
  function visit(i,parent){
    const {rotation:[x,y,z,w],translation:[a,b,c],scale:[u,v,s]=[1,1,1],children=[]}=pose[i]
    const local=[u*(1-2*y*y-2*z*z),v*2*(x*y-z*w),s*2*(x*z+y*w),a,
      u*2*(x*y+z*w),v*(1-2*x*x-2*z*z),s*2*(y*z-x*w),b,
      u*2*(x*z-y*w),v*2*(y*z+x*w),s*(1-2*x*x-2*y*y),c]
    result[i-1]=parent?product(parent,local):local
    for(const child of children)visit(child,result[i-1])
  }
  visit(d.skins[0].skeleton)
  return result
}

test('Eye benchmark uses the 60 Hz Jog palette, STEP turn, blink and 25 s loop',()=>{
  const data=inspect({bench:true},{Bench:[1500,60],Jog:[150,60]})
  const {d,arrays,bones}=data,[run,jog]=d.animations
  assert.deepEqual(Array.from(bones.filter((_,i)=>i%4===0)),eye.vertices.map(v=>v.bone))
  assert.deepEqual(Array.from(arrays[d.meshes[0].primitives[0].indices]),eye.idx)
  assert(run.samplers.every(s=>s.interpolation==='STEP'&&s.input===run.samplers[0].input))
  const angle=arrays[run.samplers[run.channels.find(c=>c.target.node===28).sampler].output]
  for(const [i,degrees] of [[0,90],[300,90],[750,270],[1200,450],[1500,450]])
    assert(Math.abs(angle[4*i+1]-Math.sin(degrees*Math.PI/360))<1e-6)
  const source=eye.clips()
  for(const i of [0,7,56,149,150,1117,1500]){
    const pose=world(data,run,i/60)
    for(let j=0;j<27;j++)for(let k=0;k<12;k++){
      const ref=source.readInt16LE((900+i%150)*648+j*24+k*2)/(k%4===3?10000:30000)
      assert(Math.abs(pose[j][k]-ref)<.0001)
    }
  }
  assert.deepEqual(world(data,jog,0),world(data,jog,2.5))
})

test('Eye and 360 select clips in order and reuse joint tracks across turns',()=>{
  const list=['Hello','March','Target','Knee','Curl','Open','Jog','Easy']
  for(const scene of ['eye','360']){
    const expected=Object.fromEntries(list.map(id=>[id,[id==='Easy'?300:150,60]]))
    const {d}=inspect({scene,turn:true},{...expected,...Object.fromEntries(list.map(id=>[id+'Turn',expected[id]]))})
    assert.equal(d.meshes.length,1)
    for(let i=0;i<8;i++)assert.deepEqual(d.animations[i].samplers.slice(0,-1),d.animations[i+8].samplers.slice(0,-1))
  }
  inspect({actions:['Jog']},{Jog:[150,60]})
  inspect({actions:['Easy','March'],loop:false},{Easy:[300,60],March:[150,60]})
})

test('Gym retains four sports for each outfit and shares turn data',t=>{
  const base={taichi:[9450,30],boxing:[72,48],jog:[150,60],rope:[30,60]}
  const expected={...base,...Object.fromEntries(Object.entries(base).map(([k,v])=>[k+'Turn',v]))}
  const frames=silk.motion()
  let bytes=0,peak=0
  for(const model of ['original','boxing','songfeng']){
    const data=inspect({scene:'gym',model},expected)
    const {g,d}=data
    bytes+=deflateRawSync(g).length
    assert.equal(d.nodes[29].name,'Rope')
    assert(d.animations[3].channels.some(c=>c.target.node===29&&c.target.path==='rotation'))
    for(const anim of d.animations){
      const track=(node,path)=>{
        const c=anim.channels.find(c=>c.target.node===node&&c.target.path===path)
        return data.arrays[anim.samplers[c.sampler].output]
      }
      const zoom=anim.name.startsWith('rope') ? .88 : 1
      assert(track(28,'scale').every(v=>Math.abs(v-zoom)<1e-6))
      const scales=track(29,'scale')
      assert(anim.name.startsWith('rope')?scales.every(x=>x>0):scales.every(x=>x===0))
      const turns=track(28,'rotation').filter((_,i)=>i%4===1)
      assert.equal(turns.some(x=>Math.abs(x)>.01),anim.name.endsWith('Turn'))
    }
    if(model==='original')for(let i=0;i<=9450;i+=45){
      const pose=world(data,d.animations[0],i/30)
      for(let j=0;j<27;j++){
        const ref=silk.row(frames,i,j)
        for(let k=0;k<12;k++)peak=Math.max(peak,Math.abs(pose[j][k]-ref[k]))
      }
    }
  }
  t.diagnostic('Gym combined DEFLATE bytes '+bytes+', sampled Tai Chi peak matrix error '+peak)
  assert(peak<.02)
  assert(bytes<2_000_000)
})

test('Tai Chi full loop and all original form boundaries',()=>{
  inspect({scene:'taichi'},{taichi:[9450,30]})
  const expected=Object.fromEntries(silk.clips.map(c=>[c.id,[c.frames-1,c.fps]]))
  inspect({scene:'taichi',actions:Object.keys(expected)},expected)
})

test('reject empty, duplicate, invalid or incompatible selections',()=>{
  for(const actions of [[],null,'Jog',[''],['Jog','Jog'],['unknown'],Array(1)])
    assert.throws(()=>buildNativeMisaGlb({actions}),/actions/)
  for(const options of [{scene:'x'},{model:'x'},{bench:true,scene:'gym'},{turn:1}])
    assert.throws(()=>buildNativeMisaGlb(options),/options/)
})
