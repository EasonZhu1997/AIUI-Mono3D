import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createDynamicPlayer} from '../lib/dynamic.js'
import {Headset} from '../lib/orientation.js'
import {PoseCache} from '../lib/pose-cache.js'
import {MotionWarmup} from '../lib/transition.js'
import {motionPlayer} from '../examples/motion/player.js'

function display(){
  let now=0,id=0
  const jobs=new Map()
  const pending=()=>jobs.values().next().value
  return {
    jobs,pending,
    step(ms=1000/60){
      assert.equal(jobs.size,1)
      const [key,run]=jobs.entries().next().value
      jobs.delete(key);now+=ms;run()
    },
    host:{clock:()=>now,request:f=>{jobs.set(++id,f);return id},cancel:key=>jobs.delete(key)}
  }
}
const clip={count:4,maxBytes:1}
const scene=()=>({render:i=>Uint8Array.of(i),present(){},compose(){}})

test('cancelled display callbacks cannot steal the new handle or compose a second frame',()=>{
  const d=display()
  let draws=0
  const player=createDynamicPlayer({...d.host,clips:[clip,clip],
    open:()=>({...scene(),compose(){draws++}})})
  player.show()
  for(const restart of [()=>{player.hide();player.show()},()=>player.select(1),()=>player.invalidate(),()=>player.toggle()]){
    const late=d.pending()
    restart()
    const expected=draws
    late()
    assert.equal(draws,expected)
    d.step()
  }
  player.dispose()
  assert.equal(d.jobs.size,0)
})

test('a failed open or update releases the scene and allows a clean show retry',()=>{
  const d=display()
  let opened=0,closed=0
  const player=createDynamicPlayer({...d.host,clips:[clip],
    open(){
      if(++opened===1)throw Error('open failed')
      return {...scene(),close(){closed++}}
    },
    update(){if(opened===2)throw Error('label failed')}
  })
  assert.throws(()=>player.show(),/open failed/)
  assert.throws(()=>player.show(),/label failed/)
  assert.equal(closed,1)
  assert.equal(player.stats().active,false)
  player.show();d.step()
  player.dispose()
  assert.equal(closed,2)
  assert.equal(d.jobs.size,0)
})

test('a cold loop can fill missing samples even if every timer lands on the same pose',()=>{
  const d=display(),seen=[]
  const player=createDynamicPlayer({...d.host,clips:[{count:2,maxBytes:1,fps:80}],
    open:()=>({...scene(),present:(f,i)=>seen.push(i)})})
  player.show()
  for(let i=0;i<20;i++)d.step(25)
  assert.equal(player.stats().hot,true)
  assert.equal(player.stats().renders,2)
  assert.deepEqual(seen,[0]) // no duplicate submission to warm the cache
  for(let i=0;i<10;i++)d.step()
  assert.ok(seen.includes(1))
  player.dispose()
})

test('cache failure and later scene opens propagate pressure to the spatial adapter',()=>{
  const d=display()
  let trims=0,draws=0
  const player=createDynamicPlayer({...d.host,clips:[clip],
    allocate(){throw Error('allocation failed')},
    open:()=>({...scene(),pressure(){trims++},present(){draws++}})})
  player.show()
  assert.equal(trims,1)
  d.step(25);player.invalidate();d.step(25)
  assert.equal(trims,2)
  assert.equal(player.stats().blocked,true)
  assert.equal(draws,4)
  player.dispose()
})

test('a custom allocator cannot overwrite saved poses or hide oversized buffers',()=>{
  const pool=new Uint8Array(4)
  let offset=0
  const cache=new PoseCache({limit:4,allocate:n=>pool.subarray(offset,offset+n)})
  cache.start(2,2)
  assert.equal(cache.put(0,Uint8Array.of(1,2)),true)
  offset=2
  assert.equal(cache.put(1,Uint8Array.of(3,4)),true) // disjoint pooling is valid
  cache.start(2,2)
  assert.equal(cache.put(0,Uint8Array.of(1,2)),true)
  offset=1
  assert.equal(cache.put(1,Uint8Array.of(3,4)),false)
  assert.equal(cache.bytes,0)
  const large=new PoseCache({limit:2,allocate:()=>pool.subarray(0,1)})
  large.start(2,1)
  assert.equal(large.put(0,Uint8Array.of(7)),false)
})

test('a slow load retaining its old queue cannot pin the other prepared frames',async()=>{
  const q=new MotionWarmup()
  let finish,cancelled
  const src={count:2,bytes:8,load:()=>42,paint:()=>new Uint8Array(8)}
  q.plan([{...src,id:0},{...src,id:1,load:cb=>{cancelled=cb;return new Promise(r=>finish=r)}}])
  const held=q.queue
  q.idle(10);q.idle(10)
  await new Promise(r=>setImmediate(r))
  q.idle(10)
  assert.equal(q.bytes,8)
  const result=q.take(0)
  assert.equal(result.images.length,1)
  assert.equal(result.data,42)
  assert.ok(cancelled())
  assert.equal(held.length,0)
  finish(99)
  await new Promise(r=>setImmediate(r))
  assert.equal(q.take(1),null)
})

test('the row player also ignores callbacks from an earlier play session',async()=>{
  const d=display()
  const data=Uint8Array.of(12,0,0,0,16,0,0,0,20,0,0,0,0,2,1,3,0,2,2,4)
  const player=await motionPlayer({...d.host,clips:[{width:2,height:1,count:2,offset:0,bytes:20,quiet:'11'}],
    palette:new Uint8Array(1024),kernel:readFileSync(new URL('../assets/rows.wasm',import.meta.url)),
    bytes:()=>data.buffer,update(){},
    ctx:{clearRect(){},createImageData(){return {data:new Uint8Array(8)}},putImageData(){}}})
  await player.show()
  const late=d.pending()
  player.toggle();player.toggle();late()
  d.step()
  player.dispose()
  assert.equal(d.jobs.size,0)
})

test('bad and borrowed orientation samples cannot change a valid pose',()=>{
  const h=new Headset({responsive:true})
  h.recenter()
  for(let i=0;i<=8;i++)h.read([0,0,0,1],i,1000+i*40)
  assert.ok(h.lock(1320))
  const input=[0,.1,0,Math.sqrt(.99)]
  h.read(input,9,1360)
  const expected=h.view(1360)
  input.fill(0)
  assert.deepEqual(h.view(1361),expected)
  h.read([NaN,0,0,1],10,1400)
  h.read([0,0,0,0],11,1440)
  assert.equal(h.seq,10)
  assert.deepEqual(h.view(1450),expected)
})

test('failed starts and repeated sensor stops detach both event listeners',t=>{
  const previous=globalThis.AbsoluteOrientationSensor
  t.after(()=>{
    if(previous===undefined)delete globalThis.AbsoluteOrientationSensor
    else globalThis.AbsoluteOrientationSensor=previous
  })
  const sensors=[]
  globalThis.AbsoluteOrientationSensor=class {
    constructor(){sensors.push(this);this.listeners=new Map()}
    addEventListener(key,fn){this.listeners.set(key,fn)}
    removeEventListener(key,fn){if(this.listeners.get(key)===fn)this.listeners.delete(key)}
    start(){if(sensors.length===1)throw Error('retry at 30 Hz')}
    stop(){}
  }
  const h=new Headset()
  h.start()
  assert.equal(sensors[0].listeners.size,0)
  assert.equal(sensors[1].listeners.size,2)
  h.stop();h.stop()
  assert.equal(sensors[1].listeners.size,0)
})

test('a fixed 60 Hz row clip never runs backwards on a 120 Hz display',async()=>{
  const d=display(),shown=[]
  const count=60,table=(count+1)*4
  const data=new Uint8Array(table+count*3),offsets=new Uint32Array(data.buffer,0,count+1)
  const palette=new Uint8Array(1024)
  for(let i=0;i<count;i++){
    offsets[i]=table+3*i
    data.set([0,1,i+1],offsets[i])
    palette[(i+1)*4+1]=i+1
  }
  offsets[count]=data.length
  const player=await motionPlayer({...d.host,clips:[{width:1,height:1,count,offset:0,bytes:data.length,quiet:'1'.repeat(count)}],
    palette,kernel:readFileSync(new URL('../assets/rows.wasm',import.meta.url)),bytes:()=>data.buffer,update(){},
    ctx:{clearRect(){},createImageData(){return {data:new Uint8Array(4)}},putImageData(pic){shown.push(pic.data[1]-1)}}})
  await player.show()
  shown.length=0
  await player.switchMode()
  for(let i=1;i<120;i++)d.step(1000/120)
  assert.deepEqual(shown,Array.from({length:60},(_,i)=>i))
  d.step(1000/120)
  assert.equal(shown.at(-1),0)
  player.dispose()
})

test('a warmed 60 Hz clip keeps every pose when paced by a 90 Hz display',()=>{
  const d=display(),shown=[]
  const player=createDynamicPlayer({...d.host,clips:[{count:300,maxBytes:2}],
    open:()=>({...scene(),render:i=>Uint8Array.of(i>>8,i&255),
      present:(bytes,i)=>shown.push(i)})})
  player.show()
  for(let i=0;i<900;i++)d.step(1000/90)
  assert.equal(player.stats().hz,60)
  shown.length=0
  for(let i=0;i<900;i++)d.step(1000/90)
  assert.equal(shown.length,600)
  for(let i=1;i<shown.length;i++)assert.equal(shown[i],(shown[i-1]+1)%300)
  player.dispose()
})
