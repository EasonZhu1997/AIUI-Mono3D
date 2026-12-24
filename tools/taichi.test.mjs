import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'
import {MisaTaiChi,formAt,formStarts,taichiFPS,taichiSeconds} from 'aiui-mono3d/misa-taichi'
import {clips,read,sha,mesh,vertices,idx,motion,row,count} from '../examples/characters/misa-taichi/source.mjs'
import {loadModel} from './glb/scene.mjs'
const {AnimationMixer,LoopOnce,Vector3}=createRequire(new URL('glb/package.json',import.meta.url))('three')
const open=(hd=false)=>{
  const file=import.meta.resolve(hd?'aiui-mono3d/misa-taichi-hd.wasm':'aiui-mono3d/misa-taichi.wasm')
  const module=new WebAssembly.Module(readFileSync(new URL(file)))
  assert.deepEqual(WebAssembly.Module.imports(module),[])
  const w=new WebAssembly.Instance(module).exports
  w.init();w.init()
  assert.deepEqual(Buffer.from(w.memory.buffer,8192,mesh.length),mesh)
  return w
}
const frames=motion()
const ui=JSON.parse(read('ui.json'))

test('Songfeng V3 • T24 source hashes, form times, languages and loop',()=>{
  for(const line of read('SHA256SUMS').toString().trim().split('\n')){
    const [hash,f]=line.split('  ')
    assert.equal(sha(read(f)),hash)
  }
  assert.deepEqual(clips.map(c=>c.start),formStarts)
  assert.deepEqual(clips.map(c=>c.name),ui.zh.names)
  assert.equal(taichiSeconds*taichiFPS,count)
  for(const [lang,labels] of Object.entries(ui)){
    assert.equal(labels.names.length,24)
    assert(labels.names.every(s=>s.trim()===s&&s.length>0))
    if(lang==='en'||lang==='fr')assert(!/\p{Script=Han}/u.test(JSON.stringify(labels)))
  }
  for(const [i,c] of clips.entries()){
    assert.equal(formAt(c.start),i)
    assert.equal(formAt(c.start+c.duration-1/30),i)
  }
  const a=new MisaTaiChi(open())
  assert.equal(sha(a.frame(0)),sha(a.frame(315)))
  for(const v of [-1,NaN,Infinity])assert.throws(()=>a.frame(v),RangeError)
  assert.throws(()=>a.wasm.sample(count),WebAssembly.RuntimeError)
})

test('All 9,450 poses • original world vertices, compression error and conservative all-yaw viewport bounds',t=>{
  const w=open(),hi=open(true)
  let max=0,radius=0,up=0,down=0,peakStep=0,checks=0
  const prev=new Float64Array(vertices.length*3)
  for(let i=0;i<=count;i++){
    const m=new Float32Array(w.memory.buffer,w.sample(i%count),324)
    const m2=new Float32Array(hi.memory.buffer,hi.sample(i%count),324)
    assert.deepEqual(m,m2)
    const ref=Array.from({length:27},(_,j)=>row(frames,i,j))
    for(let k=0;k<vertices.length;k++){
      const {bone,p}=vertices[k],a=ref[bone],j=12*bone,x=p[0],y=p[1],z=p[2]
      const X=m[j]*x+m[j+1]*y+m[j+2]*z+m[j+3]
      const Y=m[j+4]*x+m[j+5]*y+m[j+6]*z+m[j+7]
      const Z=m[j+8]*x+m[j+9]*y+m[j+10]*z+m[j+11]
      const dx=X-(a[0]*x+a[1]*y+a[2]*z+a[3])
      const dy=Y-(a[4]*x+a[5]*y+a[6]*z+a[7])
      const dz=Z-(a[8]*x+a[9]*y+a[10]*z+a[11])
      max=Math.max(max,Math.sqrt(dx*dx+dy*dy+dz*dz))
      const r=Math.sqrt(X*X+Z*Z),near=5.6/(5.6-r)
      assert(r<5.6)
      radius=Math.max(radius,5.6*r/Math.sqrt(5.6**2-r*r))
      up=Math.max(up,(Y-1.06)*near)
      down=Math.max(down,(1.06-Y)*near)
      if(i)peakStep=Math.max(peakStep,Math.sqrt((X-prev[3*k])**2+(Y-prev[3*k+1])**2+(Z-prev[3*k+2])**2))
      prev[3*k]=X;prev[3*k+1]=Y;prev[3*k+2]=Z
      checks++
    }
  }
  const bounds=scale=>[240-radius*scale,172-up*scale,240+radius*scale,172+down*scale]
  const web=bounds(141),ink=bounds(121)
  t.diagnostic(JSON.stringify({checks,maxMM:max*1000,peakStepMM:peakStep*1000,web,ink}))
  assert(max<.0016)
  assert(web[0]>480/7&&web[1]>0&&web[2]<480-480/7&&web[3]<352)
  assert(ink[1]>33&&ink[3]<326)
})
test('Each form moves, projects a full depth-tested silhouette and changes camera in both rasters',t=>{
  let samples=0,minPixels=1e9
  for(const hd of [false,true]){
    const scale=hd?2:1,w=open(hd),width=480*scale,height=352*scale
    for(const clip of clips){
      const set=new Set()
      for(const angle of [0,45,90,135,180,225,270,315]){
        for(const dt of [0,.75,clip.duration*.5,clip.duration-1/30]){
          const yaw=angle*Math.PI/180
          w.sample(Math.round((clip.start+dt)*30))
          const offset=w.render(Math.cos(yaw),Math.sin(yaw),hd?141:121)
          const pix=new Uint32Array(w.memory.buffer,offset,width*height)
          let n=0
          for(let k=0;k<pix.length;k++)if(pix[k])n++
          minPixels=Math.min(minPixels,n/(scale*scale))
          assert(n>4800*scale*scale)
          set.add(sha(pix))
          samples++
        }
      }
      assert(set.size>=24,clip.id)
    }
  }
  t.diagnostic(JSON.stringify({samples,minPixels}))
})
test('Animated GLB matches every original Songfeng world pose and all 857 vertices',async t=>{
  const {scene,animations}=await loadModel(read('Misa-TaiChi.glb'))
  assert.equal(animations.length,1)
  const clip=animations[0],mesh=scene.getObjectByName('Misa'),mixer=new AnimationMixer(scene)
  assert.equal(clip.name,'Songfeng')
  assert.equal(clip.duration,315)
  assert.equal(mesh.skeleton.bones.length,27)
  assert.equal(mesh.geometry.attributes.position.count,857)
  assert.deepEqual(Array.from(mesh.geometry.index.array),idx)
  const action=mixer.clipAction(clip).setLoop(LoopOnce,1)
  action.clampWhenFinished=true;action.play()
  const v=new Vector3()
  let peak=0,checks=0
  for(let i=0;i<=count;i++){
    mixer.setTime(i/30)
    scene.updateMatrixWorld(true)
    const rows=Array.from({length:27},(_,j)=>row(frames,i,j))
    for(let k=0;k<vertices.length;k++){
      const {bone,p}=vertices[k],a=rows[bone],x=p[0],y=p[1],z=p[2]
      mesh.getVertexPosition(k,v)
      const dx=v.x-(a[0]*x+a[1]*y+a[2]*z+a[3])
      const dy=v.y-(a[4]*x+a[5]*y+a[6]*z+a[7])
      const dz=v.z-(a[8]*x+a[9]*y+a[10]*z+a[11])
      peak=Math.max(peak,Math.sqrt(dx*dx+dy*dy+dz*dz))
      checks++
    }
  }
  t.diagnostic(JSON.stringify({checks,glbMaxMM:peak*1000}))
  assert(peak<.00015)
})
