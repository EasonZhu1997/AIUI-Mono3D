// Focused Ink Web navigation regression. No change to the catalog's static-page rules.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdirSync,readFileSync,writeFileSync,cpSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {setTimeout as wait} from 'node:timers/promises'
import {startServer,launch,pageLines,isProblem} from './cdp.mjs'

import {edges,exercise,verifyEdges,paused,moving,verifyNavigation} from './resume-edges.mjs'

const [outArg,sdk22,sdk21,...more]=process.argv.slice(2)
const extra=more[0]==='--edges'
if(!sdk21||more.length!==Number(extra))throw Error('node tools/ink-sdk/resume.mjs <new-dir> <sdk-0.22.1> <sdk-0.21.1> [--edges]')
const root=fileURLToPath(new URL('../../',import.meta.url)),out=resolve(outArg)
mkdirSync(out)
const projects=[]
for(const subject of ['Horse','Jog','Open'])for(const mode of ['native','direct','buffered','cycle'])
  projects.push({id:'rg/'+subject+'-'+mode,build:dir=>['tools/rg-realtime.mjs',dir,subject,mode]})
projects.push({id:'sequence/app',build:dir=>['tools/sequence-bench.mjs','--app',dir]})
if(extra)projects.push({id:'control/paused',build:dir=>['tools/misa-360.mjs',dir,'zh','stock']})
const save=(f,data)=>writeFileSync(join(out,f+'.json'),JSON.stringify(data,null,2),{flag:'wx'})

function buildPage({id,build}){
  const name=id.replace('/','-'),dir=join(out,name)
  execFileSync(process.execPath,build(dir),{cwd:root})
  const app=JSON.parse(readFileSync(join(dir,'app.json')))
  const file=app.pages[0]+'.ink',ink=readFileSync(join(dir,file),'utf8')
  const bytes=Buffer.byteLength(ink)
  assert(bytes>0&&bytes<=131072)
  // Same text-free view and real blank-page push/pop as func.mjs. The token
  // lives on the page instance, not the module or the desktop host.
  const variant=dir+'-nav'
  cpSync(dir,variant,{recursive:true})
  const source=ink.replace('export default {',`export default {
    onMessage(e){
      ${id==='control/paused'?"if(e.data.m3d==='probe')console.log('PAUSE '+JSON.stringify([this.instance,this.paused,this.mode,this.yaw]))":''}
      console.log('RESUME '+this.instance+' '+e.data.m3d)
      if(e.data.m3d==='hide')wx.navigateTo({url:'/pages/m3dblank/index'})
    },`).replace('onReady(){',`onReady(){
      this.instance=Math.random()
      console.log('RESUME '+this.instance+' ready')`).replace('<style>','<style>text{opacity:0;}')
  assert.notEqual(source,ink)
  writeFileSync(join(variant,file),source)
  mkdirSync(join(variant,'pages/m3dblank'))
  writeFileSync(join(variant,'pages/m3dblank/index.ink'),`<script setup>
import wx from 'wx'
export default {onMessage(){wx.navigateBack()}}
</script>
<page><view style="width:480px;height:352px;background-color:#000"></view></page>
`)
  app.pages.push('pages/m3dblank/index')
  writeFileSync(join(variant,'app.json'),JSON.stringify(app))
  return {id,name,dir,variant,bytes,sha256:createHash('sha256').update(ink).digest('hex')}
}

function canvas(){
  const bytes=document.getElementById('c').getContext('2d').getImageData(0,0,480,352).data
  let lit=0,hash=2166136261
  for(let i=0;i<bytes.length;i+=4){
    const rgb=bytes[i]|bytes[i+1]<<8|bytes[i+2]<<16
    if(bytes[i]>24||bytes[i+1]>24||bytes[i+2]>24)lit++
    hash=Math.imul(hash^rgb,16777619)
  }
  return {lit,hash:hash>>>0}
}
async function samples(p,at){
  const start=performance.now(),rows=[]
  for(const ms of at){
    await wait(Math.max(0,start+ms-performance.now()))
    const image=await p.ev('('+canvas+')()')
    rows.push({...image,ms:Math.round(performance.now()-start)})
  }
  return rows
}
async function check(p,r){
  for(let i=0;i<120;i++){
    if(await p.ev('window.ready===true').catch(()=>false)&&(await samples(p,[0]))[0].lit)break
    await wait(100)
    if(i===119)throw Error('no initial frame')
  }
  await p.ev('__clock.thaw()')
  const send=m=>p.ev("view.dispatchMessageEvent({m3d:'"+m+"'});0")
  r.before=await samples(p,[100,400,800])
  moving(r.before)
  r.cycles=[]
  for(let i=0;i<2;i++){
    const cycle={}
    r.cycles.push(cycle)
    await send('hide')
    cycle.hidden=await samples(p,i?[200,500]:[400,1200])
    await send('show')
    cycle.after=await samples(p,i?[50,150,300,500,750]:[50,100,150,250,400,800,1200,1500,1900,2300])
    await send('probe')
    const first=cycle.after.find(x=>x.lit)
    cycle.changedMs=cycle.after.find(f=>f.lit&&f.hash!==first?.hash)?.ms??null
  }
  await wait(150)
  verifyNavigation({...r,logs:pageLines(p.console)})
}
const cases=projects.map(buildPage)
if(extra)for(const c of cases)if(c.id!=='control/paused')c.variant=edges(c)
save('projects',cases)
const browser=await launch(),results=[]
try{
  for(const [sdk,version] of [[sdk22,'0.22.1'],[sdk21,'0.21.1']]){
    assert.equal(JSON.parse(readFileSync(join(sdk,'package.json'))).version,version)
    const server=await startServer(sdk,{fps:60}),url='http://127.0.0.1:'+server.port+'/'
    try{
      for(const item of cases){
        server.setBundle(item.variant)
        const p=await browser.open(url),r={id:item.id,version}
        try{
          if(!extra)await check(p,r)
          else if(item.id==='control/paused')await paused(p,r,samples)
          else await exercise(p,r,samples)
        }catch(e){r.error=e.stack}
        finally{
          await p.ev('view.destroy();0').catch(e=>{r.destroyError=e.message})
          await wait(200)
          r.logs=pageLines(p.console)
          r.problems=[...p.exceptions,...p.console.filter(isProblem)]
          r.external=p.network.filter(u=>!u.startsWith(url)&&!u.startsWith('data:')&&!u.startsWith('blob:'))
          await p.close()
        }
        if(extra&&item.id!=='control/paused'){
          try{verifyEdges(r)}catch(e){r.error??=e.stack}
        }
        r.pass=!r.error&&!r.destroyError&&!r.external.length&&!r.problems.length
        results.push(r)
        save(version+'-'+item.name,r)
        console.log(version,item.id,r.pass,r.cycles?.map(c=>c.changedMs)??'',r.error?.slice(0,140)??'')
      }
    }finally{server.close()}
  }
}finally{await browser.close();save('summary',results)}
assert.equal(results.length,extra?28:26)
assert.deepEqual(results.filter(r=>!r.pass).map(r=>r.version+' '+r.id),[])
