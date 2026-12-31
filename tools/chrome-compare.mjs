// Offline page pixel check in isolated headless Chrome (anonymous pipes,
// fresh profile, name resolution disabled, profile removed afterwards).
// A virtual clock replaces performance.now, requestAnimationFrame and the
// timers, so two builds of a page produce comparable canvases. It records
// script exceptions, console errors and any http/https/ws request.
// Usage: node tools/chrome-compare.mjs name=path[?query] ... > result.json
import {spawn} from 'node:child_process'
import {EventEmitter,once} from 'node:events'
import {existsSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {setTimeout as delay} from 'node:timers/promises'

const chrome=process.env.CHROME_BIN||['/usr/bin/google-chrome','/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(existsSync)
if(!chrome)throw Error('Set CHROME_BIN to a local Chrome/Chromium executable')
const marks=(process.env.MARKS??'30,60,120').split(',').map(Number)
const stepMs=Number(process.env.STEP_MS??25)

function shim(){
  let now=0,serial=0
  const frames=new Map(),timers=new Map()
  performance.now=()=>now
  window.requestAnimationFrame=cb=>{frames.set(++serial,cb);return serial}
  window.cancelAnimationFrame=id=>frames.delete(id)
  window.setTimeout=(cb,ms=0,...args)=>{timers.set(++serial,{cb,at:now+Math.max(0,+ms||0),args});return serial}
  window.clearTimeout=id=>timers.delete(id)
  window.setInterval=(cb,ms=0,...args)=>{const id=++serial;timers.set(id,{cb,at:now+Math.max(1,+ms||1),args,every:Math.max(1,+ms||1)});return id}
  window.clearInterval=window.clearTimeout
  window.__uploads=0
  const put=CanvasRenderingContext2D.prototype.putImageData
  CanvasRenderingContext2D.prototype.putImageData=function(...a){window.__uploads++;return put.apply(this,a)}
  window.__step=ms=>{
    const end=now+ms
    for(;;){
      let next=null
      for(const [id,t] of timers)if(t.at<=end&&(!next||t.at<next.t.at))next={id,t}
      if(!next)break
      now=Math.max(now,next.t.at)
      if(next.t.every)next.t.at+=next.t.every;else timers.delete(next.id)
      next.t.cb(...next.t.args)
    }
    now=end
    const queued=[...frames];frames.clear()
    for(const [,cb] of queued)cb(now)
  }
  window.__hash=()=>{
    const out=[]
    for(const c of document.querySelectorAll('canvas')){
      try{
        const {data}=c.getContext('2d').getImageData(0,0,c.width,c.height)
        let h=2166136261
        for(let i=0;i<data.length;i++)h=Math.imul(h^data[i],16777619)>>>0
        out.push([c.width,c.height,h])
      }catch(e){out.push(String(e))}
    }
    return out
  }
}

const profile=mkdtempSync(join(tmpdir(),'mono3d-compare-'))
const browser=spawn(chrome,['--headless','--disable-background-networking','--disable-sync',
  '--disable-component-update','--disable-default-apps','--no-pings','--host-resolver-rules=MAP * ~NOTFOUND',
  '--no-first-run','--no-default-browser-check','--user-data-dir='+profile,
  '--remote-debugging-pipe','about:blank'],{stdio:['ignore','ignore','inherit','pipe','pipe']})
const closed=once(browser,'close')
const events=new EventEmitter(),pending=new Map()
let serial=0,buffer=''
const fail=error=>{for(const r of pending.values())r.reject(error)}
browser.on('error',fail);browser.on('exit',code=>fail(Error('Browser exited '+code)))
browser.stdio[4].setEncoding('utf8').on('data',data=>{
  buffer+=data
  for(let i;(i=buffer.indexOf('\0'))>=0;){
    const msg=JSON.parse(buffer.slice(0,i));buffer=buffer.slice(i+1)
    if(!msg.id)events.emit(msg.method,msg.params)
    else if(msg.error)pending.get(msg.id)?.reject(Error(msg.error.message))
    else pending.get(msg.id)?.resolve(msg.result)
  }
})
const send=(method,params={},sessionId)=>new Promise((resolve,reject)=>{
  const id=++serial
  pending.set(id,{resolve,reject})
  browser.stdio[3].write(JSON.stringify({id,method,params,sessionId})+'\0')
}).finally(()=>{})

const results={}
try{
  const {product}=await send('Browser.getVersion')
  for(const spec of process.argv.slice(2)){
    const [name,target]=[spec.slice(0,spec.indexOf('=')),spec.slice(spec.indexOf('=')+1)]
    const [path,query='']=target.split('?')
    const problems=[],requests=[]
    const {targetId}=await send('Target.createTarget',{url:'about:blank'})
    const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true})
    const call=(m,p)=>send(m,p,sessionId)
    const listeners=[
      ['Runtime.exceptionThrown',({exceptionDetails:e})=>problems.push('exception: '+(e.exception?.description??e.text))],
      ['Runtime.consoleAPICalled',e=>{if(e.type==='error')problems.push('console.error: '+e.args.map(a=>a.value??a.description).join(' ').slice(0,200))}],
      ['Network.requestWillBeSent',({request})=>{if(/^(https?|wss?):/.test(request.url))requests.push(request.url.slice(0,160))}]
    ]
    for(const [n,f] of listeners)events.on(n,f)
    for(const d of ['Page','Runtime','Network'])await call(d+'.enable')
    await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+shim+')()'})
    const loaded=once(events,'Page.loadEventFired',{signal:AbortSignal.timeout(30000)})
    const url=pathToFileURL(resolve(path));if(query)url.search=query
    const nav=await call('Page.navigate',{url:url.href})
    if(nav.errorText)throw Error(nav.errorText)
    await loaded
    const frames=[]
    let step=0
    const evaluate=async expression=>{
      const {result,exceptionDetails}=await call('Runtime.evaluate',{expression,returnByValue:true})
      if(exceptionDetails)problems.push('evaluate: '+(exceptionDetails.exception?.description??exceptionDetails.text))
      return result?.value
    }
    for(const mark of marks){
      for(;step<mark;step++){
        await evaluate('__step('+stepMs+')')
        // Let promise continuations (Wasm instantiation, async init) run.
        await delay(step<20?20:2)
      }
      frames.push({step:mark,uploads:await evaluate('__uploads'),canvases:await evaluate('__hash()')})
    }
    results[name]={path,query,frames,problems,requests}
    for(const [n,f] of listeners)events.off(n,f)
    await send('Target.closeTarget',{targetId})
  }
  console.log(JSON.stringify({product,offline:true,stepMs,marks,results},null,1))
}finally{
  if(browser.exitCode===null&&browser.signalCode===null)await send('Browser.close').catch(()=>{})
  await Promise.race([closed,delay(3000,null,{ref:false})]).catch(()=>{})
  if(browser.exitCode===null&&browser.signalCode===null)browser.kill('SIGKILL')
  rmSync(profile,{recursive:true,force:true,maxRetries:3})
}
