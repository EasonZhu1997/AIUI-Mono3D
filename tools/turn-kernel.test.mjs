// Explicit offline tests. Install misa-live and tools/ink-scenes from their
// lockfiles first. MONO3D_ALL=1 walks every row and the full 44/48 Hz orbit.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {buildTurn} from '../examples/characters/misa-eye-v3/turn-build.mjs'
import {checkTurnTable} from '../examples/characters/misa-eye-v3/turn-table.mjs'
import {Misa360} from '../examples/characters/misa-360/misa.js'
import {eyeSlice,source} from './ink-scenes/sources.mjs'
import {inspectPage,limit} from './ink-scenes/codec.mjs'
import {mountPage} from './ink-scenes/verify.mjs'
import {replaceTurn,turnPair} from './turn-page.mjs'
import {color,depth} from './raster-transfer-fixtures.mjs'

const full=process.env.MONO3D_ALL==='1'
const raw=profile=>readFileSync(new URL('../examples/characters/misa-eye-v3/'+
  (profile==='stock'?'misa-eye-v3':profile)+'.wasm',import.meta.url))
const open=bytes=>new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
const f=new Float32Array(1),bits=new Uint32Array(f.buffer)
function near(x,i){f[0]=x;bits[0]+=i;return f[0]}
const heap=(w,p,n)=>Buffer.from(w.memory.buffer,p,n)

test('one dictionary covers both scales, rejects corruption and leaves the original masks as an upper bound',()=>{
  const table=readFileSync(new URL('../examples/characters/misa-eye-v3/turn.bin',import.meta.url))
  const stats=checkTurnTable(table)
  assert.deepEqual([stats.words,stats.original,stats.kept],[153600,4383147,3988084])
  for(const off of [0,4799,4800,table.length-1]){
    const bad=Buffer.from(table)
    bad[off]^=1
    assert.throws(()=>checkTurnTable(bad))
  }
})

test('full-model and selected-module builders reject unknown profiles and incompatible flags',async()=>{
  for(const profile of [null,'b','toString','original','ids','buffered','r2-zoom',1,['r2']])
    await assert.rejects(buildTurn(profile),RangeError)
  for(const [name,opts] of [['b',{mask:true}],['stock',{mask:true}],['r2',{scan:1}],
    ['r2',{mask:'true'}],['r2',{mask:false,scan:false}]])
    await assert.rejects(buildTurn(name,opts),RangeError)
  for(const [profile,hz,first,trace] of [['b',44],['b',48],['r2',45],['r2',44,0],['r2',48,1,'true']])
    await assert.rejects(turnPair({profile},hz,first,trace),RangeError)
})

async function pageChecks(build,t){
  const measurement={reference48:true,trace:true,tag:'LONGSTART123456T'}
  const base=await source('eye-r2',{measurement})
  const trial=replaceTurn(base,build)
  assert.notEqual(base.info.module,trial.info.module)
  assert.equal(base.info.original,trial.info.original)
  const capped=await source('eye-r2',{measurement:{...measurement,shell:{turnHz:30}}})
  for(const [name,spec] of [['turn',trial],['turn-30',replaceTurn(capped,build)]]){
    const {size}=inspectPage(spec.page,name)
    assert(size<=limit)
    t.diagnostic(name+' '+size+' bytes, '+(limit-size)+' free')
  }
  assert.throws(()=>replaceTurn({...base,page:base.page+' '.repeat(limit)},build),/exceeds 128 KiB/)
  assert.throws(()=>replaceTurn({...base,page:base.page+base.page},build),/Expected one page boundary/)
  assert.throws(()=>replaceTurn({...base,kernel:trial.kernel},build))
  const pair=[]
  try{
    for(const spec of [base,trial])
      pair.push(await mountPage(spec,true,{epoch:1800000000000,noDataView:true}))
    const [a,b]=pair
    for(const t of [0,42101,48899,66333,83998]){
      if(t)for(const {host} of pair)host.wake(t)
      assert.equal(a.ctx.flushes,b.ctx.flushes)
      assert.equal(a.app.yaw,b.app.yaw)
      assert.deepEqual(a.ctx.bytes,b.ctx.bytes)
      assert(color(a.w).equals(color(b.w))&&depth(a.w).equals(depth(b.w)))
    }
    assert.equal(a.ctx.flushes,5)
  }finally{
    for(const {app,host} of pair){app.onHide();app.onUnload();assert(!host.timer&&!host.raf)}
  }
}

// Isolated mutable copies. At zoom 1 the original and trial both draw
// every face. Collapse unused triangles and overlay two identical sets
// of positions with different colours to exercise first-writer depth ties.
function triangles(a,b){
  const scale=352/2.55
  function prepare(w){
    const memory=w.memory.buffer,pose=new Int16Array(memory,w.pose(0),324)
    pose.fill(0);pose[0]=pose[5]=pose[10]=30000;pose[7]=10780
    heap(w,8208,869*28).fill(0)
    const indices=new Int32Array(memory,220000,3000)
    indices.fill(153600)
    for(let i=0;i<6;i++)indices[i]=153600+16*i
  }
  function draw(w,points,swap){
    for(let i=0;i<6;i++){
      const [x,y]=points[i%3],p=8208+28*i
      new Float32Array(w.memory.buffer,p,6).set([(x-240)/scale,(176-y)/scale,0,0,0,1])
      heap(w,p+26,2).writeUInt16LE((i<3)!==swap?[17,90,248][i%3]:32)
    }
    w.render(0,1,0,1,0,1,480,352)
  }
  prepare(a);prepare(b)
  for(const points of [
    [[200,176],[280,176],[240,196]], // horizontal top
    [[240,165],[280,176],[200,176]], // horizontal bottom
    [[220,1],[220,351],[241,170]],   // negative width, long edge
    [[240,100],[240.001,180],[240,250]], // large light gradient
    [[240,100],[240,180],[240,250]], // zero width
    [[240,176],[220,176],[250,176]], // zero height
    [[-1,175],[480,179],[240,352]],  // clipped
    [[220,176.00002],[287,175.99998],[280,206]]
  ]){
    let first
    for(const swap of [false,true]){
      draw(a,points,swap)
      draw(b,points,swap)
      assert(color(a).equals(color(b))&&depth(a).equals(depth(b)),'triangle '+points)
      if(!swap)first=Buffer.from(color(a))
      else if(points[0][0]===200)assert(!first.equals(color(a)),'first equal-depth face must win')
    }
  }
}

for(const profile of ['r2','stock','b'])test(profile+' exact frames, full orbit, fallback cameras, heap and traps',async t=>{
  const original=raw(profile),build=await buildTurn(profile,{comparisonOnly:profile==='b'})
  const a=open(original),b=open(build.bytes),stock=open(raw('stock'))
  assert.deepEqual(Object.keys(b),Object.keys(a))
  assert.equal(b.memory.buffer.byteLength,a.memory.buffer.byteLength)
  assert(!build.bytes.equals(original))
  const bytes=b.memory.buffer.byteLength
  for(const w of [a,b,stock])w.init()
  if(profile==='r2'){
    const bad=open(build.bytes)
    heap(bad,248384+4800,1)[0]^=1
    assert.throws(()=>bad.init(),WebAssembly.RuntimeError)
    await pageChecks(build,t)
  }
  const {kernel,track}=eyeSlice(profile),selected=build.replaceJog(kernel)
  assert(selected.subarray(-track.length).equals(track))
  const corrupt=Buffer.from(kernel)
  corrupt[corrupt.length-1]^=1
  assert.throws(()=>build.replaceJog(corrupt),/Unexpected Jog/)
  assert.throws(()=>build.replaceJog(original),/Unexpected Jog/)
  const jog=open(selected)
  jog.init()
  assert.equal(jog.memory.buffer.byteLength,bytes)
  let frames=0
  function equal(w,ref,label){
    assert(color(w).equals(color(ref)),'RGBA '+label)
    assert(depth(w).equals(depth(ref)),'depth '+label)
    assert(heap(w,153600,869*16).equals(heap(ref,153600,869*16)),'projection '+label)
  }
  function compare(row,x,y,z,c=1,d=0){
    const args=[row,x,y,c,d,z],save=frames%2===1
    const draw=w=>w.present?w.present(...args,save):w.render(...args,480,352)
    stock.render(...args,480,352)
    const p=draw(a)
    assert.equal(draw(b),p)
    equal(b,a,args)
    equal(b,stock,args)
    assert(heap(a,a.pose(row),648).equals(heap(b,b.pose(row),648)))
    if(a.present&&p){
      const n=p===74000?heap(a,p,16).readUInt32LE(8)*heap(a,p,16).readUInt32LE(12)*4:192*352*4
      if(p===74000)assert(heap(a,p,16).equals(heap(b,p,16)))
      else assert.equal(p,2540000)
      assert(n>0&&n<=192*352*4&&heap(a,2540000,n).equals(heap(b,2540000,n)))
    }
    if(row>=900&&row<1050){
      assert.equal(draw(jog),p)
      equal(jog,b,args)
    }
    frames++
  }
  for(const hz of [44,48]){
    const zoom=hz===44?1.025:.95
    for(let i=0;i<150;i+=full?1:7)compare(900+i,Math.cos(Math.PI/2),1,zoom)
    const total=15*hz
    for(let i=0;i<total;i+=full?1:7){
      const yaw=Math.PI/2+i/hz*(Math.PI*24/180)
      compare(900+Math.floor(i*60/hz+1e-6)%150,Math.cos(yaw),Math.sin(yaw),zoom)
    }
    // Every dictionary lookup, including pose/sector pairs never visited
    // by a constant-rate turn. Stay just inside alternate sector edges so
    // an axis-aligned pose cannot accidentally exercise the fixed mask.
    if(full&&profile==='r2')for(let k=0;k<32;k++)for(let i=0;i<150;i++){
      const yaw=(k+(i%2?.4999:-.4999))*Math.PI/16
      compare(900+i,Math.cos(yaw),Math.sin(yaw),zoom)
    }
    for(let j=0;j<8;j++)for(const ratio of [0,.09849140335716425,.3033466836073424,.5345111359507916,.8206787908286602,1])
      for(const i of [-1,0,1]){
        const r=ratio?near(ratio,i):0
        let x=1/Math.sqrt(1+r*r),y=r*x
        if(j&1)[x,y]=[y,x]
        if(j&2)x=-x
        if(j&4)y=-y
        compare(900+frames%150,x,y,zoom)
      }
    for(const z of [near(zoom,-1),zoom,near(zoom,1)])for(const radius of [.9999993,.9999996,1.0000004,1.0000007])
      compare(1024,.6*radius,.8*radius,z)
  }
  for(let row=0;row<1350;row+=full?1:37){
    const a=row*.017,p=Math.sin(row*.135)
    compare(row,Math.cos(a),Math.sin(a),[.0001,.95,1.025,1.55,4][row%5],Math.cos(p),Math.sin(p))
  }
  for(const row of [0,899,900,937,938,974,975,1012,1013,1049,1050,1349])
    for(const z of [.95,1.025])compare(row,.6,.8,z)
  for(const w of [a,b,stock,jog]){
    const old=w.memory.buffer
    w.memory.grow(0)
    assert.equal(old.byteLength,0)
    assert.throws(()=>w.memory.grow(1),RangeError)
  }
  compare(1049,0,-1,1.025)
  for(const size of [[1,1],[79,189],[479,351],[480,351],[479,352]]){
    const args=[1349,1,0,1,0,4,...size]
    assert.equal(a.render(...args),b.render(...args))
    equal(b,a,args)
  }
  for(const w of [a,b]){
    for(const k of [-1,1350,2147483647])assert.throws(()=>w.render(k,1,0,1,0,.95,480,352),WebAssembly.RuntimeError)
    for(const dims of [[0,1],[1,0],[-1,1],[481,352],[480,353]])
      assert.throws(()=>w.render(900,1,0,1,0,1,...dims),WebAssembly.RuntimeError)
  }
  for(const bad of [NaN,Infinity,-Infinity]){
    const invoke=w=>{
      try{return w.render(923,bad,0,1,0,1,480,352)}
      catch(e){assert(e instanceof WebAssembly.RuntimeError);return 'trap'}
    }
    const expected=invoke(a)
    assert.equal(invoke(b),expected)
    if(expected!=='trap')equal(a,b,'non-finite')
    const actor=new Misa360(b)
    assert.throws(()=>actor.frame(6,0,bad,0,.95),RangeError)
    assert.throws(()=>actor.frame(6,0,0,0,bad),RangeError)
  }
  compare(900,.8,.6,.95)
  assert.equal(b.memory.buffer.byteLength,bytes)
  triangles(a,b)
  t.diagnostic(JSON.stringify({profile,full,frames,heapBytes:bytes,wasm:build.bytes.length,selected:selected.length}))
})
