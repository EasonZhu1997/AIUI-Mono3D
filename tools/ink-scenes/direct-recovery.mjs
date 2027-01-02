// node tools/ink-scenes/direct-recovery.mjs NEW.ink
// After the sixth marker retain the last frame and leave Back to the host.
// A host can decline a script's close request even after the last submit.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {Misa360} from '../../examples/characters/misa-360/misa.js'
import {eyeKernel} from '../playback-fixtures.mjs'
import {change,compact,hash,inspectPage,pack} from './codec.mjs'
import {eyeSlice} from './sources.mjs'
import {registerPage} from './verify.mjs'

function restoreModule(header,track){
  const bytes=new Uint8Array(header[2]+track[2])
  bytes.set(decodeInk(header))
  bytes.set(decodeInk(track),header[2])
  return bytes
}

// Read the canvas only in still phases. This cannot detect compositor or
// optical persistence. The blank is one separate clear + flush, excluded
// from the count of completed animation submissions.
function recovery(page,ctx){
  let stage=0,start=0,sends=0,timer=null,closed=false
  function mark(name,label,check=false){
    const at=performance.now(),wall=Date.now()
    let lit=null,bad=null
    if(check)try{
      const data=ctx.getImageData(0,0,480,352).data,expected=page.actor.pixels
      if(data.length===480*352*4&&expected?.length===data.length){
        lit=bad=0
        for(let i=0;i<data.length;i++){
          if(i%4===1&&data[i]&&data[i+2])lit++
          if(data[i]!==(name==='clear'?0:expected[i]))bad++
        }
      }
    }catch{lit=bad=null}
    if(closed&&name!=='interrupted'&&name!=='error')return
    console.log('M3DIRECT '+JSON.stringify([name,wall,Math.round(at*1000),
      Math.round(page.previous*1e6),Math.round(page.yaw*1e4),sends,lit,bad]))
    if(label&&!closed)page.setData({hint:label})
  }
  function stop(name){
    if(closed)return
    closed=true
    const pending=timer
    timer=null
    if(pending)clearTimeout(pending.id)
    if(name)mark(name)
  }
  function fail(){stop('error');page.loop?.hide()}
  function wait(fn){
    if(closed)return
    const job=timer={}
    job.id=setTimeout(()=>{
      if(closed||job!==timer)return
      timer=null
      try{fn()}catch{fail()}
    },2000)
    if(closed)clearTimeout(job.id)
  }
  function toggle(){page.onKeyUp({code:'KeyP',trial:true})}
  function restore(){
    page.actor.invalidate()
    page.loop.invalidate()
    mark('restore','4  原姿恢复',true)
    wait(()=>{
      start=page.previous
      stage=3
      toggle()
      mark('resume','5  继续')
    })
  }
  function clear(){
    ctx.clearRect(0,0,480,352)
    if(closed)return
    ctx.flush()
    mark('clear','3  画布清空',true)
    wait(restore)
  }
  function submit(){
    if(closed)return
    sends++
    if(stage===0){
      start=page.previous
      stage=1
      mark('run','1  转向')
    }else if((stage===1||stage===3)&&page.previous-start>=3){
      stage++
      toggle()
      if(stage===2){
        mark('pause','2  暂停',true)
        wait(clear)
      }else{
        mark('finish','6  已结束，请按返回键退出',true)
        stop()
        page.loop?.hide()
      }
    }
  }
  return {submit,fail,stop,get closed(){return closed}}
}

async function build(){
  const root=mkdtempSync(join(tmpdir(),'direct-jog-')),dir=join(root,'page')
  let page
  try{
    execFileSync(process.execPath,[fileURLToPath(new URL('../misa-360.mjs',import.meta.url)),'--eye-v3',dir,'zh','r2'])
    page=readFileSync(join(dir,'pages/index/index.ink'),'utf8')
  }finally{rmSync(root,{recursive:true,force:true})}
  const {kernel,prefix,track}=eyeSlice('r2')
  const data=JSON.stringify([pack(prefix),pack(track,648,1,3,true)])
  const replace=(key,code)=>{page=change(page,key,code)}
  replace("import model from '../../assets/misa360.wasm'",'const model={arrayBuffer:()=>('+restoreModule+')(...'+data+')}\n'+recovery)
  replace('<image class="logo" src="/assets/icon.png"/>','')
  replace('this.mode=0','this.mode=6')
  replace('if(elapsed-this.start>=6){this.start=elapsed;this.mode=(this.mode+1)%8}','')
  replace('createPlaybackCheckpoint(wx,{profile:', 'createPlaybackCheckpoint(null,{profile:')
  replace('this.loop=createDirectShowcase(ctx,','this.check=recovery(this,ctx)\n      this.loop=createDirectShowcase(ctx,')
  replace('},{buffered:false,host:','},{onSubmit:this.check.submit,onError:this.check.fail,host:')
  replace('if(!this.hidden)this.resume()', 'if(!this.hidden&&!this.interrupted)this.resume()')
  replace('  onHide(){',"  onHide(){this.interrupted=true;this.check?.stop('interrupted');")
  replace('  onShow(){','  onShow(){if(this.interrupted||this.check?.closed)return;')
  replace('  onKeyUp(event){',`  onKeyUp(event){
    if(!event.trial){
      if(!this.dead&&!this.hidden&&!this.interrupted&&!this.check?.closed){
        this.interrupted=true
        this.check?.stop('interrupted')
        this.loop?.hide()
        this.setData({hint:'已中断，请按返回键退出'})
      }
      return
    }`)
  return {page:await compact(page),kernel}
}

async function replay(spec,interrupt,legacy=false){
  const {app,host,ctx,log}=registerPage(spec,legacy,{epoch:1700000000000})
  const ref=new Misa360(eyeKernel('misa-eye-v3'))
  const back=()=>app.onKeyUp({code:'Backspace',preventDefault(){assert.fail('Back was consumed')}})
  ctx.getImageData=()=>({data:ctx.bytes.slice()})
  app.onShow()
  const ready=app.onReady()
  if(interrupt==='loading')back()
  await ready
  if(interrupt==='loading'){
    app.onShow()
    assert(!host.timer&&!host.raf&&!ctx.flushes&&!log.length)
    app.onUnload()
    return
  }
  const steps=[]
  let stale,frame
  for(let i=0;i<800&&(log.length||host.raf||host.timer);i++){
    // A timer-only host can submit synchronously inside show().
    if(!log.length){
      if(host.timer){stale=host.timer.fn;host.wake()}
      else{frame=host.raf;host.pulse(host.nowMs+1000/48)}
    }
    for(const line of log.splice(0)){
      assert(line.startsWith('M3DIRECT '))
      const row=JSON.parse(line.slice(9)),[name,,,,,sends,lit,bad]=row
      steps.push(row)
      assert.equal(ctx.flushes,sends+Number(steps.some(s=>s[0]==='clear')))
      if(name==='clear')assert.equal(lit,0)
      else{
        const expected=ref.frame(6,app.previous,app.yaw*Math.PI/180,0,.95)
        assert(Buffer.from(ctx.bytes.buffer).equals(Buffer.from(expected)))
        if(lit!=null)assert(lit>0)
      }
      if(!['run','resume'].includes(name))assert.equal(bad,0)
      if(name===({pause:'pause',hide:'clear',unload:'restore',key:'pause'})[interrupt]){
        const late=host.timer.fn
        if(interrupt==='key')back()
        else if(interrupt==='unload')app.onUnload()
        else app.onHide()
        app.onShow()
        late()
        frame?.()
        assert(!host.timer&&!host.raf)
        assert.equal(JSON.parse(log[0].slice(9))[0],'interrupted')
        app.onUnload()
        assert(app.dead&&!app.loop&&!app.actor)
        return
      }
    }
  }
  assert.deepEqual(steps.map(r=>r[0]),['run','pause','clear','restore','resume','finish'])
  const [run,pause,clear,restore,resume,finish]=steps
  assert(pause[3]-run[3]>=3000000)
  assert.equal(clear[2]-pause[2],2000000)
  assert.equal(restore[2]-clear[2],2000000)
  assert.equal(resume[2]-restore[2],2000000)
  for(const r of [clear,restore,resume])assert.deepEqual(r.slice(3,5),pause.slice(3,5))
  assert.equal(clear[5],pause[5])
  assert.equal(restore[5],pause[5]+1)
  assert.equal(restore[6],pause[6])
  assert(finish[3]-resume[3]>=3000000&&finish[5]>resume[5])
  assert(app.paused&&!host.timer&&!host.raf)
  assert.match(app.data.hint,/返回/)
  const held=Buffer.from(ctx.bytes),count=ctx.flushes
  const idle=()=>{
    stale()
    frame?.()
    assert(!host.timer&&!host.raf&&!log.length)
    assert.equal(ctx.flushes,count)
    assert(held.equals(Buffer.from(ctx.bytes.buffer)))
  }
  host.advance(host.nowMs+30000)
  idle()
  back()
  assert(!app.dead)
  idle()
  app.onHide()
  app.onShow()
  idle()
  app.onUnload()
  assert(app.dead&&!app.loop&&!app.actor)
  idle()
}

const [dest,...rest]=process.argv.slice(2)
if(!dest?.endsWith('.ink')||rest.length)throw Error('Provide one new .ink file')
const spec=await build(),info=inspectPage(spec.page,'direct-recovery')
assert.doesNotMatch(spec.page,/\bwindow\s*\.\s*close\s*\(/)
for(const stop of [null,'loading','pause','hide','unload','key'])await replay(spec,stop)
await replay(spec,null,true)
writeFileSync(dest,spec.page,{flag:'wx'})
assert.equal(hash(readFileSync(dest)),info.sha256)
console.log(JSON.stringify({...info,replay:true,idleAfterMs:30000,manualBack:true,interruption:true,layer:null}))
