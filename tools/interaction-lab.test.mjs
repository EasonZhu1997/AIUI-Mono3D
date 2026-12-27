import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {Script} from 'node:vm'
import {checkInlinePage} from './bundle.mjs'
import {Clock,plane} from './playback-fixtures.mjs'
import {loadCharacter} from '../lib/character.js'
import {defineScene} from '../lib/scene.js'
import {defineStage} from '../lib/stage.js'
import {SequencePlayer} from '../lib/sequence.js'
import {cubeScene,pickFace} from '../examples/cube-lab/scene.js'
import {trainingMenu} from '../examples/stage-lab/menu.js'
import {templatePage} from '../examples/interaction-lab/build.mjs'
import {templateDeck,templates} from '../examples/interaction-lab/templates.js'
import {previewBox} from '../examples/interaction-lab/menu.js'

// Read the precise payload shipped to file://, not a second asset build.
const html=await templatePage()
const script=checkInlinePage('interaction-lab',html)[1]
// Substitute only the DOM mount. Exercise the bundled graph and payload
// with real CPU/Wasm renderers, without starting a browser or native inputs.
const entry=script.lastIndexOf('\n;interactionLab(')
assert(entry>0)
const bundled=new Script('(()=>{'+script.slice(0,entry)+'\nreturn {templateDeck,templates,args:['+
  script.slice(entry+'\n;interactionLab('.length,-1)+']}})()').runInThisContext()
const [meta,files]=bundled.args
const read=id=>Buffer.from(files[id],'base64')
const turn=degrees=>[0,Math.sin(degrees*Math.PI/360),0,Math.cos(degrees*Math.PI/360)]
const idle=host=>{assert.equal(host.timer,null);assert.equal(host.raf,null)}
function fixture(t,options={}){
  const host=new Clock(),ctx=plane(),events=[],errors=[]
  const deck=templateDeck(ctx,{host,meta,read,onEvent:e=>events.push(e),onError:e=>errors.push(e),...options})
  t.after(async()=>{await deck.dispose();idle(host);assert.deepEqual(errors,[])})
  return {ctx,host,deck,events,cuts:()=>events.filter(e=>e.type==='select'),
    markers:()=>events.filter(e=>e.type==='marker').map(e=>[e.clip,e.row,e.cycle])}
}
function thumbnail(ctx){
  const {x,y,width,height}=previewBox
  const dst=Buffer.alloc(4*width*height)
  for(let j=0;j<height;j++){
    const start=4*((y+j)*480+x)
    dst.set(ctx.bytes.subarray(start,start+4*width),4*width*j)
  }
  return dst
}

test('offline payload, three JSON round trips, same cube kernel and training menu',()=>{
  assert(!/<(?:script|link|img)\b[^>]*\s(?:src|href)=|\bfetch\s*\(/i.test(html))
  assert.match(html,/connect-src 'none'/)
  assert(read('cube').equals(readFileSync(new URL('../assets/mono3d.wasm',import.meta.url))))
  assert.deepEqual(templates.menu,defineStage(trainingMenu))
  assert.equal(templates.tour,cubeScene)
  assert.deepEqual(bundled.templates,templates)
  const skill=readFileSync(new URL('../skills/aiui-mono3d/references/interaction-lab.md',import.meta.url),'utf8')
  const copied=[...skill.matchAll(/```json\n([\s\S]*?)\n```/g)].map(m=>JSON.parse(m[1]))
  assert.equal(copied.length,3)
  for(const [name,data] of Object.entries(templates)){
    const parse=name==='tour'?defineScene:defineStage
    assert.deepEqual(parse(JSON.parse(JSON.stringify(data))),data)
    assert.deepEqual(parse(copied.shift()),data)
  }
  assert.throws(()=>defineScene(templates.coach),RangeError)
  assert.throws(()=>defineStage({...templates.menu,triggers:[{key:'Enter',layer:'wrong',clip:'jog'}]}))
})

test('embedded controllers transfer the same canvas, without an external asset loader',async t=>{
  const host=new Clock(),ctx=plane(),errors=[]
  const deck=bundled.templateDeck(ctx,{meta,read,host,onError:e=>errors.push(e)})
  t.after(()=>deck.dispose())
  for(const name of ['coach','tour','menu','coach']){
    const before=ctx.flushes
    assert(await deck.select(name))
    assert.equal(ctx.flushes,before+1)
    assert(ctx.bytes.some(x=>x))
  }
  await deck.dispose()
  idle(host)
  assert.deepEqual(errors,[])
})

test('all fixed-view sequence frames equal independent ABI 1 source rows at pixel centres',async t=>{
  const actor=await loadCharacter(meta.cast.find(d=>d.id==='original'),read('original'))
  t.after(()=>actor.dispose())
  const {instance}=await WebAssembly.instantiate(read('motion'),{})
  const view={yaw:0,matrix:[1,0,0,0,0,1,0,0,0,0,1,0]}
  const {width,height}=previewBox
  const expected=new Uint32Array(width*height)
  for(const id of ['jog','boxing']){
    const seq=new SequencePlayer(read(id)),track=meta.tracks.find(t=>t.id===id)
    assert.equal(seq.fps,12)
    assert.equal(seq.count/seq.fps,track.frames/track.fps)
    let first,changed=false
    for(let i=0;i<seq.count;i++){
      const row=i*track.fps/seq.fps
      const pose=new Float32Array(instance.exports.memory.buffer,track.offset+row*1344,336)
      const bytes=actor.frame(pose,view)
      const pixels=new Uint32Array(bytes.buffer,bytes.byteOffset,480*352)
      for(let y=0,k=0;y<height;y++){
        const sy=Math.floor(176+(y+.5-height/2)/.41)
        for(let x=0;x<width;x++)expected[k++]=pixels[sy*480+Math.floor(240+(x+.5-width/2)/.41)]
      }
      const actual=seq.seek(i)
      assert(Buffer.from(expected.buffer).equals(actual),id+' frame '+i)
      if(!i)first=Buffer.from(actual)
      else if(!first.equals(actual))changed=true
    }
    assert(changed&&first.equals(seq.seek(0)))
    t.diagnostic(id+' '+seq.count+' frames, '+seq.count*expected.byteLength+' RGBA bytes')
  }
})

test('coach keyboard and signed turns cut real layers, pause cancels unfinished dwell',async t=>{
  const {deck,ctx,host,cuts,markers}=fixture(t)
  assert(await deck.select('coach'))
  const p=deck.player
  assert.equal(p.stats().actors,1)
  assert.deepEqual(markers(),[['jog',0,0]])
  const initial=Buffer.from(ctx.bytes)
  assert(p.dispatch('key','ArrowDown'))
  assert.equal(p.stats().layers[0].clip,'boxing')
  assert(!initial.equals(Buffer.from(ctx.bytes)))
  const face=(ms,d)=>{host.nowMs=ms;assert(p.simulate(turn(d)))}
  face(0,3);face(200,3)
  p.setPaused(true)
  idle(host)
  host.advance(1200)
  p.setPaused(false)
  face(1200,3);face(1400,3);face(1600,3)
  assert.equal(cuts().length,1)
  face(1650,3);face(1830,4);face(2070,4);face(2260,3)
  assert.deepEqual(cuts().map(e=>e.clip),['boxing','rope'])
  face(2300,0);face(2325,-3);face(2550,-3);face(2775,-3)
  assert.deepEqual(cuts().map(e=>e.source),['ArrowDown','yaw','yaw'])
  assert.equal(p.stats().layers[0].clip,'boxing')
  assert.deepEqual(markers().at(-1),['boxing',0,0])
  assert(p.dispatch('key','Enter'))
  await deck.select('tour')
  assert.equal(p.stats().actors,0)
  assert.equal(p.stats().state,'disposed')
})

test('menu dwell fires once, re-arms on exit and resumes only after a new hold',async t=>{
  const {deck,host,cuts,ctx}=fixture(t)
  assert(await deck.select('menu'))
  const p=deck.player
  const face=(ms,d)=>{assert(p.simulate(turn(d)));host.pulse(ms)}
  face(10,-3);face(200,-3);face(450,-3)
  assert(p.dwellProgress>.9&&p.dwellProgress<1)
  assert.equal(cuts().length,0)
  face(460,-3);face(610,-3);face(820,-3);face(1000,-3)
  assert.deepEqual(cuts().map(e=>[e.source,e.clip]),[['dwell','boxing']])
  face(1040,0);face(1060,-3);face(1260,-3);face(1510,-3)
  assert.equal(cuts().length,2)
  face(1530,3);face(1760,3)
  p.setPaused(true)
  const held=ctx.flushes
  idle(host)
  host.pulse(2600)
  assert.equal(ctx.flushes,held)
  p.setPaused(false)
  face(2610,3);face(2810,3);face(3050,3)
  assert.equal(cuts().length,2)
  face(3060,3)
  assert.equal(cuts().at(-1).clip,'jog')
  face(3100,8);face(3300,8);face(3400,8)
  assert.equal(cuts().at(-1).source,'yaw')
  deck.hide()
  idle(host)
  assert(!p.dispatch('key','ArrowDown'))
  await deck.show()
  assert(p.dispatch('tap',{x:295,y:176}))
  assert.deepEqual(cuts().at(-1),{type:'select',layer:'coach',source:'tap',clip:'boxing'})
})

test('Dynamic and MotionTransition present SequencePlayer frames, seek across cycles and retire stale callbacks',async t=>{
  const {deck,host,ctx,markers}=fixture(t)
  await deck.select('menu')
  const p=deck.player,seq=new SequencePlayer(read('boxing'))
  assert(p.dispatch('key','ArrowDown'))
  for(let i=0;i<=seq.count;i++){
    if(i)host.pulse(Math.ceil(i*1000/seq.fps))
    assert(thumbnail(ctx).equals(seq.seek(i%seq.count)),'dynamic frame '+i)
  }
  assert(p.stats().hot&&p.stats().hits>0)
  for(let ms=1525;ms<=1650;ms+=25)host.pulse(ms)
  assert(p.stats().hz>40,'MotionTransition raised the hot display cadence')
  host.pulse(4550)
  assert.deepEqual(markers(),[['jog',0,0],['boxing',0,0],['boxing',9,0],['boxing',0,1],
    ['boxing',9,1],['boxing',0,2],['boxing',9,2],['boxing',0,3]])
  const stale=host.raf
  await deck.select('tour')
  assert.equal(p.stats().bytes,0)
  const writes=ctx.flushes
  stale()
  assert.equal(ctx.flushes,writes)
  const id=pickFace(ctx.bytes,240,176)
  assert(id&&deck.player.dispatch('tap',{x:240,y:176}))
  assert(!deck.player.dispatch('tap',{x:0,y:0}))
  assert.equal(deck.player.focus,id)
})

test('unavailable orientation still permits keyboard and pointer controls in all templates',async t=>{
  const {deck,events,cuts}=fixture(t,{mode:'head',sensor:()=>null})
  for(const name of ['coach','tour','menu']){
    assert(await deck.select(name))
    const p=deck.player
    assert.equal(p.simulate(turn(3)),false)
    if(name==='tour'){
      assert(p.dispatch('tap',{x:240,y:176}))
      assert.equal(events.at(-1).type,'confirm')
    }else{
      assert.equal(p.stats().view,'unavailable')
      assert(p.dispatch('key','ArrowDown'))
      assert.equal(cuts().at(-1).clip,'boxing')
    }
  }
})

test('pausing inside a skipped menu interval holds every remaining source marker',async t=>{
  const marks=[]
  const {deck,host}=fixture(t,{onEvent(e){
    if(e.type!=='marker')return
    marks.push(e.atMs)
    if(marks.length===2)deck.player.setPaused(true)
  }})
  await deck.select('menu')
  host.pulse(5100)
  idle(host)
  assert.deepEqual(marks,[0,1250])
  deck.player.setPaused(false)
  assert.deepEqual(marks,[0,1250,2500,3750,5000])
})

test('a late cube cannot replace a menu or resurrect a disposed deck',async t=>{
  let release,start
  const gate=new Promise(r=>{release=r}),waiting=new Promise(r=>{start=r})
  const {deck,host,ctx}=fixture(t,{read:id=>{
    if(id==='cube'){start();return gate}
    return read(id)
  }})
  const late=deck.select('tour')
  await waiting
  await deck.select('menu')
  const writes=ctx.flushes
  release(read('cube'))
  assert.equal(await late,false)
  assert.equal(ctx.flushes,writes)
  await assert.rejects(deck.select('missing'),RangeError)
  await deck.dispose()
  assert.equal(await deck.select('coach'),false)
  idle(host)
})

test('immediate hide and show during a delayed first coach read keeps the newer show',async t=>{
  let start,release,first=true
  const gate=new Promise(r=>{release=r}),waiting=new Promise(r=>{start=r})
  const {deck,ctx}=fixture(t,{read:id=>{
    if(id==='original'&&first){first=false;start();return gate}
    return read(id)
  }})
  const firstShow=deck.select('coach')
  await waiting
  deck.hide()
  const secondShow=deck.show()
  release(read('original'))
  assert(await firstShow)
  assert(await secondShow)
  assert.equal(ctx.flushes,1)
  assert.equal(deck.player.stats().actors,1)
})

test('menu timer fallback retires the owner, including disposal during a confirmation',async t=>{
  const host=new Clock()
  host.requestAnimationFrame=null
  let selected=0,confirmed=0
  const deck=templateDeck(plane(),{meta,read,host,onEvent(e){
    if(e.type==='select')selected++
    if(e.type==='confirm'){confirmed++;deck.dispose()}
  }})
  t.after(()=>deck.dispose())
  await deck.select('menu')
  assert(host.timer)
  deck.player.simulate(turn(-3))
  host.advance(550)
  assert.equal(confirmed,1)
  assert.equal(selected,0)
  assert.equal(deck.player,null)
  idle(host)
})
