// Open Ink projects in the public Ink Web SDK (@yodaos-pkg/ink, npm, no login)
// inside isolated headless Chrome: throw-away profile, every non-loopback
// host name fails to resolve, a loopback server for the SDK and project only,
// profile removed afterwards. Based on the spatial branch's ink-check.mjs.
// Records: painted pixels, whether the canvas changes over time, page console
// lines with a M3D prefix, script exceptions, console errors and any request
// that leaves 127.0.0.1. It does not prove device timing or memory.
// Usage: INK_SDK=<.../node_modules/@yodaos-pkg/ink> node tools/ink-runtime-check.mjs DIR [DIR...]
//   Optional: KEYS="Enter" sends key presses after the first sample.
import http from 'node:http'
import {readFileSync,readdirSync,statSync,existsSync,mkdtempSync,rmSync} from 'node:fs'
import {join,extname,resolve,basename} from 'node:path'
import {spawn} from 'node:child_process'
import {EventEmitter,once} from 'node:events'
import {tmpdir} from 'node:os'

const sdk=process.env.INK_SDK&&resolve(process.env.INK_SDK)
const chrome=process.env.CHROME_BIN||['/usr/bin/google-chrome','/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(existsSync)
const dirs=process.argv.slice(2).map(d=>resolve(d))
if(!dirs.length||!sdk||!existsSync(join(sdk,'index.js'))||!chrome)
  throw Error('usage: INK_SDK=<@yodaos-pkg/ink dir> node tools/ink-runtime-check.mjs DIR...')
const keys=(process.env.KEYS??'').split(',').filter(Boolean)
const sdkVersion=JSON.parse(readFileSync(join(sdk,'package.json'),'utf8')).version
const page=`<!doctype html><meta charset=utf-8><body style="margin:0;background:#000"><canvas id=c width=480 height=352></canvas>
<script type=module>
import {createInkView} from '/sdk/index.js'
const files={}
for(const n of await (await fetch('/bundle/list.json')).json())files[n]=new Uint8Array(await (await fetch('/bundle/'+n)).arrayBuffer())
window.view=await createInkView({width:480,height:352,scaleFactor:1,canvas:document.getElementById('c'),appFps:60})
window.view.openBundle({appId:'develop.test.mono3d',files})
window.ready=true
</script>`
const mime={'.js':'text/javascript','.wasm':'application/wasm','.json':'application/json'}
let bundle=null,list=[]
const server=http.createServer((req,res)=>{
  const p=new URL(req.url,'http://x').pathname
  let f
  if(p==='/'){res.setHeader('content-type','text/html');return res.end(page)}
  if(p==='/bundle/list.json'){res.setHeader('content-type','application/json');return res.end(JSON.stringify(list))}
  if(p.startsWith('/bundle/'))f=join(bundle,decodeURIComponent(p.slice(8)))
  else if(p.startsWith('/sdk/'))f=join(sdk,p.slice(5))
  if(!f||!f.startsWith(bundle)&&!f.startsWith(sdk)||!existsSync(f)){res.statusCode=404;return res.end()}
  res.setHeader('content-type',mime[extname(f)]??'application/octet-stream');res.end(readFileSync(f))
}).listen(0,'127.0.0.1')
await once(server,'listening')
const origin='http://127.0.0.1:'+server.address().port
const profile=mkdtempSync(join(tmpdir(),'ink-runtime-'))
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
const wait=ms=>new Promise(r=>setTimeout(r,ms))
const results=[]
try{
  for(const dir of dirs){
    bundle=dir;list=[]
    ;(function walk(d,p=''){for(const n of readdirSync(d)){if(n.startsWith('.'))continue;const f=join(d,n);statSync(f).isDirectory()?walk(f,p+n+'/'):list.push(p+n)}})(dir)
    const problems=[],logs=[],external=[]
    const onException=p=>problems.push('exception: '+(p.exceptionDetails.exception?.description||p.exceptionDetails.text).slice(0,300))
    const onConsole=p=>{
      const text=p.args.map(a=>a.value??a.description??'').join(' ')
      if(text.includes('M3D'))logs.push(text.slice(0,600))
      if(p.type==='error'||/Uncaught|Unhandled/.test(text))problems.push(p.type+': '+text.slice(0,300))
    }
    const onRequest=({request})=>{if(!request.url.startsWith(origin)&&!request.url.startsWith('data:')&&!request.url.startsWith('blob:'))external.push(request.url.slice(0,160))}
    events.on('Runtime.exceptionThrown',onException);events.on('Runtime.consoleAPICalled',onConsole);events.on('Network.requestWillBeSent',onRequest)
    const {targetId}=await send('Target.createTarget',{url:'about:blank'})
    const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true})
    const call=(m,p)=>send(m,p,sessionId)
    const ev=async e=>{
      const r=await call('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true})
      if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description)
      return r.result.value
    }
    await call('Runtime.enable');await call('Network.enable')
    await call('Page.navigate',{url:origin+'/'})
    for(let i=0;i<100&&!await ev('window.ready===true').catch(()=>false);i++)await wait(100)
    await wait(3000)
    const sample=()=>ev(`(()=>{const d=document.getElementById('c').getContext('2d').getImageData(0,0,480,352).data
      let lit=0,h=0;for(let i=0;i<d.length;i+=4){if(d[i+1]>40)lit++;h=(h*31+d[i+1])|0}return {lit,hash:h}})()`)
    const first=await sample()
    for(const key of keys){
      for(const type of ['keyDown','keyUp'])await call('Input.dispatchKeyEvent',{type,code:key,key,windowsVirtualKeyCode:key==='Enter'?13:0})
    }
    await wait(1500)
    const second=await sample()
    await wait(500)
    const third=await sample()
    results.push({project:basename(dir),sdk:sdkVersion,litPixels:[first.lit,second.lit,third.lit],
      painted:first.lit>1000,changing:first.hash!==second.hash||second.hash!==third.hash,
      logs,problems,external})
    events.off('Runtime.exceptionThrown',onException);events.off('Runtime.consoleAPICalled',onConsole);events.off('Network.requestWillBeSent',onRequest)
    await send('Target.closeTarget',{targetId})
  }
}finally{
  browser.kill();await once(browser,'close').catch(()=>{});server.close()
  rmSync(profile,{recursive:true,force:true})
}
console.log(JSON.stringify(results,null,1))
process.exitCode=results.every(r=>r.painted&&!r.problems.length&&!r.external.length)?0:1
