import test from 'node:test'
import assert from 'node:assert/strict'
import {createPlayback,createTimeline} from '../lib/playback.js'
import {PlaybackMetrics,samePose} from '../lib/playback-metrics.js'
import {blendRigidPose} from '../lib/rigid-blend.js'
import {transform} from '../lib/matrix.js'
import {createDirectShowcase} from '../lib/rg-direct.js'
import {Clock,plane,eyeKernel} from './playback-fixtures.mjs'
import {createEyePlayback} from '../examples/characters/misa-eye-v3/playback.js'
import {Misa360} from '../examples/characters/misa-360/misa.js'

const wave={id:'wave',count:150,fps:60,poseKey:k=>k}
const jog={id:'jog',count:300,fps:60,poseKey:k=>k+300}
const near=(a,b,e=1e-5)=>assert(Math.abs(a-b)<e,a+' != '+b)
const bytes=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength)

test('absolute loop boundaries, long dropout, no cumulative 6 s transition drift',()=>{
  const t=createTimeline([{...wave,durationMs:6000,blendMs:250},{...jog,durationMs:6000,blendMs:250}])
  for(const ms of [0,2500,5000,12000,12000000])assert.equal(t.sample(ms).row,0)
  const f=t.sample(12006125)
  assert.equal(f.row,7)
  assert.equal(f.from.row,67)
  assert.equal(f.segment,1)
  assert.equal(f.segmentMs,125)
  assert.equal(f.weight,.5)
  assert.equal(t.sample(6250).from,null)
  assert.equal(t.sample(12000).from.clip.id,'jog')
  const h=new Clock(),seen=[]
  const p=createPlayback({host:h,draw:f=>seen.push([f.clip.id,f.row])})
  p.play([{...wave,durationMs:6000},{...jog,durationMs:6000}])
  h.wake(12006234)
  assert.deepEqual(seen,[['wave',0],['jog',14]])
  assert(h.timer.at>h.now()+10)
  h.advance(h.now()+100)
  assert(seen.length<=7)
  p.dispose()
})

test('first successful flush starts the clock, asynchronous loads lose ownership on switch or hide',async()=>{
  const h=new Clock(),metrics=new PlaybackMetrics(),seen=[]
  let attempts=0,finish,hidden
  const p=createPlayback({host:h,hz:40,metrics,draw:f=>{
    seen.push([f.clip.id,f.row])
    if(++attempts===1)return false
    h.nowMs+=12
  }})
  const pending=p.prepare(()=>new Promise(resolve=>{finish=resolve}))
  const ready=p.prepare(async()=>{h.nowMs+=200;return jog})
  assert(await ready)
  h.wake()
  assert.equal(h.now(),237)
  finish(wave)
  assert.equal(await pending,false)
  h.wake()
  assert.deepEqual(seen,[['jog',0],['jog',0],['jog',1]])
  const r=metrics.report(h.now())
  assert.deepEqual([r.inputToFirstMs,r.inputToChangeMs,r.firstToChangeMs],[237,274,37])
  assert.equal(r.p95DrawMs,12)
  assert.equal(r.layer,null)
  const late=p.prepare(()=>new Promise(resolve=>{hidden=resolve}))
  p.hide();hidden(wave)
  assert.equal(await late,false)
  assert(!h.timer&&!h.raf)
  p.dispose()
})

test('lost pulse, lost timer, delayed copies and external recovery use a single current slot',()=>{
  const h=new Clock(),seen=[]
  const p=createPlayback({host:h,draw:f=>seen.push(f.row)})
  p.play(wave)
  const dropped=h.timer.fn
  h.timer=null
  h.pulse(31)
  const alive=h.timer
  dropped()
  assert.equal(h.timer,alive)
  h.raf=null
  h.wake(260)
  assert.deepEqual(seen,[0,1,15])
  h.timer=h.raf=null
  h.nowMs=2628.558
  assert(p.pulse())
  assert.equal(seen.at(-1),7)
  assert.equal(seen.length,4)
  assert(!p.pulse())
  p.dispose()
  assert(!h.timer&&!h.raf)
})

test('first frame alone does not prove progress; original pulse-only path stalls under injection',()=>{
  const host=new Clock(),canvas=plane()
  const legacy=createDirectShowcase(canvas,()=>{},{host})
  legacy.show()
  host.wake()
  host.raf=null
  host.advance(1400)
  assert.equal(canvas.flushes,1)
  legacy.dispose()
  const h=new Clock(),metrics=new PlaybackMetrics()
  const p=createPlayback({host:h,metrics,draw:()=>{}})
  p.play({...wave,poseKey:()=>17})
  h.advance(1400)
  const r=metrics.report(h.now())
  assert.equal(r.submit.count,1)
  assert.equal(r.inputToChangeMs,null)
  assert.equal(r.pose.count,0)
  assert.equal(r.pose.longestMs,1400)
  assert.equal(r.pose.worst1s,0)
  p.play(wave)
  h.raf=null
  h.advance(2800)
  assert(metrics.report(h.now()).pose.count>=59)
  p.dispose()
})

test('slow source, exact byte comparisons, no inflated changes from continuous camera redraws',()=>{
  for(const continuous of [false,true]){
    const h=new Clock(),metrics=new PlaybackMetrics(),seen=[]
    const p=createPlayback({host:h,hz:60,metrics,continuous,draw:f=>seen.push(f.row)})
    p.play({count:24,fps:12,poseKey:row=>new Int16Array([row>>1])})
    h.advance(2000)
    const r=metrics.report(h.now())
    assert.equal(r.pose.count,12)
    assert.equal(r.pose.worst1s,6)
    assert.equal(r.inputToChangeMs,167)
    if(continuous)assert(seen.length>=119)
    else assert.equal(seen.length,13)
    p.dispose()
  }
})

test('pause, hide and return freeze the same origin. Stale callbacks cannot advance a replacement',()=>{
  const h=new Clock(),seen=[]
  const p=createPlayback({host:h,draw:f=>seen.push(f)})
  p.play(wave)
  h.advance(500)
  const job=h.timer.fn,raf=h.raf
  p.setPaused(true)
  h.advance(1300)
  p.hide();p.hide();h.advance(2400);p.show();p.show()
  assert.equal(seen.at(-1).row,30)
  assert(!h.timer&&!h.raf)
  p.setPaused(false)
  h.advance(2650)
  assert.equal(p.elapsedMs,750)
  p.play(jog,{matchPhase:true,blendMs:200})
  assert.equal(seen.at(-1).row,90)
  assert.equal(seen.at(-1).weight,0)
  const n=seen.length
  job();raf()
  assert.equal(seen.length,n)
  h.wake(2750)
  assert.equal(seen.at(-1).row,96)
  assert.equal(seen.at(-1).weight,.5)
  p.hide();h.advance(8750);p.show()
  assert.equal(seen.at(-1).row,96)
  h.wake(8850)
  assert.equal(seen.at(-1).weight,1)
  assert.equal(seen.at(-1).row,102)
  p.dispose();job();raf();p.show();p.play(wave)
  assert(!h.timer&&!h.raf)
})

test('one-shot holds the last row, and failed draw or missing keys do not count as poses',()=>{
  const h=new Clock(),metrics=new PlaybackMetrics()
  let ended=0
  const seen=[]
  const p=createPlayback({host:h,metrics,draw:f=>seen.push(f.row),onEnd:()=>ended++})
  p.play({count:4,fps:4,loop:false})
  h.advance(6000)
  assert.equal(ended,1)
  assert.equal(p.elapsedMs,1000)
  assert.equal(seen.at(-1),3)
  assert.equal(metrics.report(h.now()).pose,null)
  assert(!h.timer&&!h.raf)
  p.dispose()
})

test('metric minima search every event boundary, include tail silence and de-duplicate layer timestamps',()=>{
  const m=new PlaybackMetrics()
  m.input(0)
  for(const t of [3,60,90,1055,1200,1900,1940,2090])m.submit(t,t<1055?1:2,{hit:t<90,costMs:t/10})
  for(const t of [2,2,60,90,1200,1600,1800,1950,2100])m.present(t)
  const r=m.report(2200)
  assert.equal(r.inputToFirstMs,3)
  assert.equal(r.inputToChangeMs,1055)
  assert.equal(r.firstToChangeMs,1052)
  assert.equal(r.submit.worst1s,1)
  assert.equal(r.submit.worstAtMs,90)
  assert.equal(r.pose.worst1s,0)
  assert.equal(r.pose.longestMs,1145)
  assert.equal(r.layer.count,8)
  assert.equal(r.layer.worstAtMs,90)
  assert.equal(r.layer.longestMs,1110)
  assert.equal(r.layer.p95GapMs,1110)
  assert.equal(r.p95DrawMs,209)
  assert.equal(r.hitRate,.25)
  assert.throws(()=>m.present(0))
  m.reset()
  m.input(0);m.submit(0,1)
  assert.equal(m.report(990).pose.worst1s,null)
  assert.equal(m.report(1500).layer,null)
})

test('bounded capture reports truncation explicitly, exact windows match a brute-force oracle',()=>{
  const short=new PlaybackMetrics(2)
  for(let i=0;i<12;i++)short.submit(i,i)
  const r=short.report(2000)
  assert(r.pose.truncated&&r.submit.truncated)
  assert.equal(r.submit.longestMs,null)
  assert.equal(r.pose.worst1s,null)
  for(let step=1;step<40;step++){
    const m=new PlaybackMetrics(),times=[]
    m.input(0)
    for(let i=0;i<200;i++)times.push(i*step%1791)
    times.sort((a,b)=>a-b)
    for(const t of times)m.submit(t,t)
    const check=Math.min(...[0,...times.filter(t=>t<=800)].map(t=>times.filter(x=>x>t&&x<=t+1000).length))
    assert.equal(m.report(1800).submit.worst1s,check)
  }
})

test('rigid pose blend follows the shortest arc, preserves eye height, rejects shear',()=>{
  const rad=Math.PI/180
  const a=transform(1,2,3,0,170*rad,0),b=transform(3,4,5,0,-170*rad,0)
  const m=blendRigidPose(a,b,.5)
  transform(2,3,4,0,Math.PI,0).forEach((v,i)=>near(v,m[i]))
  const start=transform(),end=transform(0,0,0,Math.PI)
  end[5]*=.1
  const mid=blendRigidPose(start,end,.5)
  near(Math.hypot(mid[1],mid[5],mid[9]),.55)
  near(Math.hypot(mid[2],mid[6],mid[10]),1)
  near(mid[1]*mid[2]+mid[5]*mid[6]+mid[9]*mid[10],0)
  for(let i=0;i<16;i++){
    const r=transform(i,8,1,i*.7,-.3,i*.32)
    const z=blendRigidPose(r,r,.41)
    r.forEach((v,j)=>near(z[j],v))
  }
  assert.throws(()=>blendRigidPose(start,[1,2,...end.slice(2)],.5))
  assert.throws(()=>blendRigidPose(a,b,NaN))
})

test('real 648-byte eye-v3 rows 112/113 are equal, and 114 follows 113 as a real change',()=>{
  const host=new Clock(),metrics=new PlaybackMetrics(),screen=plane(),seen=[]
  const wasm=eyeKernel()
  const p=createEyePlayback(screen,wasm,{host,metrics,hz:60,zoom:1.025,
    onSubmit:f=>seen.push(f.row)})
  const row=i=>new Int16Array(wasm.memory.buffer,wasm.pose(i),324)
  assert(samePose(row(112),row(113)))
  assert(!samePose(row(113),row(114)))
  assert(samePose(row(111),row(114)))
  p.play(0,{offsetMs:112*1000/60})
  host.wake(17)
  assert.deepEqual(seen,[112])
  host.wake(34)
  assert.deepEqual(seen,[112,114])
  assert.equal(metrics.report(34).inputToChangeMs,34)
  p.setView({yaw:.12345,turn:.02})
  assert.equal(screen.flushes,3)
  assert.equal(metrics.report(34).pose.count,1)
  p.dispose()
})

test('real R2/B versus stock RGBA, all loops, cache hits, misses, hide/show and exact yaw',()=>{
  const stock=new Misa360(eyeKernel('misa-eye-v3'))
  for(const name of ['r2','b']){
    const host=new Clock(),screen=plane(),metrics=new PlaybackMetrics()
    let hits=0,moving=0,peak=0,total=0
    const player=createEyePlayback(screen,eyeKernel(name),{host,hz:44,metrics,zoom:1.025,
      onSubmit(f,{hit}){
        const {clip,row,yaw,pitch,zoom}=f
        assert(bytes(screen.bytes).equals(bytes(stock.frame(clip.id,row/60,yaw,pitch,zoom))))
        if(hit)hits++
        if(moving)assert(!hit)
        peak=Math.max(peak,player.cacheBytes)
        total++
      }})
    player.play(0)
    host.advance(5000)
    assert(hits>30)
    player.setView({yaw:Math.PI/2})
    player.play(6)
    host.advance(10500)
    assert(metrics.report(host.now()).hits>80)
    player.hide()
    assert.equal(player.cacheBytes,0)
    screen.bytes.fill(177);host.advance(12000);player.show()
    moving=1
    player.setView({yaw:.12143,turn:Math.PI/5})
    host.advance(13000)
    player.setView({zoom:.95})
    host.advance(14000)
    moving=0
    for(let i=0;i<8;i++){
      const stale=host.timer.fn
      player.play(i)
      stale()
      host.wake(host.now()+2521)
    }
    assert(peak>0&&peak<=32*1024*1024)
    assert.equal(total,screen.flushes)
    player.dispose()
  }
})

test('optional private mixer renders real poses, restores track bytes and handles an interrupted transition',()=>{
  const host=new Clock(),screen=plane(),stock=eyeKernel('misa-eye-v3')
  const source=eyeKernel(),ref=new Misa360(eyeKernel('misa-eye-v3'))
  const rows=x=>new Int16Array(x.memory.buffer,x.pose(0),324*1350)
  const saved=rows(stock).slice(),original=rows(source).slice()
  let last
  const p=createEyePlayback(screen,source,{host,blendWasm:stock,zoom:1.025,onSubmit:(f,s)=>{last=s.poseKey}})
  p.play(0)
  host.advance(560)
  const before=screen.bytes.slice()
  p.play(6,{blendMs:200})
  assert.deepEqual(screen.bytes,before)
  host.wake(660)
  const middle=screen.bytes.slice()
  assert(!bytes(middle).equals(bytes(before)))
  assert(!bytes(middle).equals(bytes(ref.frame(6,.1,0,0,1.025))))
  assert.equal(last.length,324)
  p.play(5,{blendMs:180})
  assert.deepEqual(screen.bytes,middle)
  host.wake(840)
  assert(bytes(screen.bytes).equals(bytes(ref.frame(5,.18,0,0,1.025))))
  assert.deepEqual(rows(stock),saved)
  assert.deepEqual(rows(source),original)
  p.dispose()
  const fallback=createEyePlayback(screen,source,{host})
  fallback.play(0);fallback.play(6,{blendMs:100})
  assert(!fallback.canBlend)
  assert(bytes(screen.bytes).equals(bytes(ref.frame(6,0,0,0,.95))))
  fallback.dispose()
})

test('invalid options and stale reentrant submissions cannot start extra loops',()=>{
  assert.throws(()=>createTimeline([]))
  for(const options of [{fps:0},{count:0},{durationMs:Infinity},{blendMs:9000},{offsetMs:-1}])
    assert.throws(()=>createTimeline({...wave,...options}))
  assert.throws(()=>createPlayback({hz:0,draw:()=>{}}))
  const h=new Clock(),metrics=new PlaybackMetrics()
  const p=createPlayback({host:h,metrics,draw(f){if(f.clip===wave)p.play(jog)}})
  p.play(wave)
  assert.equal(metrics.report(0).submit.count,1)
  p.dispose()
})

test('repeated focus keeps the original clock and a one-shot never repaints row zero on exit',()=>{
  const host=new Clock(),screen=plane(),metrics=new PlaybackMetrics()
  const p=createEyePlayback(screen,eyeKernel(),{host,metrics})
  assert(p.select(0))
  const first=screen.bytes.slice()
  for(let i=1;i<=80;i++){
    host.advance(i*10)
    assert(!p.select(0))
  }
  assert(!bytes(first).equals(bytes(screen.bytes)))
  assert.equal(p.elapsedMs,800)
  assert(metrics.report(800).pose.count>30)
  assert(p.select(6))
  assert.equal(p.elapsedMs,0)
  p.dispose()
  const h=new Clock(),seen=[]
  const q=createPlayback({host:h,draw:f=>seen.push(f.row)})
  q.play(wave,{repeat:false})
  h.wake(2630)
  assert.deepEqual(seen,[0,149])
  assert(!h.timer&&!h.raf)
  q.dispose()
})

test('an old missed display pulse is re-armed even when the next timer is also lost',()=>{
  const host=new Clock(),seen=[]
  const p=createPlayback({host,draw:f=>seen.push(f.row)})
  p.play(wave)
  const stale=host.raf
  host.raf=null
  host.advance(130)
  assert(host.raf)
  const expected=host.raf
  stale()
  assert.equal(expected,host.raf)
  host.timer=null
  host.pulse(260)
  assert.equal(seen.at(-1),15)
  p.dispose()
})

test('unavailable frames retry without clearing or falsely finishing, and slow work does not queue a burst',()=>{
  const host=new Clock(),metrics=new PlaybackMetrics(),seen=[]
  let done=0,unavailable=false
  const p=createPlayback({host,metrics,draw:f=>{
    if(unavailable)return false
    seen.push(f.row)
    host.nowMs+=38
  },onEnd:()=>done++})
  p.play(wave,{repeat:false})
  host.wake()
  assert.deepEqual(seen,[0,1])
  assert(host.timer.at>host.now())
  unavailable=true
  host.wake(2900)
  assert.equal(metrics.report(host.now()).submit.count,2)
  assert(!done)
  unavailable=false
  host.wake()
  assert.equal(done,1)
  assert.deepEqual(seen,[0,1,149])
  assert(!host.timer&&!host.raf)
  p.dispose()
})

test('stock fallback without masks, absent cache metrics and no shared mix memory',()=>{
  const screen=plane(),host=new Clock(),metrics=new PlaybackMetrics()
  const stock=eyeKernel('misa-eye-v3')
  assert.throws(()=>createEyePlayback(screen,stock,{host,blendWasm:stock}))
  assert.throws(()=>createEyePlayback(screen,stock,{host,blendWasm:eyeKernel('b')}))
  const p=createEyePlayback(screen,stock,{host,metrics})
  p.play(0)
  host.advance(80)
  assert.equal(p.cacheBytes,0)
  assert.equal(metrics.report(host.now()).hitRate,null)
  assert.equal(screen.flushes,4)
  assert.throws(()=>p.play(6,{blendMs:-5}))
  assert(p.select(6))
  p.dispose()
})

test('scheduled camera-only cuts redraw the same source row without adding a pose change',()=>{
  const host=new Clock(),screen=plane(),metrics=new PlaybackMetrics()
  const p=createEyePlayback(screen,eyeKernel(),{host,metrics,zoom:1.025})
  const ref=new Misa360(eyeKernel('misa-eye-v3'))
  p.play([{id:0,durationMs:10,yaw:0},{id:0,durationMs:10,yaw:Math.PI/2}])
  for(const [ms,yaw] of [[0,0],[10,Math.PI/2],[20,0]]){
    host.advance(ms)
    assert(bytes(screen.bytes).equals(bytes(ref.frame(0,0,yaw,0,1.025))))
  }
  const stats=metrics.report(20)
  assert.equal(stats.submit.count,3)
  assert.equal(stats.pose.count,0)
  assert.equal(stats.inputToChangeMs,null)
  p.dispose()
})
