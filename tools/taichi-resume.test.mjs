// Generated Tai Chi Ink and real motion data. Set AIX_CLI to also execute
// the official Reader's extracted page after checking and packing each locale.
import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createHash} from 'node:crypto'
import {Clock,plane} from './playback-fixtures.mjs'
import {verifyAix} from './aix-readback.mjs'
import {checkPlayer} from './dist-check.mjs'
import {createPlaybackCheckpoint} from '../lib/playback-checkpoint.js'
import {MisaTaiChi,formAt} from '../examples/characters/misa-taichi/actor.js'
import {layeredPage} from './aix-layers/pages.mjs'
import {planFor,catalog} from './aix-layers/catalog.mjs'

const root=mkdtempSync(join(tmpdir(),'misa-pause-'))
after(()=>rmSync(root,{recursive:true,force:true}))
const langs=['zh','en','ja','fr']
const read=file=>readFileSync(new URL('../'+file,import.meta.url))
const ui=JSON.parse(read('examples/characters/misa-taichi/ui.json'))
const version=JSON.parse(read('package.json')).version
const releases=new Map()
function project(lang='zh'){
  if(releases.has(lang))return releases.get(lang)
  const dir=join(root,lang),cli=process.env.AIX_CLI
  execFileSync(process.execPath,['tools/taichi.mjs',dir,lang])
  let path=dir
  if(cli){
    assert.deepEqual(JSON.parse(execFileSync(cli,['check',dir,'--format','json'])).diagnostics,[])
    execFileSync(cli,['pack',dir,'-o',dir+'.aix'])
    path=dir+'-reader'
    verifyAix(dir+'.aix',dir,path)
  }
  const ink=readFileSync(join(path,'pages/index/index.ink'),'utf8')
  checkPlayer(ink,'taichi',lang,['taichi'])
  const bytes=readFileSync(join(path,'assets/taichi.wasm'))
  assert(bytes.equals(read('examples/characters/misa-taichi/taichi.wasm')))
  const release={bytes,ink}
  releases.set(lang,release)
  return release
}

function storage(){
  const files=new Map()
  return {files,now:1000,writes:0,reads:0,
    getStorageSync(key){
      this.reads++
      return files.has(key)?JSON.parse(files.get(key)):undefined
    },
    setStorageSync(key,value){this.writes++;files.set(key,JSON.stringify(value))},
    removeStorageSync:key=>files.delete(key)}
}

function mount(disk,{source=project(),raf=false}={}){
  const host=new Clock(),ctx=plane(),images=[]
  const {ink,bytes}=source,put=ctx.putImageData
  ctx.putImageData=(img,x,y)=>{
    assert.deepEqual([img.w,img.h,x,y],[480,352,0,0])
    images.push(Buffer.from(img.data))
    put(img,x,y)
  }
  const body=ink.split('<script setup>')[1].split('</script>')[0]
    .replace(/^import .+$/gm,'').replace('export default {','return {')
  const run=Function('wx','model','performance','requestAnimationFrame','cancelAnimationFrame',
    'setTimeout','clearTimeout','Date',body)
  disk.createCanvasContext=()=>ctx
  const page=run(disk,{arrayBuffer:()=>bytes},host,
    raf?host.requestAnimationFrame.bind(host):null,raf?host.cancelAnimationFrame.bind(host):null,
    host.setTimeout.bind(host),host.clearTimeout.bind(host),class extends Date{static now(){return disk.now}})
  page.setData=data=>Object.assign(page.data,data)
  function key(code){
    let prevented=0
    page.onKeyUp({code,preventDefault(){prevented++}})
    assert.equal(prevented,code==='Backspace'?0:1)
  }
  function close(){
    page.onUnload();page.onUnload();page.onShow()
    assert(!page.loop&&!page.actor&&!host.timer&&!host.raf)
  }
  async function open(){
    page.onShow();page.onShow()
    await page.onReady()
    if(raf&&host.timer)host.wake()
    assert(page.loop)
    assert.equal(images.length,1)
    assert.equal(ctx.flushes,1)
  }
  return {page,ctx,host,images,key,close,open}
}

async function pause(disk,options={},code='KeyP'){
  const a=mount(disk,options)
  await a.open()
  if(options.raf)a.host.pulse(144625.25)
  a.host.wake(144625.25)
  a.key(code)
  assert(a.page.paused&&!a.host.timer&&!a.host.raf)
  assert.equal(a.page.time,144.62525)
  return a
}

for(const [i,lang] of langs.entries())test('Tai Chi '+lang+' restores the paused pose on the only first upload',async t=>{
  const disk=storage(),source=project(lang),raf=!!(i%2)
  const a=await pause(disk,{source,raf},['KeyP','Enter','Space','NumpadEnter'][i])
  const expected=a.images.at(-1)
  const ref=new MisaTaiChi(new WebAssembly.Instance(new WebAssembly.Module(source.bytes)).exports)
  assert(expected.equals(Buffer.from(ref.frame(144.62525,0,121))))
  assert.equal(disk.writes,0)
  a.page.onHide();a.page.onHide();a.close()
  assert.equal(disk.writes,1)
  const [[key,raw]]=disk.files
  assert.match(key,/^mono3d\.progress\.taichi-1\.[a-f0-9]{64}$/)
  assert.match(JSON.parse(raw),/^1\|1000\|144625\.25\|1\|\d+$/)
  const b=mount(disk,{source,raf})
  await b.open()
  assert(b.page.paused&&!b.host.timer&&!b.host.raf)
  assert.equal(b.page.data.hint,ui[lang].paused)
  assert.equal(b.page.time,a.page.time)
  assert.equal(b.page.last,formAt(a.page.time))
  assert(b.images[0].equals(expected))
  assert.equal(disk.files.size,0)
  b.close()
  const c=mount(disk,{source,raf})
  await c.open()
  assert(!c.page.paused&&c.page.time===0)
  assert(c.images[0].equals(Buffer.from(ref.frame(0,0,121))))
  c.close()
  assert.equal(disk.writes,1)
  t.diagnostic(JSON.stringify({lang,bytes:Buffer.byteLength(source.ink),reader:!!process.env.AIX_CLI,
    first:createHash('sha256').update(expected).digest('hex')}))
})

test('live hide, re-show, cold restart, native Back and uninterrupted 315 s wrap',async()=>{
  const disk=storage(),a=await pause(disk)
  a.key('ArrowRight');a.key('ArrowDown')
  assert.equal(a.page.time,168)
  const held=a.images.at(-1)
  a.page.onHide();a.page.onShow();a.page.onShow()
  assert(!a.host.timer&&a.images.at(-1).equals(held))
  assert.equal(disk.files.size,0)
  a.close()
  const b=mount(disk)
  await b.open()
  assert(b.page.paused&&b.page.time===168&&b.page.yaw===0)
  b.key('KeyR')
  assert(b.host.timer&&!b.page.paused&&b.page.time===0)
  b.host.wake(314990)
  assert.equal(b.page.last,23)
  b.host.wake(315000)
  assert.equal(b.page.last,0)
  assert(Math.abs(b.page.time)<1e-9)
  b.close()
  assert.equal(disk.files.size,0)
  const c=await pause(disk)
  c.key('Backspace');c.close()
  assert.equal(disk.files.size,0)
  const d=await pause(disk)
  d.key('KeyP');d.close()
  assert.equal(disk.files.size,0)
})

test('a hidden load leaves the pause untouched, then resumes on the original clock without catching up',async()=>{
  const disk=storage(),a=mount(disk)
  await a.open()
  a.host.wake(314977.75)
  a.key('Space')
  a.close()
  const reads=disk.reads,b=mount(disk,{raf:true})
  b.page.onShow()
  const loading=b.page.onReady()
  b.page.onHide()
  await loading
  assert.equal(disk.reads,reads)
  assert.equal(disk.files.size,1)
  assert(!b.images.length&&!b.host.raf&&!b.host.timer)
  b.host.nowMs=60000
  b.page.onShow();b.page.onShow()
  assert(b.page.paused&&b.images.length===1&&b.images[0].equals(a.images.at(-1)))
  assert.equal(disk.files.size,0)
  b.key('Space')
  b.host.pulse(60050);b.host.wake(60050)
  assert(Math.abs(b.page.time-.02775)<1e-9)
  b.close()
  assert.equal(disk.files.size,0)
})

test('turning a restored pose is not a second user pause',async()=>{
  const disk=storage(),first=await pause(disk)
  first.close()
  const next=mount(disk)
  await next.open()
  next.key('ArrowRight')
  assert.equal(next.page.yaw,45)
  next.close()
  assert.equal(disk.files.size,0)
  assert.equal(disk.writes,1)
})

test('a show inside a pause write clears the live marker without starting a second clock',async()=>{
  const disk=storage(),a=await pause(disk)
  const write=disk.setStorageSync.bind(disk)
  disk.setStorageSync=(key,value)=>{
    disk.setStorageSync=write
    a.page.onShow();a.page.onShow()
    write(key,value)
  }
  const count=a.images.length
  a.page.onHide()
  assert(!a.page.hidden&&a.page.paused&&!a.host.timer&&!a.host.raf)
  assert.equal(a.images.length,count+1)
  assert.equal(disk.files.size,0)
  a.page.onKeyUp({get code(){a.key('Backspace');return 'ArrowDown'},
    preventDefault(){assert.fail('obsolete key')}})
  a.close()
  assert.equal(disk.files.size,0)
})

test('locale, release, motion and one-form pages cannot take each other’s pause',async()=>{
  const disk=storage()
  const a=await pause(disk)
  a.close()
  const [[key,raw]]=disk.files
  const other=mount(disk,{source:project('fr')})
  await other.open()
  assert(!other.page.paused)
  other.key('Backspace');other.close()
  assert.deepEqual([...disk.files],[[key,raw]])
  const hd=read('examples/characters/misa-taichi/taichi-hd.wasm')
  const swapped=mount(disk,{source:{ink:project().ink,bytes:hd}})
  await swapped.open()
  assert(!swapped.page.paused)
  swapped.key('KeyP');swapped.close()
  assert.deepEqual([...disk.files],[[key,raw]])
  const plan=planFor('Misa-TaiChi'),reads=disk.reads
  const layer=mount(disk,{source:{ink:layeredPage(project().ink,catalog(plan),'zh',{}),bytes:plan.core[plan.name]}})
  await layer.open()
  layer.key('KeyP');layer.key('Backspace');layer.close()
  assert.equal(disk.reads,reads)
  assert.deepEqual([...disk.files],[[key,raw]])
  const profile=(v,bytes)=>'taichi-1.'+createHash('sha256').update(JSON.stringify([v,'zh']))
    .update(read('examples/characters/misa-taichi/tracks.json').toString().replaceAll('\r\n','\n')).update(bytes).digest('hex')
  const {bytes}=project()
  assert.equal(key,'mono3d.progress.'+profile(version,bytes))
  for(const id of [profile('old',bytes),profile(version,hd)]){
    const p=createPlaybackCheckpoint(disk,{profile:id,durationMs:315000,now:()=>disk.now})
    assert.equal(p.take(),null)
    assert(p.hide(125,true))
    const foreign='mono3d.progress.'+id,value=disk.files.get(foreign)
    disk.files.set(key,value)
    const b=mount(disk)
    await b.open()
    assert(!b.page.paused&&b.page.time===0)
    assert.equal(disk.files.get(foreign),value)
    b.close()
  }
})

test('expired, corrupt, unavailable or unverifiable storage falls back to the ordinary first frame',async()=>{
  const valid=storage()
  const first=await pause(valid)
  first.close()
  const [[key,value]]=valid.files
  for(const change of [d=>{d.now=999},d=>{d.now+=1800001},d=>d.files.set(key,'{'),
    d=>d.files.set(key,value.replace('144625','144626')),d=>{d.removeStorageSync=()=>{throw Error('readonly')}},
    d=>{d.getStorageSync=()=>{throw Error('unsupported')}},d=>{delete d.getStorageSync}]){
    const disk=storage()
    disk.files.set(key,value)
    change(disk)
    const a=mount(disk)
    await a.open()
    assert(!a.page.paused&&a.page.time===0&&a.host.timer)
    a.close()
  }
  for(const disk of [{},{setStorageSync(){throw Error('quota')},getStorageSync(){},removeStorageSync(){}}]){
    const old=await pause(disk)
    old.close()
  }
})

for(const step of ['read','remove','write'])test('reentrant unload during '+step+' cannot publish a stale loop or lose an interrupted pause',async()=>{
  const disk=storage(),a=await pause(disk)
  const b=mount(disk)
  if(step==='write'){
    const put=disk.setStorageSync.bind(disk)
    disk.setStorageSync=(key,value)=>{a.page.onUnload();put(key,value)}
    a.page.onHide()
    assert(!a.page.loop&&!a.host.timer)
  }else{
    a.close()
    const name=step==='read'?'getStorageSync':'removeStorageSync',call=disk[name].bind(disk)
    disk[name]=key=>{disk[name]=call;b.page.onUnload();return call(key)}
    b.page.onShow()
    await b.page.onReady()
    assert(!b.page.loop&&!b.host.timer&&!b.images.length)
  }
  assert.equal(disk.files.size,1)
  const c=mount(disk)
  await c.open()
  assert(c.page.paused&&c.images[0].equals(a.images.at(-1)))
  c.close()
  assert.equal(disk.files.size,0)
})

for(const step of ['label','allocation'])test('unload during first restored '+step+' keeps the unpresented pause',async()=>{
  const disk=storage(),a=await pause(disk)
  a.close()
  const b=mount(disk)
  if(step==='label')b.page.setData=()=>b.page.onUnload()
  else{
    const allocate=b.ctx.createImageData
    b.ctx.createImageData=(...args)=>{b.page.onUnload();return allocate(...args)}
  }
  b.page.onShow()
  await b.page.onReady()
  assert(!b.page.loop&&!b.host.timer&&!b.images.length&&!b.ctx.flushes)
  assert.equal(disk.files.size,1)
  const next=mount(disk)
  await next.open()
  assert(next.page.paused&&next.images[0].equals(a.images.at(-1)))
  next.close()
  assert.equal(disk.files.size,0)
})
