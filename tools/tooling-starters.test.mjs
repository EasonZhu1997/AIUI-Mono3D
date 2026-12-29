import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,readFileSync,rmSync,existsSync,symlinkSync,writeFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {tmpdir} from 'node:os'
import {runInNewContext} from 'node:vm'
import {Clock,plane} from './playback-fixtures.mjs'
import {bundleModules,checkOfflineScript,fitInkPage} from './bundle.mjs'
import {starterInk,runnerModules} from './starter-projects.mjs'
import {checkStarterFiles,packDestination} from './starters/layout.mjs'
import {makeCube} from '../examples/cube.js'
import {cubeModules,cubePage} from '../examples/cube-lab/build.mjs'
import {gymOffline} from '../examples/characters/misa-gym/generate.mjs'

const setup=page=>page.match(/<script setup>([\s\S]+?)<\/script>/)[1]
const executable=page=>setup(page).replace(/^import .+$/gm,'').replace('export default {',';({')+')'
function inkCube(page,wx,clock,arrayBuffer){
  const app=runInNewContext(executable(page),{wx,kernel:{arrayBuffer},
    performance:clock,setTimeout:clock.setTimeout.bind(clock),clearTimeout:clock.clearTimeout.bind(clock)})
  app.setData=changes=>Object.assign(app.data,changes)
  return app
}

function keyUp(app,code){
  let handled=false
  app.onKeyUp({code,preventDefault(){handled=true}})
  return handled
}

test('starter preflight rejects build tools, reports and missing public assets before packing',t=>{
  const dir=mkdtempSync(join(tmpdir(),'mono3d files # '))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  for(const name of ['.aix','assets','pages/index','tools'])mkdirSync(join(dir,name),{recursive:true})
  const add=file=>writeFileSync(join(dir,file),'')
  for(const file of ['.aix/agent-id','LICENSE','agent.json','app.json','pages/index/index.ink','assets/icon.png'])add(file)
  checkStarterFiles(dir,'static',{})
  assert.throws(()=>checkStarterFiles(dir,'cube',{mono3d:true}),/Missing starter file.*mono3d\.wasm/)
  add('assets/mono3d.wasm')
  checkStarterFiles(dir,'cube',{mono3d:true})
  add('AGENTS.md')
  add('assets/word.png')
  checkStarterFiles(dir,'gym',{mono3d:true})
  for(const extra of ['tools/build.mjs','assets/report.json']){
    add(extra)
    assert.throws(()=>checkStarterFiles(dir,'gym',{mono3d:true}),/Unexpected starter file/)
    rmSync(join(dir,extra))
  }
})

test('starter readback cannot re-enter a project through a linked destination',t=>{
  const dir=mkdtempSync(join(tmpdir(),'mono3d links '))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const root=join(dir,'projects'),project=join(root,'cube'),alias=join(dir,'alias')
  mkdirSync(project,{recursive:true})
  symlinkSync(project,alias,'junction')
  for(const parent of [project,alias])
    assert.throws(()=>packDestination(root,join(parent,'out')),/outside projects/)
  assert.equal(packDestination(root,join(dir,'projects-new')),join(dir,'projects-new'))
  assert.equal(existsSync(join(project,'out')),false)
})

test('--projects cube shares the browser scene graph and checks both power imports',()=>{
  const power='lib/playback-power.js',core=bundleModules(cubeModules)
  assert.ok(cubePage().includes(core))
  const raw=starterInk('cube',{forProbe:true}),page=starterInk('cube')
  assert.ok(setup(raw).includes(core))
  assert.equal(page,fitInkPage(raw,'cube'))
  const ink=setup(page),imports=['wx','../../assets/mono3d.wasm']
  assert.doesNotMatch(ink,/function cubeLab\(/)
  const syntax=code=>JSON.stringify(checkOfflineScript(code,'cube','module',imports),
    (key,value)=>['start','end','loc'].includes(key)?undefined:value)
  assert.equal(syntax(ink),syntax(setup(raw)))
  const {body}=checkOfflineScript(ink,'cube','module',imports)
  assert.deepEqual(body.filter(n=>n.type==='ImportDeclaration').map(n=>n.source.value),imports)
  assert.ok(setup(starterInk('static')).includes(bundleModules(runnerModules)))
  assert.throws(()=>starterInk('../cube'),/Unknown Ink starter/)

  // Reproduce the omitted dependency with each real consumer visited first.
  for(const [file,name] of [['lib/scene.js','createPowerHints'],['lib/playback.js','createLoadBudget']]){
    const missing=[file,...cubeModules.filter(path=>path!==file&&path!==power)]
    assert.throws(()=>bundleModules(missing),error=>
      error.message.startsWith(file+':')&&error.message.endsWith('unresolved import: '+name+' from '+power))
  }
})

test('--projects cube renders stock without a sensor and forwards power hints',async()=>{
  const bytes=readFileSync(new URL('../assets/mono3d.wasm',import.meta.url))
  const clock=new Clock(),ctx=plane()
  const wx={createCanvasContext(id){assert.equal(id,'stage');return ctx}}
  const app=inkCube(starterInk('cube'),wx,clock,async()=>bytes)
  await app.onReady()
  assert.equal(app.data.hint,'')
  clock.advance(0)
  assert.equal(ctx.flushes,1)
  assert.ok(Buffer.from(ctx.bytes).equals((await makeCube(bytes,2))(0)))
  assert.equal(app.player.stats().hz,40)
  assert.equal(keyUp(app,'Backspace'),false)
  assert.equal(keyUp(app,'KeyR'),true)
  assert.equal(keyUp(app,'Enter'),true)
  assert.equal(clock.timer,null)
  app.player.setLowPower(true)
  assert.equal(app.player.stats().hz,15)
  assert.equal(clock.timer,null)
  assert.equal(keyUp(app,'Enter'),true)
  app.onHide()
  app.player.setLowPower(false)
  assert.equal(app.player.stats().hz,40)
  assert.equal(clock.timer,null)
  app.onShow()
  app.onUnload()
  assert.equal(clock.timer,null)
  assert.equal(clock.raf,null)
})

for(const mode of ['resume','manual','unload','invalid kernel']){
  test('Cube context recovery: '+mode,async()=>{
    const clock=new Clock(),ctx=plane(),bytes=readFileSync(new URL('../assets/mono3d.wasm',import.meta.url))
    let requests=0,reads=0,handled=0,available=false
    const wx={createCanvasContext(id){
      assert.equal(id,'stage')
      requests++
      if(mode==='manual'&&!available)throw Error('context unavailable')
      return available||mode==='invalid kernel'?ctx:null
    }}
    const app=inkCube(starterInk('cube'),wx,clock,async()=>{
      reads++
      return mode==='invalid kernel'?new Uint8Array(3):bytes
    })
    const enter=repeat=>app.onKeyUp({code:'Enter',repeat,preventDefault(){handled++}})
    const idle=()=>assert(!clock.timer&&!clock.raf)
    app.onShow()
    assert.equal(reads,0)
    await app.onReady()
    assert.equal(app.data.hint,'Cube error')
    await app.onReady()
    app.onShow()
    assert.equal(keyUp(app,'Backspace'),false)
    assert.equal(keyUp(app,'KeyR'),false)
    enter(true)
    clock.advance(500)
    idle()
    assert.equal(requests,1)
    assert.equal(ctx.flushes,0)
    if(mode==='manual'){
      await enter()
      assert.equal(requests,2)
      assert.equal(app.data.hint,'Cube error')
      idle()
    }else{
      app.onHide()
      enter()
      assert.equal(handled,0)
    }
    available=true
    const pending=mode==='manual'?enter():app.onShow()
    app.onShow()
    enter()
    if(mode==='unload')app.onUnload()
    await pending
    assert.equal(handled,mode==='manual'?2:0)
    if(mode==='unload'||mode==='invalid kernel'){
      assert.equal(requests,1)
      assert.equal(reads,mode==='unload'?2:1)
      assert(!app.player)
      assert.equal(ctx.flushes,0)
    }else{
      assert.equal(requests,mode==='manual'?3:2)
      assert.equal(app.data.hint,'')
      assert.equal(ctx.flushes,1)
      assert.equal(app.player.stats().hz,40)
      assert(Buffer.from(ctx.bytes).equals((await makeCube(bytes,2))(0)))
      assert.equal(keyUp(app,'Enter'),true)
      idle()
      assert.equal(keyUp(app,'Enter'),true)
      clock.advance(800)
      assert(ctx.flushes>1)
    }
    const before=reads
    app.onUnload()
    app.onShow()
    await app.onReady()
    assert.equal(keyUp(app,'Enter'),false)
    assert.equal(reads,before)
    idle()
  })
}

test('offline starters draw one still, preserve the canonical cube and gym, and refuse overwrites',t=>{
  const dir=mkdtempSync(join(tmpdir(),'mono3d starters-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const script=fileURLToPath(new URL('./create-starters.mjs',import.meta.url))
  const run=(...args)=>spawnSync(process.execPath,[script,...args],{cwd:dir,encoding:'utf8',
    env:{...process.env,MONO3D_LOCAL_GYM:join(dir,'not-an-input')}})
  const read=file=>readFileSync(join(dir,'demos',file),'utf8')
  assert.notEqual(run('demos','bad').status,0)
  assert.equal(existsSync(join(dir,'demos')),false)
  const r=run('demos','ja')
  assert.equal(r.status,0,r.stderr)
  assert.equal(read('cube.html'),cubePage())
  assert.equal(read('gym.html'),gymOffline('ja'))
  assert.equal(read('LICENSE'),readFileSync(new URL('../LICENSE',import.meta.url),'utf8'))
  assert.ok(read('ASSETS.md').includes('Songfeng'))
  const code=read('static.html').match(/<script>([\s\S]+)<\/script>/)[1]
  let saved=0,restored=0,painted=0
  const ctx={save(){saved++},restore(){restored++},fill(){painted++},stroke(){painted++}}
  for(const method of ['moveTo','lineTo','beginPath','arc'])ctx[method]=(...args)=>assert.ok(args.every(Number.isFinite))
  runInNewContext(code,{document:{querySelector:()=>({getContext:()=>ctx})}})
  assert.ok(painted>0&&saved===1&&restored===1)
  assert.match(run('demos','en').stderr,/EEXIST/)
  assert.equal(read('gym.html'),gymOffline('ja'))
})

test('opt-in Ink projects validate, run stock with no sensor and release pending work',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'mono3d projects-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const run=(script,...args)=>spawnSync(process.execPath,
    [fileURLToPath(new URL('./'+script+'.mjs',import.meta.url)),...args],
    {cwd:dir,encoding:'utf8',env:{...process.env,MONO3D_LOCAL_GYM:join(dir,'not-an-input')}})
  const create=run('create-starters','out','fr','--projects')
  assert.equal(create.status,0,create.stderr)
  const root=join(dir,'out/projects')
  const validate=(...args)=>run('check-starter-projects',root,...args)
  const check=validate()
  assert.equal(check.status,0,check.stderr)
  const projects=JSON.parse(check.stdout)
  assert.deepEqual(Object.keys(projects),['static','cube','gym'])
  assert.ok(Object.values(projects).every(p=>!p.packed))
  const stray=join(root,'static/assets/build.mjs')
  writeFileSync(stray,'throw Error("do not execute")')
  assert.match(validate().stderr,/Unexpected starter file: static\/assets\/build\.mjs/)
  rmSync(stray)
  assert.match(validate('--pack',dir).stderr,/EEXIST/)
  assert.match(validate('--pack',join(root,'cube/readback')).stderr,/outside projects/)
  const read=(kind,file)=>readFileSync(join(root,kind,file))
  const page='pages/index/index.ink'
  const ink=read('cube',page).toString()
  assert.equal(ink,starterInk('cube'))
  assert.match(JSON.parse(read('gym','agent.json')).name,/ FR$/)
  const clock=new Clock(),ctx=plane()
  const wx={createCanvasContext(id){assert.equal(id,'stage');return ctx}}
  const methods=['save','restore','fill','stroke','moveTo','lineTo','beginPath','arc']
  for(const name of methods)ctx[name]=()=>{}
  const still=runInNewContext(executable(read('static',page).toString()),{wx})
  still.setData=changes=>Object.assign(still.data,changes)
  still.onShow();still.onReady();still.onShow()
  assert.equal(ctx.flushes,1)
  still.onHide();still.onShow();still.onUnload();still.onShow()
  assert.equal(ctx.flushes,2)
  const bytes=read('cube','assets/mono3d.wasm')
  const cube=(arrayBuffer=async()=>bytes)=>inkCube(ink,wx,clock,arrayBuffer)
  const idle=()=>{assert.equal(clock.timer,null);assert.equal(clock.raf,null)}
  const late=cube(),pending=late.onReady()
  late.onUnload()
  await pending
  assert(!late.player)
  idle()
  const broken=cube(async()=>new Uint8Array(3))
  await broken.onReady()
  assert.match(broken.data.hint,/error/)
  idle()
  const visible=cube(),opening=visible.onReady()
  visible.onHide()
  await opening
  assert.ok(visible.player)
  idle()
  visible.onShow()
  clock.advance(0)
  const draw=await makeCube(bytes,2)
  assert.ok(Buffer.from(ctx.bytes).equals(draw(0)))
  assert.equal(ctx.flushes,3)
  assert.equal(keyUp(visible,'Backspace'),false)
  assert.equal(keyUp(visible,'KeyR'),true)
  assert.equal(keyUp(visible,'Enter'),true)
  idle()
  assert.equal(keyUp(visible,'Enter'),true)
  clock.advance(100)
  assert.ok(ctx.flushes>3)
  visible.onHide();idle()
  visible.onShow();visible.onUnload();idle()
  assert.equal(visible.data.hint,'')
  writeFileSync(join(root,'cube/assets/mono3d.wasm'),new Uint8Array(5))
  assert.match(validate('--pack',join(dir,'bad')).stderr,/stale or invalid/)
  assert.ok(!existsSync(join(dir,'bad')))
})
