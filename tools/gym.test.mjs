import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {Script} from 'node:vm'
import {SceneCamera,CharacterRack,loadCharacter,inspectCharacter,characterTag} from 'aiui-mono3d'
import {packCharacter,packMotions,digest} from 'aiui-mono3d/character/build'
import {createGym} from 'aiui-mono3d/misa-gym'
import {gymAssets} from 'aiui-mono3d/misa-gym/build'
import {gymProject} from '../examples/characters/misa-gym/generate.mjs'
import {readGymPage} from './gym-entry.mjs'
import {studioLines} from '../examples/characters/misa-gym/studio.js'

const {files,meta}=gymAssets()
const [original,silk,gloves]=meta.cast
const view=new SceneCamera().view()
const deferred=()=>{
  let resolve
  const promise=new Promise(r=>{resolve=r})
  return {promise,resolve}
}
function plane(){
  return {
    submits:0,
    createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
    putImageData(image){this.image=image.data},
    flush(){this.submits++}
  }
}
function clock(){
  let now=0,id=0
  const timers=new Map()
  return {now:()=>now,setTimeout(fn){timers.set(++id,fn);return id},clearTimeout:i=>timers.delete(i),
    get pending(){return timers.size},step(ms){
      now+=ms
      const fired=[...timers.values()]
      timers.clear()
      for(const fn of fired)fn()
    }}
}
function sensorRig(){
  const all=[]
  let now=0
  function sensor(){
    const listeners=new Map()
    const s={listeners,start(){this.starts=(this.starts||0)+1},stop(){this.stops=(this.stops||0)+1},
      addEventListener(k,f){listeners.set(k,f)},removeEventListener(k,f){if(listeners.get(k)===f)listeners.delete(k)},
      emit(q){now+=70;listeners.get('reading')({timestamp:now,quaternion:q})}}
    all.push(s)
    return s
  }
  return {sensor,all,clock:()=>now,advance:v=>{now+=v}}
}

test('mesh, compact thumb remap, capacity and module identity fail closed',async()=>{
  assert.deepEqual(meta.cast.map(d=>[d.groups,d.vertices,d.faces,d.slots.length]),
    [[86,869,1000,27],[80,857,1000,27],[78,999,1152,17]])
  assert.equal(meta.local,false)
  assert.equal(new Set(meta.cast.map(d=>d.meshSha256)).size,3)
  const v=[0,0,0,0,0,16384,100,0,0,0,0,16384,0,0,100,0,0,16384]
  const group=[27,150,v,[0,1,2]]
  assert.equal(inspectCharacter([group]).vertices[0].bone,26)
  assert.equal(inspectCharacter([[26,...group.slice(1)]]).vertices[0].bone,17)
  for(const groups of [[],Array(513).fill(group),[[17,...group.slice(1)]],[[28,...group.slice(1)]],
    [[2,0,v,[0,1,2]]],[[2,1,v,[0,1,3]]],[[2,1,[NaN,...v.slice(1)],[0,1,2]]],
    [[2,1,Array(4063*6).fill(0),[0,1,2]]],[[2,1,v,Array(4111*3).fill(0)]]])
    assert.throws(()=>packCharacter('invalid',groups))
  for(const patch of [{slots:[17]},{rig:'other'},{abi:2},{groups:999},{vertices:0},{faces:4111},
    {meshBytes:32},{meshTag:0},{slots:[0,1]},{groups:85},{scale:2}])
    await assert.rejects(loadCharacter({...original,...patch},files.original))
  await assert.rejects(loadCharacter(original,files.boxing),/module/)
  const bad=Buffer.from(files.original);bad[bad.length-1249]^=1
  await assert.rejects(loadCharacter({...original,tag:characterTag(bad)},bad),/mesh/)
  const actor=await loadCharacter(original,files.original)
  assert.throws(()=>actor.frame(new Float32Array(324),view),RangeError)
  assert.throws(()=>actor.frame(new Float32Array(336).fill(NaN),view),RangeError)
  assert.throws(()=>actor.frame(new Float32Array(336),view,{scene:new Float32Array(381*7)}),RangeError)
  actor.dispose()
  assert.throws(()=>actor.frame(null,view),/Disposed/)
  assert.throws(()=>packMotions([{id:'x',fps:0,bytes:Buffer.alloc(10)}]))
  assert.throws(()=>packMotions([{id:'x',fps:30,bytes:Buffer.alloc(2688,255)}]),/sample/)
})

test('single-flight, A-B-A, late resolution, failed preparation, eviction and rack isolation',async()=>{
  const gate=deferred()
  let reads=0
  const rack=new CharacterRack(meta.cast,d=>{reads++;return d.id==='boxing'?gate.promise:files[d.id]})
  assert.throws(()=>new CharacterRack([original,original],()=>{}),/Duplicate/)
  await rack.select('original')
  const first=rack.current
  const a=rack.select('boxing'),b=rack.select('boxing')
  await rack.select('original')
  gate.resolve(files.boxing)
  assert.deepEqual(await Promise.all([a,b]),[false,false])
  assert.equal(reads,2)
  assert.equal(rack.current,first)
  await assert.rejects(rack.select('songfeng',()=>{throw Error('bad frame')}),/bad frame/)
  assert.equal(rack.current,first)
  assert.deepEqual(await Promise.all([rack.select('songfeng'),rack.select('songfeng')]),[false,true])
  assert.equal(reads,4)
  const other=new CharacterRack(meta.cast,d=>files[d.id])
  await other.select('songfeng')
  assert.notEqual(other.current,rack.current)
  await rack.select('boxing')
  assert.throws(()=>first.frame(null,view),/Disposed/)
  assert.equal(rack.cache.size,2)
  rack.dispose()
  assert.equal(other.current.descriptor.id,'songfeng')
  assert.equal(rack.cache.size,0)
  assert.equal(rack.pending.size,0)
  await assert.rejects(rack.select('boxing'),/Disposed/)
  other.dispose()
})

test('3DoF locks stable samples, drops old sessions and recalibrates, fixed mode never subscribes',()=>{
  const rig=sensorRig(),camera=new SceneCamera(rig)
  camera.show();camera.show();camera.rotate(-45)
  assert.equal(camera.view().yaw,315)
  assert.equal(rig.all.length,0)
  camera.setMode('head')
  const first=rig.all[0],stale=first.listeners.get('reading')
  first.emit([0,0,0,0]);first.emit([0,NaN,0,1])
  assert.equal(camera.view().state,'calibrating')
  for(let i=0;i<5;i++)first.emit([0,0,0,i%2?-1:1])
  assert.equal(camera.view().state,'tracking')
  first.emit([0,.05,0,1])
  assert(Math.abs(camera.view().matrix[2])>.09)
  camera.pause()
  assert.equal(first.listeners.size,0)
  assert.equal(first.stops,1)
  camera.pause(false)
  stale({quaternion:[0,.5,0,1],timestamp:900})
  assert.equal(camera.head.seq,0)
  assert.equal(camera.view().state,'calibrating')
  camera.recenter();camera.hide();camera.hide();camera.show();camera.show()
  assert.equal(rig.all.length,4)
  assert(rig.all.slice(0,3).every(s=>s.stops===1&&!s.listeners.size))
  const active=rig.all.at(-1)
  for(let i=0;i<5;i++)active.emit([0,.12,0,1])
  assert.deepEqual(camera.view().matrix,view.matrix)
  rig.advance(721)
  assert.equal(camera.view().state,'unavailable')
  assert.equal(active.stops,1)
  camera.setMode('head');rig.all.at(-1).listeners.get('error')()
  assert.equal(camera.view().state,'unavailable')
  camera.setMode('head');rig.advance(3201)
  assert.equal(camera.view().state,'unavailable')
  camera.setMode('fixed');camera.dispose()
  assert(rig.all.every(s=>s.stops===1&&!s.listeners.size))
  for(const sensor of [()=>null,()=>{throw Error('denied')},()=>({start(){throw Error('denied')},addEventListener(){}})]){
    const c=new SceneCamera({sensor})
    c.show();c.setMode('head')
    assert.equal(c.view().state,'unavailable')
    assert.deepEqual(c.view().matrix,view.matrix)
    c.dispose()
  }
})

test('motion modules, isolated poses, shared camera depth and native/HD raster coverage',async t=>{
  let samples=0,min=Infinity
  for(const scale of [1,2]){
    const {files,meta}=gymAssets(undefined,scale)
    const canvas=plane(),host=clock(),camera=new SceneCamera({simulation:true})
    const gym=createGym(canvas,{meta,host,camera,read:id=>files[id]})
    assert(await gym.show())
    gym.pause()
    const unique=new Set()
    for(let sport=0;sport<4;sport++){
      for(let model=0;model<3;model++){
        assert(await gym.select(sport,model))
        for(const yaw of [0,45,90,135,180,225,270,315]){
          gym.rotate(yaw)
          for(const proportion of [.08,.56]){
            const track=meta.tracks[sport]
            gym.seek(proportion*track.frames/track.fps)
            const p=canvas.image
            assert.equal(p.byteLength,480*352*4*scale**2)
            let n=0
            for(let k=1;k<p.length;k+=4)if(p[k]>100)n++
            min=Math.min(min,n/scale**2)
            assert(n/scale**2>2000,[sport,model,yaw,n])
            unique.add(digest(p))
            samples++
          }
        }
      }
    }
    assert.equal(unique.size,192)
    const fixed=digest(canvas.image)
    gym.view('simulate')
    for(const q of [[.03,0,0,1],[0,.06,0,1],[0,0,.05,1]]){
      gym.simulate(q)
      assert.notEqual(digest(canvas.image),fixed)
    }
    gym.view('fixed')
    assert.equal(digest(canvas.image),fixed)
    gym.dispose()
    assert.equal(host.pending,0)
  }
  // A far line is occluded by the coach. A front line covers the silhouette.
  const w=new WebAssembly.Instance(new WebAssembly.Module(files.motion)).exports
  const pose=new Float32Array(w.memory.buffer,meta.tracks[2].offset,336)
  const actor=await loadCharacter(original,files.original)
  const line=z=>new Float32Array([-1,1.06,z,1,1.06,z,255])
  const center=4*(173*480+240)+1
  const bare=actor.frame(pose,view)[center]
  assert(bare>0&&bare<255)
  assert.equal(actor.frame(pose,view,{scene:line(-1)})[center],bare)
  assert.equal(actor.frame(pose,view,{scene:line(1)})[center],255)
  const before=actor.frame(pose,view,{scene:studioLines()}).slice()
  const camera=new SceneCamera({simulation:true});camera.show();camera.setMode('simulate')
  camera.simulate([0,.045,0,1])
  const after=actor.frame(pose,camera.view(),{scene:studioLines()})
  const left=p=>p.filter((v,i)=>i%1920<160)
  assert.notEqual(digest(left(before)),digest(left(after)))
  assert.notEqual(digest(before),digest(after))
  actor.dispose()
  t.diagnostic(JSON.stringify({samples,minBrightPixels:min}))
})

test('cold and warm switching, pause, retry without blanking, lifecycle and timer ownership',async t=>{
  const canvas=plane(),host=clock(),calls={},late=deferred()
  let broken=true
  const gym=createGym(canvas,{meta,host,read:id=>{
    calls[id]=(calls[id]||0)+1
    if(id==='boxing'&&broken)return files.original
    if(id==='original')return late.promise
    return files[id]
  }})
  const start=performance.now()
  assert(await gym.show())
  const cold=performance.now()-start
  host.step(562)
  const previous=digest(canvas.image)
  gym.pause();assert.equal(host.pending,0)
  assert.equal(await gym.select(1),false)
  assert(gym.status().error)
  assert.equal(gym.status().sport,0)
  assert.equal(digest(canvas.image),previous)
  broken=false
  assert(await gym.select(1))
  gym.seek(.22)
  const box=digest(canvas.image),frame=gym.status().frame
  assert(await gym.select(1,1))
  assert.equal(gym.status().frame,frame)
  assert.notEqual(digest(canvas.image),box)
  assert(await gym.select(1,2))
  assert.equal(digest(canvas.image),box)
  const warm=performance.now()
  for(let i=0;i<40;i++)assert(await gym.select(i%2))
  const avg=(performance.now()-warm)/40
  assert.equal(calls.songfeng,1);assert.equal(calls.boxing,2)
  assert.equal(calls.motion,1);assert.equal(calls.taichi,1)
  const pending=gym.select(3)
  await new Promise(setImmediate)
  gym.hide()
  late.resolve(files.original)
  assert.equal(await pending,false)
  assert.equal(host.pending,0)
  const before=canvas.submits
  host.step(45000)
  assert.equal(before,canvas.submits)
  assert(await gym.show());gym.show()
  assert.equal(gym.status().sport,3)
  gym.pause(false)
  assert.equal(host.pending,1)
  host.step(125)
  assert.equal(gym.status().frame,7)
  gym.hide();gym.show();gym.show()
  assert.equal(host.pending,1)
  const race=await Promise.all(Array.from({length:101},(_,i)=>gym.select(i%4)))
  assert.equal(race.filter(Boolean).length,1)
  assert.equal(gym.status().sport,0)
  gym.dispose();gym.dispose()
  assert.equal(host.pending,0)
  assert.equal(await gym.select(1),false)
  t.diagnostic(JSON.stringify({coldMs:cold,warmSwitchMs:avg,requests:101,commits:1,calls}))
})

test('failed or delayed first pose cannot take over a newer selection',async()=>{
  const late=deferred(),host=clock(),canvas=plane()
  const gym=createGym(canvas,{meta,host,read:id=>id==='taichi'?late.promise:files[id]})
  const cold=gym.show()
  assert(await gym.select(2))
  late.resolve(files.taichi)
  assert.equal(await cold,false)
  assert.equal(gym.status().sport,2)
  gym.dispose()
  const second=deferred()
  const g=createGym(plane(),{meta,host,read:()=>second.promise})
  const loading=g.show()
  g.dispose();second.resolve(files.taichi)
  assert.equal(await loading,false)
  assert.equal(host.pending,0)
  const fail=createGym(plane(),{meta,host,read:()=>new Uint8Array(1)})
  assert.equal(await fail.show(),false)
  assert(fail.status().error&&!fail.status().loading)
  fail.dispose()
})

test('offline bundle, four localized AIUI projects, complete resources and default Backspace',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'gym-test-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const html=readGymPage()
  assert.doesNotMatch(html,/\bfetch\(|https?:\/\/cdn|__ENGINE__|__FILES__/)
  new Script(html.match(/<script>([\s\S]+)<\/script>/)[1])
  const ui=JSON.parse(readFileSync(new URL('../examples/characters/misa-gym/ui.json',import.meta.url)))
  for(const lang of ['zh','en','ja','fr']){
    const app=join(dir,lang)
    gymProject(app,lang)
    assert.throws(()=>gymProject(app,lang),/EEXIST/)
    const read=f=>readFileSync(join(app,f))
    const config=JSON.parse(read('app.json'))
    assert.deepEqual(config.pages,['pages/index/index'])
    assert.equal(config.nativeVersion,JSON.parse(readFileSync(new URL('../package.json',import.meta.url))).version)
    assert(!('workers' in config))
    const ink=String(read(config.pages[0]+'.ink'))
    assert(Buffer.byteLength(ink)<=131072,'Gym project exceeds 128 KiB')
    assert(ink.includes(ui[lang].title))
    assert.doesNotMatch(ink,/wx\.request|globalThis\.fetch/)
    assert(!config.permissions?.includes('INTERNET'))
    JSON.parse(ink.match(/<script def>(.*?)<\/script>/s)[1])
    const source=ink.match(/<script setup>(.*?)<\/script>/s)[1]
    const js=source.replace(/^import .*$/gm,'').replace('export default {','return {')
    const page=Function(...Object.keys(files),js)(...Object.values(files))
    assert.equal(typeof page.onReady,'function')
    assert.doesNotMatch(source,/\b(?:App|Page|Widget)\s*\(/)
    let prevented=false
    page.visible=true;page.gym={status:()=>({})}
    page.onKeyUp({code:'Backspace',preventDefault(){prevented=true}})
    assert(!prevented)
    for(const [id,bytes] of Object.entries(files)){
      assert.deepEqual(read('assets/'+id+'.wasm'),bytes)
      assert(source.includes('../../assets/'+id+'.wasm'))
    }
    assert(read('AGENTS.md').length&&read('LICENSE').length&&read('assets/word.png').length)
  }
})

test('integrated clock: pose metrics exclude camera-only cuts, sleep and lost callbacks recover without a burst',async t=>{
  const {Clock}=await import('./playback-fixtures.mjs')
  const host=new Clock(),canvas=plane()
  const gym=createGym(canvas,{meta,read:id=>files[id],host,blendMs:0})
  await gym.show()
  assert(await gym.select(2))
  const before=digest(canvas.image)
  const change=gym.report().playback.pose.count
  gym.rotate(45)
  assert.notEqual(digest(canvas.image),before)
  assert.equal(gym.report().playback.pose.count,change)
  assert.equal(gym.status().frame,0)
  // No timeout callback is delivered. Only one 60 Hz display source remains.
  for(let i=1;i<=240;i++){
    host.timer=null
    host.pulse(i*1000/60)
  }
  const report=gym.report().playback
  assert(report.pose.worst1s>=40,JSON.stringify(report))
  assert.equal(report.layer,null)
  assert(report.firstToChangeMs>0)
  assert.equal(gym.status().frame,90)
  t.diagnostic(JSON.stringify({syntheticDisplayOnly:report.pose}))
  host.raf=host.timer=null
  const n=canvas.submits
  host.nowMs+=3200
  assert.equal(canvas.submits,n)
  assert(gym.pulse())
  assert.equal(canvas.submits,n+1)
  assert.equal(gym.status().frame,132)
  assert(!gym.pulse())
  gym.hide()
  host.nowMs+=49000
  gym.show()
  assert.equal(gym.status().frame,132)
  host.advance(host.nowMs+75)
  assert(gym.status().frame>132)
  gym.dispose()
})

test('gym loads only requested verified data, retaining the coach on missing and equal-size corrupt chunks',async()=>{
  const {files,meta,pack}=gymAssets()
  const needed=meta.manifest.assets.find(x=>x.id==='jog')
  let fault='missing'
  const host=clock(),canvas=plane(),requests=[]
  const gym=createGym(canvas,{meta,host,read:id=>{
    assert.notEqual(id,'motion')
    return files[id]
  },assets:{readChunk:async part=>{
    requests.push(part.sha256)
    const bytes=Buffer.from(pack.chunks.get(part.sha256))
    if(part.sha256===needed.chunks[0].sha256){
      if(fault==='missing')throw Error('no chunk')
      if(fault==='bad')bytes[0]^=1
    }
    return bytes
  }}})
  await gym.show()
  gym.pause()
  assert.equal(requests.length,0)
  const last=digest(canvas.image)
  assert.equal(await gym.select(2),false)
  assert.equal(gym.status().sport,0)
  assert.equal(digest(canvas.image),last)
  assert.equal(requests.length,needed.chunks.length)
  fault='bad'
  assert.equal(await gym.select(2),false)
  assert.equal(requests.length,needed.chunks.length+1)
  assert.equal(digest(canvas.image),last)
  fault=null
  assert(await gym.select(2))
  assert.equal(requests.length,needed.chunks.length+2)
  assert.notEqual(digest(canvas.image),last)
  assert.equal(gym.report().assets.invalid,1)
  assert(await gym.select(2,1))
  assert.equal(requests.length,needed.chunks.length+2)
  assert.equal(gym.status().model,1)
  gym.dispose()
})

test('built-in chunks need no network, optional Ink transport and smooth transition use actual source poses',async()=>{
  const {files,meta,pack}=gymAssets(),host=clock(),canvas=plane()
  const gym=createGym(canvas,{meta,host,read:id=>files[id]})
  await gym.show()
  const still=digest(canvas.image)
  assert(await gym.select(2,1))
  assert.equal(gym.report().assets.requests,0)
  assert(gym.report().assets.builtin>0)
  assert.equal(digest(canvas.image),still)
  host.step(50)
  assert.notEqual(digest(canvas.image),still)
  const middle=digest(canvas.image)
  gym.seek(.05)
  assert.notEqual(digest(canvas.image),middle)
  gym.dispose()
  const requests=[]
  const wx={request({url,success}){
    const hash=url.split('/').at(-1).split('.')[0]
    requests.push(hash)
    success({statusCode:200,data:Uint8Array.from(pack.chunks.get(hash)).buffer})
  }}
  const app=createGym(canvas,{meta,host,read:id=>files[id],assets:{base:'https://example.invalid/poses',wx}})
  await app.show()
  assert(await app.select(3))
  assert.deepEqual(requests,meta.manifest.assets.find(t=>t.id==='rope').chunks.map(c=>c.sha256))
  app.dispose()
})

test('public imports expose the clock, optional readers, eye adapter and independent inspection tools',async()=>{
  const main=await import('aiui-mono3d')
  for(const key of ['createPlayback','createTimeline','PlaybackMetrics','blendRigidPose',
    'AssetLoader','AssetSlot','webReader','inkReader','opfsStore']){
    assert.equal(typeof main[key],'function',key)
  }
  assert.equal(typeof (await import('aiui-mono3d/misa-eye-v3/playback')).createEyePlayback,'function')
  assert.equal(typeof (await import('aiui-mono3d/inspection')).inspectMotion,'function')
  assert.equal(typeof (await import('aiui-mono3d/inspection/review')).reviewHTML,'function')
  assert.equal(typeof (await import('aiui-mono3d/assets/build')).buildAssets,'function')
})

test('the web adapter reads only the selected pose chunks over loopback, without executable downloads',async t=>{
  const {createServer}=await import('node:http')
  const {once}=await import('node:events')
  const {files,meta,pack}=gymAssets(),requests=[],reads=[]
  const server=createServer((req,res)=>{
    requests.push(req.url)
    const hash=req.url.match(/^\/motions\/([a-f0-9]{64})\.bin$/)?.[1]
    const part=pack.chunks.get(hash)
    if(!part){res.writeHead(404);res.end();return}
    res.end(part)
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>new Promise(resolve=>server.close(resolve)))
  const base='http://127.0.0.1:'+server.address().port+'/motions'
  const gym=createGym(plane(),{meta,host:clock(),read:id=>{reads.push(id);return files[id]},assets:{base}})
  t.after(()=>gym.dispose())
  await gym.show()
  assert.deepEqual(requests,[])
  assert(await gym.select(1))
  const expected=meta.manifest.assets.find(x=>x.id==='boxing').chunks.map(c=>'/motions/'+c.sha256+'.bin')
  assert.deepEqual(requests.sort(),expected.sort())
  assert.deepEqual(reads,['taichi','songfeng','boxing'])
  assert(await gym.select(1,0))
  assert.deepEqual(requests.sort(),expected)
})

test('pausing between callbacks presents the held pose before a camera cut or an outfit change',async()=>{
  const {Clock}=await import('./playback-fixtures.mjs')
  const host=new Clock(),canvas=plane()
  const gym=createGym(canvas,{meta,read:id=>files[id],host,blendMs:0})
  await gym.show()
  assert(await gym.select(3))
  host.advance(19) // Frame 1 of a 60 Hz clip, before the next 44 Hz callback.
  assert.equal(gym.status().frame,0)
  gym.pause(true)
  assert.equal(gym.status().frame,1)
  const a=digest(canvas.image)
  host.advance(4200)
  gym.rotate(45)
  assert.notEqual(digest(canvas.image),a)
  gym.rotate(0)
  assert.equal(digest(canvas.image),a)
  await gym.select(3,1)
  await gym.select(3,0)
  assert.equal(digest(canvas.image),a)
  assert(!host.raf&&!host.timer)
  gym.dispose()
})

function countExport(...args){
  return spawnSync(process.execPath,['tools/gym-present/actors/work.mjs',...args],
    {cwd:fileURLToPath(new URL('../',import.meta.url)),encoding:'utf8'})
}

test('Gym work counters preserve both output planes across the 44 stock controls',t=>{
  const dir=mkdtempSync(join(tmpdir(),'gym-work # '))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const app=join(dir,'project')
  gymProject(app,'zh')
  const run=countExport('.',app)
  assert.equal(run.status,0,run.stderr)
  assert.equal(run.stderr,'')
  assert(!run.stdout.includes(dir))
  const rows=run.stdout.trim().split('\n').map(line=>JSON.parse(line))
  assert.equal(rows.length,44)
  assert.equal(new Set(rows.map(r=>r.name)).size,44)
  assert.equal(rows[0].name,'fixed')
  assert.equal(rows[0].total[0],4376311)
  assert.equal(rows[0].actor[0],3392106)
  for(const row of rows){
    assert.equal(row.project,1)
    assert.equal(row.variant,'stock')
    for(const pair of [row.total,row.actor,row.scene,row.div,row.stores]){
      assert.equal(pair.length,2)
      assert.equal(pair[0],pair[1])
    }
    assert.equal(row.actor[0]+row.scene[0],row.total[0])
    assert.equal(row.savedPct,0)
  }
  for(const key of ['boxing','motion'])
    assert.deepEqual(readFileSync(join(app,'assets',key+'.wasm')),Buffer.from(files[key]))
})

test('Gym work counters reject missing arguments, changed code and mismatched motions before output',t=>{
  const dir=mkdtempSync(join(tmpdir(),'gym-work # '))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const app=join(dir,'project')
  gymProject(app,'zh')
  function reject(args,pattern){
    const result=countExport(...args)
    assert.equal(result.status,1)
    assert.equal(result.stdout,'')
    assert.match(result.stderr,pattern)
    assert(!result.stderr.includes(dir))
  }
  reject([],/node tools\/gym-present\/actors\/work.mjs/)
  reject([dir,app],/node tools\/gym-present\/actors\/work.mjs/)
  reject(['.',app,join(dir,'missing')],/Cannot verify local Gym projects/)
  for(const key of ['boxing','motion']){
    const file=join(app,'assets',key+'.wasm'),data=Buffer.from(files[key])
    data[data.length-1]^=1
    writeFileSync(file,data)
    reject(['.',app],key==='boxing'?/Unsupported Gym actor/:/Unexpected Gym motion/)
    writeFileSync(file,files[key])
  }
  writeFileSync(join(app,'assets/boxing.wasm'),Buffer.alloc(8))
  reject(['.',app],/Unexpected Gym asset/)
})
