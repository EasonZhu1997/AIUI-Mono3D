// Desktop check of an Ink project in the public Ink Web SDK 0.22 runtime
// (@yodaos-pkg/ink, Apache-2.0 on npm, no login). Ink Web 0.21 also runs it;
// it has no Ring host API, so the Ring checks report 'n/a'. Headless Chrome with a
// throw-away profile; every non-loopback host name fails to resolve.
// Usage: INK_SDK=/path/to/node_modules/@yodaos-pkg/ink \
//   node examples/spatial-mode/ink-check.mjs <project dir> [--shots dir]
// Covers: page loads and paints, a host without immersive-ar keeps the
// ordinary page, Ring gestures reach onRingEvent (Swipe consumed, Tap and Fist
// left to the platform). It cannot cover immersive-ar, the page layer,
// head-pose correction or native <box>/<model> timing: those need glasses.
import http from 'node:http'
import {readFileSync,readdirSync,statSync,existsSync,mkdtempSync,rmSync,writeFileSync,mkdirSync} from 'node:fs'
import {join,extname,resolve} from 'node:path'
import {spawn} from 'node:child_process'
import {EventEmitter,once} from 'node:events'
import {tmpdir} from 'node:os'

const args=process.argv.slice(2)
const shots=args.includes('--shots')?resolve(args[args.indexOf('--shots')+1]):null
const dir=args.find((a,i)=>!a.startsWith('--')&&args[i-1]!=='--shots')
const sdk=process.env.INK_SDK
const chrome=process.env.CHROME_BIN||['/usr/bin/google-chrome','/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(existsSync)
if(!dir||!sdk||!existsSync(join(sdk,'index.js'))||!chrome)
  throw Error('usage: INK_SDK=<@yodaos-pkg/ink dir> [CHROME_BIN=...] node ink-check.mjs <project dir>')
const bundle=resolve(dir),list=[]
;(function walk(d,p=''){for(const n of readdirSync(d)){const f=join(d,n);statSync(f).isDirectory()?walk(f,p+n+'/'):list.push(p+n)}})(bundle)
const page=`<!doctype html><meta charset=utf-8><body style="margin:0;background:#000"><canvas id=c width=480 height=352></canvas>
<script type=module>
import * as ink from '/sdk/index.js'
const files={}
for(const n of await (await fetch('/bundle/list.json')).json())files[n]=new Uint8Array(await (await fetch('/bundle/'+n)).arrayBuffer())
// Ink Web 0.21 has no XR host API: no Ring source, the page sees no navigator.xr.
const hostCapabilities={}
window.ring=null
if(ink.XRBackend&&ink.XRProvider){
  const backend=new ink.XRBackend()
  hostCapabilities.xr=new ink.XRProvider({backend,authorizeSession:async()=>({granted:true,sourceIds:null})})
  window.ring=backend.addInputSource({interactionProfile:'/interaction_profiles/rokid/ring'})
  backend.setPrimaryInputSource(window.ring)
}
const view=await ink.createInkView({width:480,height:352,scaleFactor:1,canvas:document.getElementById('c'),appFps:60,hostCapabilities})
view.openBundle({appId:'develop.test.spatial',files})
window.ready=true
</script>`
const mime={'.js':'text/javascript','.wasm':'application/wasm','.json':'application/json'}
const server=http.createServer((req,res)=>{
  const p=new URL(req.url,'http://x').pathname
  let f
  if(p==='/'){res.setHeader('content-type','text/html');return res.end(page)}
  if(p==='/bundle/list.json'){res.setHeader('content-type','application/json');return res.end(JSON.stringify(list))}
  if(p.startsWith('/bundle/'))f=join(bundle,decodeURIComponent(p.slice(8)))
  else if(p.startsWith('/sdk/'))f=join(sdk,p.slice(5))
  if(!f||!f.startsWith(bundle)&&!f.startsWith(resolve(sdk))||!existsSync(f)){res.statusCode=404;return res.end()}
  res.setHeader('content-type',mime[extname(f)]??'application/octet-stream');res.end(readFileSync(f))
}).listen(0,'127.0.0.1')
await once(server,'listening')
const profile=mkdtempSync(join(tmpdir(),'ink-check-'))
const browser=spawn(chrome,['--headless','--disable-background-networking','--disable-sync','--disable-component-update',
  '--no-pings','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--no-first-run','--no-default-browser-check',
  '--user-data-dir='+profile,'--remote-debugging-pipe','about:blank'],{stdio:['ignore','ignore','ignore','pipe','pipe']})
const events=new EventEmitter(),pending=new Map()
let serial=0,buffer=''
browser.stdio[4].setEncoding('utf8').on('data',d=>{
  buffer+=d
  for(let i;(i=buffer.indexOf('\0'))>=0;){
    const m=JSON.parse(buffer.slice(0,i));buffer=buffer.slice(i+1)
    if(!m.id)events.emit(m.method,m.params)
    else if(m.error)pending.get(m.id)?.reject(Error(m.error.message))
    else pending.get(m.id)?.resolve(m.result)
  }
})
const send=(method,params={},sessionId)=>new Promise((resolve,reject)=>{
  const id=++serial;pending.set(id,{resolve,reject})
  browser.stdio[3].write(JSON.stringify({id,method,params,sessionId})+'\0')
})
const problems=[]
events.on('Runtime.exceptionThrown',p=>problems.push(p.exceptionDetails.exception?.description||p.exceptionDetails.text))
events.on('Runtime.consoleAPICalled',p=>{
  const text=p.args.map(a=>a.value??'').join(' ')
  if(p.type==='error'||/M3SPACE|Uncaught/.test(text))problems.push(p.type+': '+text)
})
const wait=ms=>new Promise(r=>setTimeout(r,ms))
let result
try{
  const {targetId}=await send('Target.createTarget',{url:'about:blank'})
  const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true})
  const call=(m,p)=>send(m,p,sessionId)
  const ev=async e=>{
    const r=await call('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true})
    if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description)
    return r.result.value
  }
  await call('Runtime.enable')
  await call('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/'})
  for(let i=0;i<100&&!await ev('window.ready===true').catch(()=>false);i++)await wait(100)
  await wait(2500)
  const sample=()=>ev(`(()=>{const d=document.getElementById('c').getContext('2d').getImageData(0,0,480,352).data
    let green=0,h=0;for(let i=0;i<d.length;i+=4){if(d[i+1]>40)green++;h=(h*31+d[i+1])|0}return {green,hash:h}})()`)
  const shot=async name=>{
    if(!shots)return
    mkdirSync(shots,{recursive:true})
    writeFileSync(join(shots,name+'.png'),Buffer.from((await call('Page.captureScreenshot',{format:'png'})).data,'base64'))
  }
  const first=await sample();await shot('1-fixed')
  await wait(400)
  const second=await sample()
  const hasRing=await ev('window.ring!==null')
  const gesture=g=>hasRing?ev('ring.dispatchRingGesture('+JSON.stringify(g)+')'):null
  const tap=await gesture({code:'Tap'})
  const fist=await gesture({code:'Fist'})
  const swipe=await gesture({code:'Swipe',parameters:{direction:'right'}})
  await wait(600);await shot('2-after-swipe')
  const third=await sample()
  // Without a Ring API (Ink Web 0.21) the three Ring checks are 'n/a'.
  const na=v=>hasRing?v:'n/a'
  result={painted:first.green>2000,animating:first.hash!==second.hash,
    ringTapUnconsumed:na(tap===false),ringFistUnconsumed:na(fist===false),ringSwipeConsumed:na(swipe===true),
    stillPainted:third.green>2000,problems}
}finally{
  browser.kill();await once(browser,'close').catch(()=>{});server.close()
  rmSync(profile,{recursive:true,force:true})
}
console.log(JSON.stringify(result,null,1))
process.exitCode=Object.entries(result).every(([k,v])=>k==='problems'?v.length===0:v===true||v==='n/a')?0:1
