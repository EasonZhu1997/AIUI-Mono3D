// Regressions for the onDemand head hold (93ca206), from the aa74460 pre-push
// review: a held frame must feed dwell with the current reading, must not be
// counted as a submission by the metrics observer, and must stay correct when
// input cuts, hides or disposes inside the held tick. Retention after hide and
// dispose is covered by tools/stage-retention-regress.test.mjs. The reference is the same scene with
// onDemand:false (every tick redrawn), on the same clock and sensor stream.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {Clock,plane} from './playback-fixtures.mjs'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'
import {buildAssets} from './assets.mjs'
import {packMotions,digest} from './character.mjs'
import {characterTag} from '../lib/character.js'
import {createStage} from '../lib/stage.js'
import {GazeController} from '../lib/input.js'

function stillMeta(){
  const {meta,files}=gymAssets()
  const jog=meta.tracks.find(t=>t.id==='jog')
  const buffer=new WebAssembly.Instance(new WebAssembly.Module(files.motion)).exports.memory.buffer
  const row=n=>Buffer.from(buffer,jog.offset+n*1344,1344)
  const assets={hold:Buffer.concat(Array(4).fill(row(0))),change:Buffer.concat([row(0),row(0),row(0),row(30)])}
  const motion=packMotions(Object.entries(assets).map(([id,bytes])=>({id,bytes,fps:40})))
  files.motion=motion.bytes
  meta.files.motion={tag:characterTag(motion.bytes),bytes:motion.bytes.length,sha256:digest(motion.bytes)}
  meta.tracks=[meta.tracks[0],...motion.records]
  meta.manifest=buildAssets({version:meta.version,assets}).manifest
  return {meta,files}
}
const {meta,files}=stillMeta()
const sha=b=>createHash('sha256').update(b).digest('hex')

// Count every gaze sample and the clock time it was taken at.
const samples=[]
const update=GazeController.prototype.update
GazeController.prototype.update=function(now,view){samples.push(this.camera?.clock?.()??null);return update.call(this,now,view)}

function scene(extra={}){
  return {camera:{mode:'head'},
    layers:[{id:'one',asset:'original',clip:'hold',transform:{x:125}},{id:'two',asset:'boxing',clip:'hold',transform:{x:355}}],
    hotspots:[{id:'center',x:215,y:150,width:50,height:50,dwellMs:150}],...extra}
}

// 40 Hz Stage, sensor every 50 ms with the same quaternion (head still),
// optionally silent between `drop[0]` and `drop[1]` ms.
async function run(t,{onDemand,plugins=false,drop=null,ms=1600,data=scene(),onConfirm,events}){
  const host=new Clock(),ctx=plane(),errors=[],confirms=[],frames=[],digests=[]
  let emit
  const sensor=()=>({addEventListener(type,f){if(type==='reading')emit=f},removeEventListener(){},start(){},stop(){}})
  let s
  s=createStage(ctx,{meta,read:k=>files[k],host,scene:data,sensor,playback:{hz:40,onDemand},
    plugins:plugins?[{onFrame:f=>frames.push(host.nowMs)}]:[],onError:e=>errors.push(e.message),
    onConfirm:(id,via)=>{confirms.push(host.nowMs);onConfirm?.(s,id,via,host)}})
  t.after(async()=>{await s.dispose()})
  assert(await s.show())
  samples.length=0
  const perTick=new Map()
  for(let at=25;at<=ms;at+=25){
    host.advance(at)
    events?.(at,s,host)
    if(at%50===0&&!(drop&&at>=drop[0]&&at<drop[1]))emit({timestamp:at,quaternion:[0,0,0,1]})
    if(host.raf)host.pulse(at)
    digests.push(sha(ctx.bytes))
  }
  for(const at of samples)perTick.set(at,(perTick.get(at)??0)+1)
  const st=s.stats()
  return {errors,confirms,frames,digests,flushes:ctx.flushes,submissions:st.submissions,unchanged:st.unchanged,
    held:st.heldFrames??0,renderCalls:st.renderCalls,focus:s.focus,maxSamplesPerTick:Math.max(0,...perTick.values()),
    samples:samples.length,stage:s,host,ctx}
}

for(const plugins of [false,true])for(const drop of [null,[450,1200]])
test('held head frame: same canvas and same dwell confirmations as redrawing'+(plugins?', with an observer plugin':'')+(drop?', sensor gap':''),async t=>{
  const ref=await run(t,{onDemand:false,plugins,drop}),held=await run(t,{onDemand:true,plugins,drop})
  assert.deepEqual(ref.errors,[]);assert.deepEqual(held.errors,[])
  assert.deepEqual(held.digests,ref.digests)
  // aa74460: the held run confirmed nothing before a cut (focus lost at 1000 ms).
  assert.deepEqual(held.confirms,ref.confirms)
  if(!drop)assert.equal(held.confirms[0],525)
  assert.equal(held.focus,ref.focus)
  // Callbacks, actual submissions and canvas flushes agree; holds are counted apart.
  assert.equal(held.submissions,held.flushes)
  assert(held.held>=50,'held '+held.held)
  assert.equal(held.unchanged,held.held)
  if(plugins){
    assert.equal(held.frames.length,held.submissions)
    assert.equal(ref.frames.length,ref.submissions)
  }
  assert.equal(ref.submissions,ref.flushes)
  // One gaze sample per logical tick, in both runs.
  assert.equal(held.maxSamplesPerTick,1)
  assert.equal(ref.maxSamplesPerTick,1)
  t.diagnostic(JSON.stringify({plugins,drop,confirms:held.confirms,flushes:[ref.flushes,held.flushes],
    submissions:[ref.submissions,held.submissions],held:held.held,onFrame:[ref.frames.length,held.frames.length]}))
})

test('a confirmation that cuts the layer during a held tick redraws once and resumes holding',async t=>{
  const data=scene({triggers:[{hotspot:'center',layer:'two',clip:'change'}]})
  const ref=await run(t,{onDemand:false,data}),held=await run(t,{onDemand:true,data})
  assert.deepEqual(held.errors,[])
  assert.deepEqual(held.confirms,ref.confirms)
  assert.deepEqual(held.digests,ref.digests)
  assert.equal(held.submissions,held.flushes)
  assert(held.held>0)
})

for(const action of ['hide','dispose','pause','recenter'])
test('a confirmation that calls '+action+' inside a held tick leaves no pending work or error',async t=>{
  let after=null
  const r=await run(t,{onDemand:true,ms:900,onConfirm(s,id,via,host){
    if(after)return
    after=action
    if(action==='hide')s.hide()
    if(action==='dispose')s.dispose()
    if(action==='pause')s.setPaused(true)
    if(action==='recenter')s.recenter()
  }})
  assert.deepEqual(r.errors,[])
  assert.equal(r.confirms.length,1)
  assert.equal(r.submissions,r.flushes)
  if(action==='hide'||action==='dispose')assert(!r.host.timer&&!r.host.raf,'pending host work after '+action)
  if(action==='hide'){
    // The next show draws again: the held record did not survive the hide.
    const before=r.stage.stats().renderCalls
    assert(await r.stage.show())
    r.host.advance(r.host.nowMs+50)
    assert(r.stage.stats().renderCalls>before)
  }
  if(action==='recenter')assert(r.renderCalls>=4,'recenter must redraw')
})

test('pressure, seek and select end a hold; nothing is held across them',async t=>{
  const renders=[]
  const r=await run(t,{onDemand:true,ms:1400,data:scene({triggers:[{key:'Enter',layer:'two',clip:'change'}]}),events(at,s){
    if(at===600||at===800||at===1000)renders.push(s.stats().renderCalls)
    if(at===600)s.pressure()
    if(at===800)assert(s.seek('one',1))
    if(at===1000)assert(s.select('two','change'))
  }})
  assert.deepEqual(r.errors,[])
  const after=r.renderCalls
  assert(renders[1]>renders[0],'pressure must redraw')
  assert(renders[2]>renders[1],'seek must redraw')
  assert(after>renders[2],'select must redraw')
  assert.equal(r.submissions,r.flushes)
})
