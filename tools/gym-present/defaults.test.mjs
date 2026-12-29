import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createGym} from 'aiui-mono3d/misa-gym'
import {gymAssets} from 'aiui-mono3d/misa-gym/build'
import {createEyePlayback} from 'aiui-mono3d/misa-eye-v3/playback'
import {gymOffline} from '../../examples/characters/misa-gym/generate.mjs'
import {parseExpressionAt} from '../vendor/acorn/acorn.mjs'
import {Clock,plane,eyeKernel} from '../playback-fixtures.mjs'
import {inspectActors,mount,Borrowed,retained,synchronous} from './demand.mjs'

// For a direct old/new comparison set MONO3D_REFERENCE to a trusted
// 0.16.1 source checkout. CI always also checks both current entry points.
const root=process.env.MONO3D_REFERENCE
const stock=root?(await import(pathToFileURL(resolve(root,'examples/characters/misa-gym/gym.js')))).createGym:createGym
const oldEye=root?(await import(pathToFileURL(resolve(root,'examples/characters/misa-eye-v3/playback.js')))).createEyePlayback:createEyePlayback
const legacy=(factory)=>(ctx,{surface,...opts})=>factory(ctx,opts)

// Read the option expressions from the emitted programs. These two
// declarations are the only place where the samples promise ownership.
function ink(t,enable){
  const dir=mkdtempSync(join(tmpdir(),'mono-gym-mode-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  execFileSync(process.execPath,['tools/gym.mjs',...enable?['--retained']:[],join(dir,'app'),'zh'])
  const page=readFileSync(join(dir,'app/pages/index/index.ink'),'utf8')
  // Recovery callbacks can span several lines. Read the actual call and
  // require a single final surface option, after any restored state.
  const calls=[...page.matchAll(/this\.gym=(?=createGym\(ctx,\{meta:catalog,)/g)]
  assert.equal(calls.length,1)
  const call=parseExpressionAt(page,calls[0].index+calls[0][0].length,{ecmaVersion:'latest'})
  assert.equal(call.type,'CallExpression')
  assert.equal(call.arguments.length,2)
  const options=call.arguments[1].properties
  const surfaces=options.filter(p=>p.key?.name==='surface'||p.key?.value==='surface')
  assert.equal(surfaces.length,1)
  assert.equal(surfaces[0],options.at(-1))
  const {start,end}=surfaces[0].value
  return Function('return '+page.slice(start,end))()
}
function web(page,hash){
  const [,value]=page.match(/const gym=createGym\(surface,\{meta:catalog,[^\n]*\n\s*surface:([\s\S]+?),\n\s*performance:/)
  return Function('location','globalThis','return '+value)({hash},{ImageData:Borrowed})
}
test('sample surfaces require an explicit hash or Ink build flag',t=>{
  const page=gymOffline()
  for(const hash of ['','#mono3d-stats','#other'])assert.equal(web(page,hash),false)
  for(const hash of ['#mono3d-performance','#mono3d-surface'])assert.deepEqual(web(page,hash),synchronous)
  assert.equal(ink(t,false),false)
  assert.deepEqual(ink(t,true),retained)
})

for(const scale of [1,2])test('Gym '+scale+'x omit and disable match stock uploads, errors and recovery',t=>inspectActors(async()=>{
  const assets=gymAssets(undefined,scale)
  const players=[legacy(stock),legacy(createGym),createGym].map((factory,i)=>{
    const events=[]
    const s=mount(assets,false,{onSubmit:f=>events.push(['submit',f.row,f.elapsedMs]),
      onChange:s=>events.push(['change',s.sport,s.frame,s.yaw,s.visible,s.paused]),
      ...i===2?{performance:false}:{}},factory)
    return {getState:()=>[events,s.samples,s.errors,s.uploads,s.flushes,s.copies,s.shared,
      s.gym.status(),s.gym.stats().submissions,s.host.timer?.at],state:s}
  })
  let checks=0
  async function step(action){
    for(const {state:s} of players)await action(s.gym,s)
    const [ref,...others]=players
    for(const p of others){
      assert.deepEqual(p.getState(),ref.getState())
      assert(p.state.screen.equals(ref.state.screen)&&p.state.depth.equals(ref.state.depth))
    }
    checks++
  }
  try{
    await step(g=>g.show())
    await step(g=>g.pause(true))
    for(let i=0;i<110;i++)await step(g=>i%2?g.recenter():g.rotate(0))
    const ref=players[0].state
    assert.equal(ref.uploads,112)
    assert.equal(ref.copies,112*ref.screen.length)
    assert.equal(ref.shared,0)
    await step((g,s)=>{s.beforeFlush=()=>{s.beforeFlush=null;throw Error('lost')};g.rotate(45)})
    await step(g=>g.rotate(45))
    await step(g=>g.hide())
    await step((g,s)=>{s.screen.fill(0);s.host.advance(900);g.recenter()})
    await step(g=>g.show())
    await step(g=>g.pause(false))
    await step((g,s)=>s.host.advance(1020))
    assert.equal(ref.errors.length,1)
    assert(ref.screen.some(Boolean))
    assert.equal(ref.gym.stats().consecutiveFailures,0)
    t.diagnostic(JSON.stringify({scale,checks,submissions:ref.flushes,samples:ref.samples.length,errors:ref.errors.length}))
  }finally{
    for(const {state:s} of players){
      await s.gym.dispose()
      assert(!s.host.timer&&!s.host.raf)
    }
  }
}))

for(const name of ['r2','b'])test('Eye '+name+' original cache, explicit off and fully live recovery',()=>{
  const players=[{}, {}, {performance:false,adaptive:false,reuse:false,surface:false},
    {performance:false,adaptive:false,reuse:false,surface:false,liveOnly:true}].map((options,i)=>{
    const events=[],ctx=plane(),host=new Clock(),make=i===0?oldEye:createEyePlayback
    const p=make(ctx,eyeKernel(name),{host,...options,onSubmit:f=>events.push([f.row,f.elapsedMs,f.yaw])})
    return {events,ctx,host,p}
  })
  try{
    for(const act of [s=>s.p.play(0),s=>s.host.advance(320),s=>s.p.setView({yaw:1}),
      s=>s.p.pressure(),s=>s.p.resume(),s=>s.p.hide(),
      s=>{s.ctx.bytes.fill(0);s.host.advance(930)},s=>s.p.show(),s=>s.host.advance(1200)]){
      for(const s of players)act(s)
      const [ref,...others]=players
      for(const s of others){
        assert.deepEqual(s.events,ref.events)
        assert.equal(s.ctx.flushes,ref.ctx.flushes)
        assert.equal(s.p.stats().submissions,ref.p.stats().submissions)
        assert.equal(s.p.stats().errors,0)
        assert(Buffer.from(s.ctx.bytes.buffer).equals(Buffer.from(ref.ctx.bytes.buffer)))
      }
      assert.equal(players.at(-1).p.cacheBytes,0)
    }
    assert(players[0].events.length>10&&players[0].ctx.bytes.some(Boolean))
    for(const s of players.slice(0,3))assert(s.p.cacheBytes>0)
  }finally{for(const s of players)s.p.dispose()}
})
