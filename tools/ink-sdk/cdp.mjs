// Shared harness for check:ink-sdk: local static server + isolated headless Chrome over a pipe.
// Fresh temporary profile, every non-loopback host fails to resolve, profile
// removed at close. Every request the page makes is recorded.
import http from 'node:http'
import {readFileSync,readdirSync,statSync,existsSync,mkdtempSync,rmSync} from 'node:fs'
import {join,extname,resolve} from 'node:path'
import {spawn} from 'node:child_process'
import {EventEmitter,once} from 'node:events'
import {tmpdir} from 'node:os'

export const CHROME=process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const mime={'.js':'text/javascript','.mjs':'text/javascript','.wasm':'application/wasm','.json':'application/json','.html':'text/html'}

// Serialized into the desktop host only. InkView can release its capability
// bridge before onUnload runs. The owner of the mock must also stop it.
export function syntheticOrientation(host,mode,stats){
  let active,dead=false
  function clear(){
    if(!active)return
    const {activation,interval}=active
    active=null
    host.clearTimeout(activation)
    host.clearInterval(interval)
  }
  function dispose(){
    if(dead)return
    dead=true
    if(active)stats.hostStops++
    clear()
    for(const name of events)host.removeEventListener(name,dispose)
  }
  const events=['pagehide','error','unhandledrejection']
  for(const name of events)host.addEventListener(name,dispose)
  const capability={
    start({targetId,sessionId}){
      if(dead)return
      clear()
      stats.starts++
      const start=host.performance.now(),ticket=active={}
      const send=(type,data)=>{
        if(active!==ticket)return
        host.view.hostCapabilitiesTarget.dispatchEvent(new CustomEvent('absoluteOrientation.'+type,
          {detail:{targetId,sessionId,...data}}))
      }
      ticket.activation=host.setTimeout(()=>send('activate'),0)
      ticket.interval=host.setInterval(()=>{
        if(active!==ticket)return
        const timestamp=host.performance.now(),ms=timestamp-start
        const a=mode==='turn'&&ms>3000?(ms-3000)/1000*12*Math.PI/180:0
        stats.readings++
        send('reading',{timestamp,x:0,y:Math.sin(a),z:0,w:Math.cos(a)})
      },16)
    },
    stop(){clear();stats.stops++}
  }
  return {capability,dispose}
}

// Host page. The virtual clock replaces performance.now and Date.now before
// the SDK loads; the Ink 0.21/0.22 Web runtime reads both for page time and
// for page timers, so freezing it holds the page at one instant.
export function hostPage({fps=60,autoRender=true}={}){
  return `<!doctype html><meta charset=utf-8><body style="margin:0;background:#000"><canvas id=c width=480 height=352></canvas>
<script>(()=>{const real=performance.now.bind(performance),rd=Date.now.bind(Date),E=rd()-real();let frozen=true,at=real(),shift=0
window.__clock={get frozen(){return frozen},freeze(){if(!frozen){at=real()-shift;frozen=true}},thaw(){if(frozen){shift=real()-at;frozen=false}},
  step(ms){if(frozen)at+=ms},now:()=>performance.now()}
performance.now=()=>frozen?at:real()-shift;Date.now=()=>Math.round(E+performance.now())
// Time SDK callbacks. These are not measurements of display presentation.
const raf=window.requestAnimationFrame.bind(window)
window.__frames=[];window.__frameLog=false
window.requestAnimationFrame=fn=>raf(t=>{const s=real();fn(t);const d=real()-s;if(window.__frameLog)window.__frames.push(d)})
})()</script>
<script type=module>
const q=new URLSearchParams(location.search)
const m=await import('/sdk/index.js')
window.inkSdk=m
const files={}
for(const n of await (await fetch('/bundle/list.json')).json())files[n]=new Uint8Array(await (await fetch('/bundle/'+n)).arrayBuffer())
let xr=null
if(m.XRBackend&&m.XRProvider){
  const backend=new m.XRBackend()
  xr=new m.XRProvider({backend,authorizeSession:async()=>({granted:true,sourceIds:null})})
  window.ring=backend.addInputSource({interactionProfile:'/interaction_profiles/rokid/ring'})
  backend.setPrimaryInputSource(window.ring)
}
// Optional synthetic AbsoluteOrientationSensor: sensor=still|turn (60 Hz;
// turn = 24 deg/s yaw after 3 s of stillness for calibration).
const sensorMode=q.get('sensor'),caps={...(xr?{xr}:{})}
window.__sensor={starts:0,readings:0,stops:0,hostStops:0}
const source=sensorMode?(${syntheticOrientation})(window,sensorMode,__sensor):null
if(source){
  caps.absoluteOrientation=source.capability
  window.__stopSensor=source.dispose
}
try{
const view=await m.createInkView({width:480,height:352,scaleFactor:1,canvas:document.getElementById('c'),appFps:${fps},
  autoRender:${autoRender},hostCapabilities:caps})
window.view=view
if(source){
  const destroy=view.destroy.bind(view)
  view.destroy=(...args)=>{try{return destroy(...args)}finally{source.dispose()}}
}
view.focus?.()
view.openBundle({appId:'develop.test.m3d',files,query:q.get('query')?JSON.parse(q.get('query')):null})
window.ready=true
}catch(error){source?.dispose();throw error}
</script>`
}

export async function startServer(sdk,{fps,autoRender}={}){
  let bundle=null,list=[],page=hostPage({fps,autoRender})
  const requests=[]
  const server=http.createServer((req,res)=>{
    const p=new URL(req.url,'http://x').pathname
    requests.push(p)
    let f
    if(p==='/'){res.setHeader('content-type','text/html');return res.end(page)}
    if(p==='/bundle/list.json'){res.setHeader('content-type','application/json');return res.end(JSON.stringify(list))}
    if(p.startsWith('/bundle/')&&bundle)f=join(bundle,decodeURIComponent(p.slice(8)))
    else if(p.startsWith('/sdk/'))f=join(sdk,p.slice(5))
    if(!f||!existsSync(f)||!statSync(f).isFile()){res.statusCode=404;return res.end()}
    res.setHeader('content-type',mime[extname(f)]??'application/octet-stream');res.end(readFileSync(f))
  }).listen(0,'127.0.0.1')
  await once(server,'listening')
  return {
    port:server.address().port,requests,
    setBundle(dir){bundle=resolve(dir);list=[];(function walk(d,pre=''){for(const n of readdirSync(d)){if(n==='.aix')continue;const f=join(d,n);statSync(f).isDirectory()?walk(f,pre+n+'/'):list.push(pre+n)}})(bundle)},
    setPage(opts){page=hostPage(opts)},
    close(){server.close()}
  }
}

export async function launch(){
  const profile=mkdtempSync(join(tmpdir(),'m3d-desktop-chrome-'))
  const browser=spawn(CHROME,['--headless','--disable-background-networking','--disable-sync','--disable-component-update',
    '--disable-default-apps','--no-pings','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--no-first-run',
    '--no-default-browser-check','--disable-extensions','--user-data-dir='+profile,'--remote-debugging-pipe','about:blank'],
    {stdio:['ignore','ignore','ignore','pipe','pipe']})
  const events=new EventEmitter(),pending=new Map()
  events.setMaxListeners(100)
  let serial=0,buffer=''
  browser.stdio[4].setEncoding('utf8').on('data',d=>{
    buffer+=d
    for(let i;(i=buffer.indexOf('\0'))>=0;){
      const m=JSON.parse(buffer.slice(0,i));buffer=buffer.slice(i+1)
      if(!m.id)events.emit(m.method,m.params,m.sessionId)
      else if(m.error)pending.get(m.id)?.reject(Error(m.error.message))
      else pending.get(m.id)?.resolve(m.result)
      pending.delete(m.id)
    }
  })
  const send=(method,params={},sessionId)=>new Promise((resolve,reject)=>{
    const id=++serial;pending.set(id,{resolve,reject})
    const t=setTimeout(()=>{if(pending.has(id)){pending.delete(id);reject(Error('CDP timeout '+method))}},120000)
    pending.get(id).resolve=(v=>{clearTimeout(t);resolve(v)})
    browser.stdio[3].write(JSON.stringify({id,method,params,sessionId})+'\0')
  })
  return {
    send,events,
    async open(url){
      const {browserContextId}=await send('Target.createBrowserContext',{disposeOnDetach:true})
      const {targetId}=await send('Target.createTarget',{url:'about:blank',browserContextId})
      const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true})
      const call=(m,p)=>send(m,p,sessionId)
      const console=[],network=[],exceptions=[]
      const onC=(p,s)=>{if(s!==sessionId)return
        const text=p.args.map(a=>a.value??a.description??'').join(' ').replace(/%c/g,'').replace(/\s*(padding|color|background|font-weight)[^;]*;/g,'').trim()
        console.push({type:p.type,text:text.slice(0,4000),t:Date.now()})}
      const onE=(p,s)=>{if(s===sessionId)exceptions.push(p.exceptionDetails.exception?.description||p.exceptionDetails.text)}
      const onN=(p,s)=>{if(s===sessionId)network.push(p.request.url.slice(0,300))}
      events.on('Runtime.consoleAPICalled',onC);events.on('Runtime.exceptionThrown',onE);events.on('Network.requestWillBeSent',onN)
      await call('Runtime.enable');await call('Network.enable');await call('Page.enable')
      await call('Page.navigate',{url})
      const ev=async(e,awaitPromise=true)=>{
        const r=await call('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise})
        if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text)
        return r.result.value
      }
      return {call,ev,console,network,exceptions,targetId,browserContextId,
        async close(){events.off('Runtime.consoleAPICalled',onC);events.off('Runtime.exceptionThrown',onE);events.off('Network.requestWillBeSent',onN)
          if(new URL(url).searchParams.get('sensor'))try{await ev('window.__stopSensor?.()')}catch{}
          try{await send('Target.closeTarget',{targetId})}catch{}
          try{await send('Target.disposeBrowserContext',{browserContextId})}catch{}}}
    },
    async close(){browser.kill();await once(browser,'close').catch(()=>{});rmSync(profile,{recursive:true,force:true})},
    profile
  }
}

// Page-console lines from the Ink script console (both 0.21 and 0.22 route
// page console.* through the runtime logger with a crates/... prefix).
export function pageLines(list){
  return list.filter(c=>/(crates|packages)\/ink-script[^ ]*\/console/.test(c.text)).map(c=>({type:c.type,text:c.text.replace(/^\s*(INFO|WARN|ERROR|DEBUG)\s+(crates|packages)\/\S+\s*/,'')}))
}
export function isProblem(c){
  return c.type==='error'||/Error executing|Uncaught|exception:|panicked|TypeError|ReferenceError|RangeError|SyntaxError/.test(c.text)
}
