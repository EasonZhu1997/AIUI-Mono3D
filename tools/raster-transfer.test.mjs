import assert from 'node:assert/strict'
import test from 'node:test'
import {RasterCache} from '../lib/raster-cache.js'
import {createEyePlayback} from '../examples/characters/misa-eye-v3/playback.js'
import {DirectMisa,EyeRaster} from '../examples/characters/misa-360/direct.js'
import {Misa360} from '../examples/characters/misa-360/misa.js'
import {Clock,eyeKernel} from './playback-fixtures.mjs'
import {color,depth,planeBytes,transferStage,view} from './raster-transfer-fixtures.mjs'

const playlist=[0,1].map(id=>({id,durationMs:400}))
const stock=()=>new Misa360(eyeKernel('misa-eye-v3'))
function compare(ctx,w,ref,id,row,yaw,pitch,zoom){
  const expected=view(ref.frame(id,row/60,yaw,pitch,zoom))
  assert(view(ctx.pixels).equals(expected))
  assert(color(w).equals(expected))
  assert(depth(w).equals(depth(ref.wasm)))
}

test('a host without clearRect can take over a live band, a saved crop or a turn',()=>{
  const ctx=transferStage(),w=eyeKernel(),ref=stock()
  const actor=new DirectMisa(w).configure({turnStrips:true})
  delete ctx.clearRect
  // liveOnly is the writer used after the 96th unproductive lookup.
  for(const live of [true,false]){
    actor.liveOnly=live
    for(let row=0;row<8;row++){
      const yaw=row===7?.1:0
      ctx.pixels.fill(237)
      actor.paint(ctx,0,row/60,yaw,0,1.025)
      compare(ctx,w,ref,0,row,yaw,0,1.025)
    }
  }
  assert.equal(ctx.traffic.puts,16)
  assert.equal(ctx.traffic.fullSets,16)
  assert.equal(ctx.traffic.putBytes,16*planeBytes)
  assert.equal(ctx.traffic.alloc,1)
  assert.equal(actor.used+actor.stripBytes,0)
  actor.dispose()
})

// The real 40 Hz source has two non-adjacent same-segment matches, each
// followed by a speculative match. A warm job must not touch the canvas.
const offsets=[110,0,45,0]
const mixed=[0,1,0,2].map((id,i)=>({id,durationMs:400,offsetMs:offsets[i]*1000/60}))
for(const clear of [true,false])test('mixed R2 keeps 384 submissions and exits after 96 lookups, clearRect='+clear,()=>{
  const host=new Clock(),ctx=transferStage(),w=eyeKernel(),ref=stock(),tr=ctx.traffic
  if(!clear)delete ctx.clearRect
  const hits=[]
  let frames=0,renders=0,sets=0,bytes=0,puts=0,alloc=0
  const p=createEyePlayback(ctx,{...w,present(...args){renders++;return w.present(...args)}},
    {host,hz:40,reuse:true,zoom:1.025,warmMs:4,onSubmit(f,r){
      compare(ctx,w,ref,f.clip.id,f.row,f.yaw,f.pitch,f.zoom)
      if(frames>=384)return // explicit replay below
      const segment=Math.floor(frames/16)%4
      assert.equal(f.elapsedMs,frames*25)
      assert.equal(f.clip.id,mixed[segment].id)
      assert.equal(f.row,offsets[segment]+Math.floor(frames%16*1.5))
      if(r.hit){
        assert.equal(r.distance,0)
        assert.equal(tr.alloc,alloc)
        hits.push([frames,tr.sets-sets,tr.setBytes-bytes,tr.putBytes-puts])
      }
      frames++
      sets=tr.sets;bytes=tr.setBytes;puts=tr.putBytes;alloc=tr.alloc
    }})
  p.play(mixed)
  assert.equal(tr.fullSets,1)
  assert.equal(tr.setBytes,planeBytes)
  assert.equal(tr.putBytes,planeBytes)
  while(host.timer&&host.timer.at<9600){
    if(frames<96||!clear){
      // Public surfaces and both Wasm planes can be clobbered between draws.
      ctx.pixels.fill(39);color(w).fill(55);depth(w).fill(224)
    }
    host.wake()
    assert.equal(p.stats().errors,0,p.stats().lastError?.stack)
    if(frames<=96){
      assert.equal(tr.sets,sets)
      assert.equal(tr.alloc,alloc)
      assert.equal(tr.puts,frames)
      assert.equal(p.stats().raster.uploadBytes,bytes)
      assert.equal(p.stats().eligible,frames<96)
      assert.equal(p.cacheBytes>0,frames<96)
      if(frames===96)assert.equal(tr.fullSets,1)
    }
  }
  const c=p.cacheStats
  assert.deepEqual([frames,renders,tr.puts,tr.flushes],[384,382,384,384])
  assert.deepEqual([c.misses,c.hits,c.warmed,c.warmHits,c.carried],[92,4,2,2,0])
  assert.deepEqual([c.nativeSaves,c.nativeSavedBytes,c.peak,c.bytes],[clear?92:0,clear?14699308:0,16259760,0])
  assert.equal(tr.allocated,c.nativeSavedBytes+2*planeBytes+(clear?192*352*4:0))
  // After exit 60 of 288 live outputs need a full upload. Without
  // clearRect all 288 must also replace both transparent margins.
  assert.equal(tr.fullSets,1+(clear?60:288))
  assert.equal(tr.clears,clear?7:0)
  if(!clear){
    assert.equal(tr.putBytes,384*planeBytes)
  }
  assert.deepEqual(hits.map(h=>h[0]),[3,4,67,68])
  for(const [i,n,b,put] of hits){
    assert(b<planeBytes,'full upload at '+i+': '+b)
    if(clear&&i%64===3)assert.deepEqual([n,b,put],[0,0,119*315*4])
    else assert.deepEqual([n,b,put],[1,(314*480+119)*4,planeBytes])
  }
  assert(!p.stats().eligible)
  const full=tr.fullSets
  p.play(mixed)
  assert.equal(tr.fullSets,full+1)
  assert(p.stats().eligible&&p.cacheBytes>0)
  assert.equal(p.cacheStats.misses,93)
  assert.equal(p.stats().errors,0)
  p.dispose()
  assert.equal(p.cacheBytes,0)
})

test('retained misses can replace covered ink after a proven crop, without adding clears',()=>{
  const host=new Clock(),ctx=transferStage(),w=eyeKernel(),ref=stock(),tr=ctx.traffic
  let frames=0
  const p=createEyePlayback(ctx,w,{host,hz:40,zoom:1.025,reuse:true,warmMs:4,
    surface:{exclusive:true,retained:true},onSubmit(f){
      compare(ctx,w,ref,f.clip.id,f.row,f.yaw,f.pitch,f.zoom)
      assert.equal(f.elapsedMs,frames++*25)
    }})
  p.play(mixed)
  host.advance(50)
  assert.deepEqual([tr.sets,tr.putBytes,tr.clears],[3,3*planeBytes,0])
  host.advance(2375)
  assert.equal(p.stats().errors,0,p.stats().lastError?.stack)
  assert.deepEqual([frames,tr.puts,tr.flushes,tr.clears],[96,96,96,0])
  assert.deepEqual([p.cacheStats.hits,p.cacheStats.misses,p.cacheStats.warmHits,p.cacheBytes],[4,92,2,0])
  assert(!p.stats().eligible)
  assert.equal(tr.fullSets,1)
  // 57 covered misses + 2 native hits use their existing color backing.
  assert.equal(tr.sets,37)
  assert.equal(tr.setBytes,22342640)
  assert.equal(tr.putBytes,37*planeBytes+9230864)
  assert.deepEqual([tr.alloc,tr.allocated],[93,15375148])
  assert.equal(p.stats().raster.uploadBytes,tr.setBytes)
  p.dispose()
})

test('foreground vs warm capture on public, retained, shared and clear-less surfaces',()=>{
  class Alias {
    constructor(data,w,h){Object.assign(this,{data,w,h})}
  }
  const span=(314*480+119)*4
  for(const mode of ['foreground','public','retained','shared','no-clear']){
    const host=new Clock(),ctx=transferStage(),tr=ctx.traffic,w=eyeKernel(),ref=stock()
    const shared=mode==='shared',retained=mode==='retained',clear=mode!=='no-clear'
    const warm=mode!=='foreground',native=clear&&!shared
    if(!clear)delete ctx.clearRect
    const p=createEyePlayback(ctx,w,{host,hz:40,zoom:1.025,reuse:true,warmMs:warm?4:0,
      surface:{exclusive:shared||retained,retained:!shared,synchronous:!retained,ImageData:Alias},
      onSubmit(f){compare(ctx,w,ref,f.clip.id,f.row,f.yaw,f.pitch,f.zoom)}})
    p.play(mixed)
    host.advance(50)
    const {sets,setBytes,alloc}=tr
    assert.equal(sets,shared?0:3)
    host.wake() // row 114 matches 111, warm row 116 only after commit
    assert.equal(p.cacheStats.warmed,+warm)
    assert.equal(tr.alloc,alloc)
    assert.equal(tr.setBytes-setBytes,clear?0:span)
    assert.equal(tr.clears,native&&!retained?1:0)
    host.wake()
    const {cache:c,raster:r,errors,lastError}=p.stats()
    assert.equal(errors,0,lastError?.stack)
    assert.equal(r.shared,shared)
    assert.equal(r.retained,retained)
    assert.equal(r.uploadBytes,tr.setBytes)
    assert.equal(tr.setBytes-setBytes,(clear?0:span)+(shared?0:span))
    assert.equal(c.nativeSaves,native?(warm?3:4):0)
    assert.equal(tr.alloc,c.nativeSaves+(shared?0:1))
    assert.deepEqual([c.hits,c.misses,c.warmHits,tr.puts,tr.flushes],[warm?2:1,warm?3:4,+warm,5,5])
    p.dispose()
  }
})

for(const retained of [false,true])test('two cuts use native snapshot storage, retained='+retained,()=>{
  const host=new Clock(),ctx=transferStage(),w=eyeKernel(),ref=stock()
  const traffic=ctx.traffic
  let hits=0,sets=0
  const p=createEyePlayback(ctx,w,{host,hz:40,reuse:true,zoom:1.025,warmMs:0,
    surface:{exclusive:retained,retained:true},onSubmit(f,result){
      if(result.hit){hits++;assert.equal(traffic.sets,sets)}
      sets=traffic.sets
      compare(ctx,w,ref,f.clip.id,f.row,f.yaw,f.pitch,f.zoom)
    }})
  p.play(playlist)
  assert.equal(traffic.fullSets,1)
  while(host.timer.at<4800){
    if(!retained){
      ctx.pixels.fill(225)
      color(w).fill(37);depth(w).fill(152)
    }
    host.wake()
  }
  const stats=p.stats()
  assert.equal(stats.errors,0,stats.lastError?.stack)
  assert.equal(hits,160)
  assert.equal(traffic.puts,192)
  assert.equal(traffic.flushes,192)
  assert.equal(traffic.sets,32)
  assert.equal(traffic.fullSets,1)
  assert.equal(traffic.clears,retained?50:160)
  assert.equal(stats.raster.shared,false)
  assert.equal(stats.raster.uploadBytes,traffic.setBytes)
  assert.equal(stats.cache.nativeSaves,32)
  // One color backing per entry, a matching depth plane, pose bytes and allowance.
  assert.equal(stats.cache.bytes,stats.cache.nativeSavedBytes*2+32*(648+256))
  assert.equal(stats.cache.nativeSavedBytes+planeBytes,traffic.allocated)
  assert.equal(traffic.putBytes,32*planeBytes+5*stats.cache.nativeSavedBytes)
  assert(traffic.setBytes+traffic.putBytes+traffic.clearBytes<2*192*planeBytes)
  assert.equal(stats.cache.peak,11251896)
  p.dispose()
  assert.equal(p.cacheBytes,0)
})

function setup(name='r2',retained=false,limit){
  const ctx=transferStage(),cache=new RasterCache({limit}),w=eyeKernel(name),ref=stock()
  w.init()
  const eye=new EyeRaster(ctx,w,cache,{retained})
  function draw(id,row,serial,zoom=1.025,yaw=0,pitch=0){
    const poseKey=new Int16Array(w.memory.buffer,w.pose(150*id+row),324)
    const r=eye.draw({clip:{id},row,serial,poseKey},yaw,pitch,zoom)
    compare(ctx,w,ref,id,row,yaw,pitch,zoom)
    assert(cache.bytes<=cache.limit)
    return r
  }
  return {ctx,cache,w,eye,draw}
}

test('a warm upload clears ink from the last full image across intervening crops',()=>{
  const {eye,cache,w,ctx,draw}=setup('r2',true)
  draw(0,111,0)
  draw(6,113,0)
  const old=cache.front
  assert(draw(0,111,0).hit)
  const f={clip:{id:0},row:116,serial:0,poseKey:new Int16Array(w.memory.buffer,w.pose(116),324)}
  const before={...ctx.traffic}
  assert(eye.warm(f,0,0,1.025))
  assert.deepEqual(ctx.traffic,before)
  assert(draw(0,116,0).warmed)
  const now=cache.front
  assert(old.y<now.y)
  assert(old.y+old.h===now.y+now.h&&old.x+old.w>now.x+now.w)
  assert.equal(ctx.traffic.setBytes-before.setBytes,((old.h-1)*480+old.w)*4)
  eye.dispose()
})

test('consecutive equal spans reuse one upload view and rebind to a changed output',()=>{
  const {eye,ctx,draw,w}=setup()
  delete ctx.clearRect
  draw(0,111,0)
  let views=0
  const sub=eye.pixels.subarray
  eye.pixels.subarray=function(...args){views++;return sub.apply(this,args)}
  for(const row of [113,111,113]){
    ctx.pixels.fill(11)
    draw(0,row,0)
  }
  assert.equal(views,1)
  assert.equal(ctx.traffic.fullSets,1)
  assert.equal(ctx.traffic.setBytes,planeBytes+3*(314*480+119)*4)
  w.memory.grow(0)
  draw(0,111,0)
  assert.equal(ctx.traffic.fullSets,2)
  draw(0,113,0)
  assert.equal(ctx.traffic.fullSets,2)
  eye.dispose()
})

for(const clear of [false,true])test('a host replacing upload storage gets a complete repaint, clearRect='+clear,()=>{
  const {ctx,draw,eye}=setup()
  if(!clear)delete ctx.clearRect
  const put=ctx.putImageData
  ctx.putImageData=(picture,...xy)=>{
    put(picture,...xy)
    picture.data=new Uint8ClampedArray(planeBytes).fill(123)
  }
  assert(!draw(0,111,0).hit)
  assert(!draw(0,113,0).hit)
  assert(draw(0,113,0).hit)
  for(const row of [111,113,111,113])assert(draw(0,row,0).hit)
  assert.equal(eye.uploadBytes,(clear?5:7)*planeBytes)
  assert.equal(ctx.traffic.puts,7)
  eye.dispose()
})

test('a host consuming upload buffers cannot leave detached snapshots in the cache',()=>{
  const {ctx,cache,draw,eye}=setup()
  const put=ctx.putImageData
  let crops=0
  ctx.putImageData=(picture,...xy)=>{
    put(picture,...xy)
    if(picture.w<480)crops++
    const buffer=picture.data.buffer
    structuredClone(buffer,{transfer:[buffer]})
  }
  draw(0,111,0)
  draw(0,113,0)
  assert(draw(0,111,0).hit)
  assert.equal(cache.bytes,0)
  assert(!draw(0,113,0).hit)
  assert(draw(0,113,0).hit)
  assert.equal(ctx.traffic.puts,5)
  assert.equal(crops,1)
  eye.dispose()
})

test('failed partial upload views preserve the full frame and block retries only on pressure',()=>{
  for(const hit of [true,false])for(const oom of [true,false]){
    const {eye,cache,ctx,draw,w}=setup()
    delete ctx.clearRect
    draw(0,113,0)
    if(hit)assert(eye.warm({clip:{id:0},row:111,serial:0,
      poseKey:new Int16Array(w.memory.buffer,w.pose(111),324)},0,0,1.025))
    let attempts=0
    eye.pixels.subarray=()=>{attempts++;throw oom?RangeError('allocation failed'):Error('bad view')}
    if(oom){
      assert.equal(draw(0,111,0).hit,hit)
      assert.equal(ctx.traffic.setBytes,2*planeBytes)
      assert(cache.blocked&&!cache.bytes)
      assert(!draw(0,113,0).hit)
      assert(cache.resume())
    }else{
      assert.throws(()=>draw(0,111,0),/bad view/)
      assert(!cache.blocked&&!eye.valid)
    }
    assert.equal(attempts,1)
    delete eye.pixels.subarray
    draw(0,111,0)
    eye.dispose()
  }
})

for(const name of ['r2','b'])test(name+' crop, guarded band, full frame, writer, view and memory changes',()=>{
  const {ctx,cache,w,eye,draw}=setup(name,true)
  for(const zoom of [1.025,1.25,1.75,.95]){
    eye.invalidate()
    ctx.pixels.fill(170)
    assert(!draw(0,0,0,zoom).hit)
    const saved=cache.front
    if(zoom<1.75)assert.equal(saved.picture.data.buffer,saved.rgba.buffer)
    else assert.equal(saved.picture,undefined)
    for(const [id,row] of [[1,35],[3,74],[6,131],[7,299]])draw(id,row,1,zoom)
    assert.equal(draw(0,0,2,zoom).distance,2)
    assert(draw(0,0,2,zoom).unchanged)
    assert(!draw(0,0,2,zoom,.000001).hit)
    assert(!draw(0,0,2,zoom,0,.3).hit)
    w.memory.grow(0)
    assert(!draw(0,0,2,zoom,0,.3).hit)
    cache.pressure()
    assert(!draw(0,0,2,zoom).hit)
    assert.equal(cache.bytes,0)
    assert(cache.resume())
    assert(!draw(0,0,2,zoom).hit)
    assert(draw(0,0,2,zoom).unchanged)
  }
  eye.dispose()
  assert(!eye.owners)
})

test('covered misses cannot carry proof across camera changes or retry rejected native storage',()=>{
  for(const fail of [false,true]){
    const {ctx,cache,draw,eye}=setup('r2',true)
    for(const row of [110,111,113])assert(!draw(0,row,0).hit)
    assert(draw(0,114,0).hit)
    const {putBytes,clears}=ctx.traffic
    if(fail){
      let failures=0
      const put=ctx.putImageData
      ctx.putImageData=(img,x,y)=>{
        if(img.w<480){ctx.pixels.fill(77);failures++;throw Error('rejected cover')}
        put(img,x,y)
      }
      assert.throws(()=>draw(0,116,0),/rejected cover/)
      assert.equal(cache.bytes,0)
      assert(!draw(0,116,0).hit)
      assert(!draw(0,117,0).hit)
      assert.equal(failures,1)
    }else{
      for(const row of [110,111])assert(!draw(0,row,0,1.025,1e-9).hit)
    }
    assert.equal(ctx.traffic.putBytes-putBytes,2*planeBytes)
    assert.equal(ctx.traffic.clears,clears)
    eye.dispose()
  }
})

test('a native rejection invalidates the entry and a retry repaints with the full uploader',()=>{
  const {ctx,cache,draw}=setup()
  draw(0,5,0);draw(1,4,1)
  const put=ctx.putImageData
  let failed=0
  ctx.putImageData=(img,x,y)=>{
    if(img.w<480){ctx.pixels.fill(33);failed++;throw Error('rejected crop')}
    put(img,x,y)
  }
  assert.throws(()=>draw(0,5,2),/rejected crop/)
  assert.equal(cache.bytes,0)
  assert(!draw(0,5,2).hit)
  draw(1,4,3)
  assert(draw(0,5,4).hit)
  assert.equal(failed,1)
})

test('a failed flush cannot leave a retained crop marked as committed',()=>{
  const ctx=transferStage(),host=new Clock(),w=eyeKernel(),ref=stock()
  const p=createEyePlayback(ctx,w,{host,hz:40,zoom:1.025,reuse:true,warmMs:0,
    surface:{exclusive:true,retained:true},onSubmit(f){
      compare(ctx,w,ref,f.clip.id,f.row,f.yaw,f.pitch,f.zoom)
    }})
  p.play(playlist)
  host.advance(775)
  assert.equal(p.cacheStats.misses,32)
  const flush=ctx.flush
  ctx.flush=()=>{ctx.pixels.fill(15);throw Error('flush failed')}
  host.wake()
  assert.equal(p.cacheBytes,0)
  assert.equal(p.stats().errors,1)
  ctx.flush=flush
  host.wake()
  assert.equal(p.stats().consecutiveFailures,0)
  assert.equal(p.stats().submissions,33)
  assert.equal(ctx.traffic.flushes,33)
  p.dispose()
})

test('admission precedes allocation, failures block until resume, and reentrant changes never install a picture',()=>{
  const tiny=setup('r2',false,1000)
  tiny.draw(0,0,0)
  assert.equal(tiny.ctx.traffic.allocated,planeBytes)
  assert.equal(tiny.cache.bytes,0)
  for(const mode of ['oom','invalidate','key','logic','layout']){
    const {ctx,cache,draw,w}=setup(),allocate=ctx.createImageData
    let attempts=0
    ctx.createImageData=(width,height)=>{
      if(width===480)return allocate(width,height)
      attempts++
      if(mode==='oom')throw RangeError('out of memory')
      if(mode==='logic')throw Error('unexpected host error')
      if(mode==='invalidate')cache.clear()
      if(mode==='key')new Int16Array(w.memory.buffer,w.pose(0),324)[0]++
      if(mode==='layout')return allocate(width+1,height)
      return allocate(width,height)
    }
    if(mode==='key'||mode==='logic'){
      assert.throws(()=>draw(0,0,0),mode==='key'?/inputs changed/:/unexpected host/)
      assert(!cache.blocked)
    }else draw(0,0,0)
    if(mode==='layout'){
      assert(!cache.front.picture)
      draw(1,1,1)
      assert(draw(0,0,2).hit)
      assert.equal(attempts,1)
    }else assert.equal(cache.bytes,0)
    if(mode==='oom'){
      assert(cache.blocked)
      for(let i=0;i<6;i++)draw(0,i,0)
      assert.equal(attempts,1)
      ctx.createImageData=allocate
      assert(cache.resume())
      assert(!draw(0,0,0).hit)
      assert(cache.front.picture)
    }
  }
})

// The host performs its clear before dispatching a synchronous callback.
// No older upload may cover the frame painted by that callback.
const cutFrames=[{id:0,offsetMs:111*1000/60,durationMs:25},{id:6,offsetMs:113*1000/60,durationMs:25}]
function interruptedClear(mode,action){
  const host=new Clock(),ctx=transferStage(),w=eyeKernel(),ref=stock()
  const {clearRect,putImageData,traffic}=ctx
  const reuse=mode==='public'||mode==='retained',strip=mode==='strip'
  const at=reuse?2:strip?1:mode==='band'?0:4
  const failure=Error('clear or replacement failed')
  let interrupted=false,last,reject=false,commits=0,untouched
  const p=createEyePlayback(ctx,w,{host,hz:40,zoom:1.025,reuse,warmMs:0,
    surface:mode==='retained'?{exclusive:true,retained:true}:undefined,
    turnStrips:strip,turn:strip?.4:0,onSubmit(f){commits++;last=f}})
  function check(){
    assert.equal(p.stats().submissions,commits)
    assert.equal(traffic.puts,commits)
    assert.equal(traffic.flushes,commits)
    compare(ctx,w,ref,last.clip.id,last.row,last.yaw,last.pitch,last.zoom)
  }
  ctx.putImageData=(...args)=>{
    if(reject){reject=false;throw failure}
    putImageData(...args)
  }
  if(action==='unsupported')delete ctx.clearRect
  else ctx.clearRect=(...args)=>{
    if(!interrupted&&commits===at&&action==='failure-before'){
      interrupted=true
      untouched=ctx.pixels.slice()
      throw failure
    }
    clearRect(...args)
    if(interrupted||commits!==at)return
    untouched=ctx.pixels.slice()
    interrupted=true
    if(action==='failure')throw failure
    if(action==='grow'||action==='replace-grow')w.memory.grow(0)
    if(action==='hide'||action==='dispose'||action==='pressure')p[action]()
    else if(action.startsWith('replace')){
      reject=action==='replace-failure'
      p.play(1)
      if(action==='replace-throw')throw failure
    }
  }
  try{
    p.play(reuse?cutFrames:0)
    for(let i=0;i<at;i++)host.wake()
    assert.equal(interrupted,action!=='unsupported')
    const failed=action.startsWith('failure')||action==='replace-failure'
    assert.equal(p.stats().errors,+failed)
    if(failed)assert.equal(p.stats().lastError,failure)
    if(failed||['hide','dispose','pressure'].includes(action)){
      assert.equal(commits,at)
      assert.equal(traffic.puts,at)
      assert.equal(traffic.flushes,at)
      assert.equal(p.cacheBytes,0)
      if(action!=='replace-failure')assert(view(ctx.pixels).equals(view(untouched)))
      if(action==='dispose'||action==='hide'){
        assert(!host.timer&&!host.raf)
        if(action==='dispose')return
        p.show()
      }else if(action==='pressure')assert(p.resume())
      else host.wake()
    }
    assert.equal(commits,at+1)
    if(action.startsWith('replace'))assert.equal(last.clip.id,1)
    if(action==='unsupported')assert.equal(traffic.putBytes,commits*planeBytes)
    check()
    host.wake()
    assert.equal(commits,at+2)
    check()
  }finally{
    p.dispose()
    assert(!host.timer&&!host.raf&&!p.cacheBytes)
  }
}

for(const mode of ['public','retained','band','crop','strip']){
  test('clear reentry preserves newer color, depth and canvas writes on '+mode,()=>{
    for(const action of ['replace','normal','unsupported','failure-before','failure','replace-failure'])
      interruptedClear(mode,action)
  })
}
for(const mode of ['retained','band','crop']){
  test('clear reentry respects lifecycle and heap replacement on '+mode,()=>{
    for(const action of ['hide','dispose','pressure','grow','replace-grow','replace-throw'])
      interruptedClear(mode,action)
  })
}

test('superseded shared and native uploads cannot disable or evict a newer owner',()=>{
  class Alias{constructor(data,w,h){Object.assign(this,{data,w,h})}}
  for(const shared of [false,true]){
    const host=new Clock(),ctx=transferStage(),w=eyeKernel(),ref=stock(),put=ctx.putImageData
    let armed=true
    const p=createEyePlayback(ctx,w,{host,hz:40,zoom:1.025,reuse:true,warmMs:0,
      surface:{exclusive:true,synchronous:shared,ImageData:Alias}})
    ctx.putImageData=(pic,...args)=>{
      put(pic,...args)
      if(armed&&(shared||pic.w<480)){
        armed=false
        p.play(1)
        throw Error('superseded upload')
      }
    }
    try{
      p.play(cutFrames)
      if(!shared)host.advance(50)
      assert(!armed&&p.cacheBytes>0)
      assert.equal(p.stats().raster.shared,shared)
      assert.equal(p.stats().errors,0)
      assert.equal(ctx.traffic.puts,p.stats().submissions+1)
      assert.equal(ctx.traffic.flushes,p.stats().submissions)
      compare(ctx,w,ref,1,0,0,0,1.025)
    }finally{p.dispose()}
  }
})

// Exercise the actual full-frame uploader, including stock (no present).
// Only the outer allocation may trigger a synchronous host callback.
function interruptUpload(ctx,point,interrupt){
  const create=ctx.createImageData
  ctx.createImageData=(width,height)=>{
    ctx.createImageData=create
    const pic=create(width,height)
    if(point==='create')interrupt()
    else{
      const set=pic.data.set
      pic.data.set=function(...args){
        this.set=set
        set.apply(this,args)
        interrupt()
      }
    }
    return pic
  }
}

for(const kernel of ['misa-eye-v3','r2','b'])for(const point of ['create','set']){
  test('clear reentry also fences full uploads on '+kernel+' '+point,()=>{
    for(const reuse of [false,true]){
      const host=new Clock(),ctx=transferStage(),w=eyeKernel(kernel),ref=stock()
      delete ctx.clearRect
      const p=createEyePlayback(ctx,w,{host,hz:40,zoom:1.025,reuse,warmMs:0})
      const tr=ctx.traffic
      let replaced=false
      interruptUpload(ctx,point,()=>{replaced=true;p.play(1)})
      try{
        p.play(0)
        assert(replaced)
        assert.deepEqual([tr.puts,tr.flushes,p.stats().submissions],[1,1,1])
        assert.equal(tr.fullSets,point==='create'?1:2)
        compare(ctx,w,ref,1,0,0,0,1.025)
        host.wake()
        assert.deepEqual([tr.puts,tr.flushes,p.stats().submissions,tr.alloc],[2,2,2,2])
        assert.equal(p.stats().errors,0)
        compare(ctx,w,ref,1,1,0,0,1.025)
      }finally{p.dispose()}
    }
  })
}

test('stock upload reentry respects resets and retries only the current clip',()=>{
  for(const point of ['create','set'])for(const action of ['hide','dispose','pressure','failure','replace-failure']){
    const host=new Clock(),ctx=transferStage(),w=eyeKernel('misa-eye-v3'),ref=stock()
    const {traffic:tr,putImageData}=ctx,failure=Error('upload failed')
    let last,reject=false
    const p=createEyePlayback(ctx,w,{host,hz:40,zoom:1.025,reuse:true,warmMs:0,onSubmit(f){last=f}})
    ctx.putImageData=(...args)=>{
      if(reject){reject=false;throw failure}
      putImageData(...args)
    }
    interruptUpload(ctx,point,()=>{
      if(action==='failure')throw failure
      if(action==='replace-failure'){reject=true;p.play(1)}
      else p[action]()
    })
    try{
      p.play(0)
      assert.deepEqual([tr.puts,tr.flushes,p.stats().submissions],[0,0,0])
      assert.equal(p.cacheStats,null)
      const failed=action.endsWith('failure')
      assert.equal(p.stats().errors,+failed)
      if(failed)assert.equal(p.stats().lastError,failure)
      if(action==='hide'||action==='dispose'){
        assert(!host.timer&&!host.raf)
        if(action==='dispose')continue
        p.show()
      }else host.wake()
      assert.equal(last.clip.id,+(action==='replace-failure'))
      assert.deepEqual([tr.puts,tr.flushes,p.stats().submissions],[1,1,1])
      compare(ctx,w,ref,last.clip.id,last.row,last.yaw,last.pitch,last.zoom)
    }finally{p.dispose()}
  }
})
