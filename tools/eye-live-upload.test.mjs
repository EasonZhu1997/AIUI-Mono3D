import test from 'node:test'
import assert from 'node:assert/strict'
import {Clock,eyeKernel} from './playback-fixtures.mjs'
import {Misa360} from '../examples/characters/misa-360/misa.js'
import {createEyePlayback} from '../examples/characters/misa-eye-v3/playback.js'
import {color,depth,transferStage,view,planeBytes} from './raster-transfer-fixtures.mjs'

class Alias {
  constructor(data,w,h){Object.assign(this,{data,w,h})}
}
const surface={exclusive:true,synchronous:true,ImageData:Alias}
const stock=()=>eyeKernel('misa-eye-v3')
const low=[0,1,0,2].map((id,i)=>({id,durationMs:400,offsetMs:i===2?750:0}))
function verify(ctx,ref,source,f,r,mix){
  const target=f.from??f
  const mixed=f.from&&(f.from.mixed||f.weight>0)
  if(mixed)new Int16Array(ref.wasm.memory.buffer,ref.wasm.pose(0),324).set(r.poseKey)
  const expected=view(ref.frame(mixed?0:target.clip.id,mixed?0:target.row/60,f.yaw,f.pitch,f.zoom))
  const w=mixed?mix:source
  assert(view(ctx.pixels).equals(expected))
  assert(color(w).equals(expected))
  assert(depth(w).equals(depth(ref.wasm)))
}

for(const name of ['misa-eye-v3','r2','b'])test(name+' synchronous owner borrows only the current heap during live uploads and mixed poses',()=>{
  const host=new Clock(),ctx=transferStage(),w=eyeKernel(name),ref=new Misa360(stock()),blendWasm=stock()
  const put=ctx.putImageData
  let f,r,aliases=0
  ctx.putImageData=(pic,x,y)=>{
    if(pic instanceof Alias){
      aliases++
      assert([w.memory.buffer,blendWasm.memory.buffer].includes(pic.data.buffer))
    }
    put(pic,x,y)
  }
  const p=createEyePlayback(ctx,w,{host,hz:40,surface,liveOnly:true,turn:.4,blendWasm,
    onSubmit(frame,result){f=frame;r=result}})
  try{
    p.play(6)
    for(let i=0;i<55;i++){
      if(i===6){w.memory.grow(0);blendWasm.memory.grow(0)}
      if(i===18){p.hide();assert(!host.timer);p.show()}
      if(i===25)p.play(3,{blendMs:300})
      if(i===28)blendWasm.memory.grow(0)
      if(i===30)p.play(1,{blendMs:350})
      if(i===45)p.setView({zoom:1.8})
      if(i===50)p.setView({zoom:.95})
      if(i)host.wake()
      assert.equal(p.stats().errors,0)
      verify(ctx,ref,w,f,r,blendWasm)
    }
    assert.equal(aliases,ctx.traffic.puts)
    assert.equal(ctx.traffic.setBytes,0)
    assert.equal(ctx.traffic.alloc,0)
  }finally{p.dispose()}
})

test('explicit synchronous views cover adaptive live crops without retaining pictures or old margins',()=>{
  const w=eyeKernel(),host=new Clock(),ctx=transferStage(),ref=new Misa360(stock())
  let f,r
  const p=createEyePlayback(ctx,w,{host,hz:40,reuse:{adaptive:true},surface,zoom:1.025,
    onSubmit(frame,result){f=frame;r=result}})
  for(let i=0;i<120;i++){
    ctx.pixels.fill(43)
    if(i===0)p.play(low)
    else host.wake()
    assert.equal(f.elapsedMs,25*i)
    verify(ctx,ref,w,f,r)
  }
  assert.equal(p.cacheBytes,0)
  assert.equal(ctx.traffic.setBytes,0)
  assert(ctx.traffic.putBytes<120*planeBytes)
  p.dispose()
})

test('a veto, retained consumer, copied or rejected view keeps native full frames independent of Wasm',()=>{
  for(const mode of ['veto','readonly','delayed','implicit','copy','throw','reject','grow']){
    const w=stock(),ctx=transferStage(),host=new Clock(),put=ctx.putImageData
    let probes=0,attempts=0,read
    class ImageData extends Alias {
      constructor(data,w,h){
        probes++
        if(mode==='throw'&&data.length>4)throw TypeError('unavailable')
        super(mode==='copy'?data.slice():data,w,h)
      }
    }
    if(mode==='veto')host.probeContext=()=>({imageDataView:false})
    if(mode==='readonly')host.probeContext=()=>({synchronous:false})
    ctx.putImageData=(pic,...xy)=>{
      if(pic instanceof Alias){
        attempts++
        if(mode==='grow')w.memory.grow(0)
        throw Error('native required')
      }
      read=pic.data
      put(pic,...xy)
    }
    const p=createEyePlayback(ctx,w,{host,hz:40,surface:{exclusive:mode!=='implicit',synchronous:true,
      retainsUploads:mode==='delayed',ImageData}})
    p.play(6)
    assert.equal(p.stats().errors,0)
    assert(view(ctx.pixels).equals(color(w)))
    const held=read,expected=read.slice()
    color(w).fill(21)
    assert(view(read).equals(view(expected)))
    host.wake()
    assert.equal(p.stats().errors,0)
    assert.equal(ctx.traffic.fullSets,2)
    if(mode==='delayed'){
      assert.notEqual(held.buffer,read.buffer)
      assert(view(held).equals(view(expected)))
    }
    assert.equal(attempts,+(mode==='reject'||mode==='grow'))
    if(['veto','readonly','delayed','implicit'].includes(mode))assert.equal(probes,0)
    p.dispose()
  }
})

test('a nested cut owns the surface during a live alias constructor, put or rejection',()=>{
  for(const profile of ['r2','misa-eye-v3'])for(const op of ['constructor','submit','reject']){
    const w=eyeKernel(profile),host=new Clock(),ctx=transferStage(),ref=new Misa360(stock()),put=ctx.putImageData
    let armed=true,f,p
    class ImageData extends Alias {
      constructor(data,w,h){
        super(data,w,h)
        if(armed&&op==='constructor'&&data.length>4){armed=false;p.play(2)}
      }
    }
    ctx.putImageData=(pic,...xy)=>{
      if(armed&&pic instanceof Alias&&op!=='constructor'){
        armed=false
        if(op==='submit')put(pic,...xy)
        p.play(2)
        if(op==='reject')throw Error('superseded')
      }else put(pic,...xy)
    }
    p=createEyePlayback(ctx,w,{host,hz:40,surface:{...surface,ImageData},turn:.4,onSubmit(frame){f=frame}})
    p.play(6)
    assert(!armed)
    assert.equal(f.clip.id,2)
    assert.equal(ctx.traffic.flushes,1)
    assert.equal(p.stats().errors,0)
    verify(ctx,ref,w,f)
    host.wake()
    verify(ctx,ref,w,f)
    p.dispose()
  }
})

test('deferred raster uploads keep earlier full frames intact until the consumer reads them',()=>{
  for(const name of ['r2','b']){
    const host=new Clock(),ctx=transferStage(),w=eyeKernel(name),pending=[]
    delete ctx.clearRect
    ctx.putImageData=({data})=>pending.push({data,expected:Buffer.from(color(w))})
    const p=createEyePlayback(ctx,w,{host,hz:40,surface:{synchronous:false,retainsUploads:true},reuse:true,warmMs:0})
    p.play([0,1].map(id=>({id,durationMs:400})))
    for(let i=1;i<40;i++)host.wake()
    assert.equal(p.cacheStats.hits,8)
    assert.equal(p.stats().errors,0)
    p.dispose()
    assert.equal(pending.length,40)
    for(const [i,{data,expected}] of pending.entries())
      assert(view(data).equals(expected),'held upload '+i)
  }
})
