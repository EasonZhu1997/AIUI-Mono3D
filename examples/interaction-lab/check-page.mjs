// Exercise a built file:// page in a fresh, offline headless shell. The
// executable is explicit. Never search for or attach to a desktop browser.
import assert from 'node:assert/strict'
import {spawn,execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {basename,join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {pathToFileURL} from 'node:url'
import {templates} from './templates.js'
import {relayMenu} from './menu.js'
import {templatePage} from './build.mjs'

const [executable,file,captures]=process.argv.slice(2)
if(!executable||!file||basename(realpathSync(executable))!=='chrome-headless-shell')
  throw Error('Supply chrome-headless-shell and the built interaction HTML, optionally a new capture directory')
assert.equal(readFileSync(file,'utf8')===await templatePage(),true,'Expected the matching offline page')
// Optional screenshots go to a user-selected directory. Each file is
// created with wx below so an existing capture is never overwritten.
if(captures)mkdirSync(captures,{recursive:true})
const flags=['--disable-background-networking','--disable-component-update','--disable-sync',
  '--no-first-run','--disable-default-apps','--no-pings','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND']
const profile=mkdtempSync(join(tmpdir(),'mono3d-interaction-'))
let browser,closed
try{
  const version=execFileSync(executable,[...flags,'--user-data-dir='+profile,'--version'],{encoding:'utf8',timeout:5000})
  assert.match(version,/\b153\./)
  browser=spawn(executable,[...flags,'--user-data-dir='+profile,'--remote-debugging-pipe','about:blank'],
    {stdio:['ignore','ignore','inherit','pipe','pipe']})
  closed=once(browser,'close')
  const pending=new Map(),failures=[],downloads=[]
  let serial=0,buffer=''
  function fail(error){for(const request of pending.values())request.reject(error)}
  browser.on('error',fail)
  browser.on('exit',()=>fail(Error('Browser exited')))
  browser.stdio[3].on('error',fail)
  browser.stdio[4].setEncoding('utf8').on('data',chunk=>{
    buffer+=chunk
    for(let index;(index=buffer.indexOf('\0'))>=0;){
      const {id,result,error,method,params}=JSON.parse(buffer.slice(0,index))
      buffer=buffer.slice(index+1)
      if(id){
        if(error)pending.get(id)?.reject(Error(error.message))
        else pending.get(id)?.resolve(result)
      }
      if(method==='Runtime.exceptionThrown')failures.push(params.exceptionDetails.exception?.description??'exception')
      if(method==='Network.requestWillBeSent'&&/^(https?|wss?):/.test(params.request.url))failures.push('network')
      if(method==='Browser.downloadProgress'&&params.state==='completed')downloads.push(params.guid)
    }
  })
  function send(method,params={},sessionId){
    const id=++serial
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Timeout '+method)),5000)
      pending.set(id,{resolve,reject,timer})
      browser.stdio[3].write(JSON.stringify({id,method,params,sessionId})+'\0')
    }).finally(()=>{clearTimeout(pending.get(id).timer);pending.delete(id)})
  }
  const {product}=await send('Browser.getVersion')
  assert.match(product,/\/153\./)
  await send('Browser.setDownloadBehavior',{behavior:'allowAndName',downloadPath:profile,eventsEnabled:true})
  const {targetId}=await send('Target.createTarget',{url:'about:blank'})
  const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true})
  const call=(method,params)=>send(method,params,sessionId)
  for(const domain of ['Page','Network','Runtime','DOM'])await call(domain+'.enable')
  await call('Network.setBlockedURLs',{urls:['http://*','https://*','ws://*','wss://*']})
  await call('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0})
  async function evaluate(expression){
    const {result,exceptionDetails}=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})
    if(exceptionDetails)throw Error(exceptionDetails.exception?.description??exceptionDetails.text)
    return result.value
  }
  async function until(check,what){
    for(let i=0;i<150;i++){
      assert.deepEqual(failures,[])
      if(await check())return
      await delay(20)
    }
    throw Error('Missing '+what+' '+await evaluate('document.body?.innerText'))
  }
  const waitFor=expr=>until(()=>evaluate(expr),expr)
  const ready=name=>waitFor('document.querySelector("nav [aria-pressed=true]")?.value==="'+name+
    '" && document.querySelector("#state").textContent==="播放中"')
  async function click(selector){
    const point=await evaluate('(()=>{const b=document.querySelector('+JSON.stringify(selector)+
      ');b.scrollIntoView({block:"center"});const r=b.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()')
    for(const type of ['mousePressed','mouseReleased'])
      await call('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1})
  }
  const select=async name=>{await click('nav button[value='+name+']');await ready(name)}
  const nav=await call('Page.navigate',{url:pathToFileURL(realpathSync(file)).href})
  assert(!nav.errorText)
  await ready('coach')
  const checks=[]
  for(const [width,height] of [[1280,900],[390,844]]){
    await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
    const files={}
    for(const name of ['coach','tour','menu','relay']){
      if(name==='relay'){
        await click('#relay')
        await waitFor('document.querySelector("#relay").getAttribute("aria-pressed")==="true"')
        await waitFor('document.querySelector("#notice").textContent.includes("标记选中拳击")')
        await waitFor('document.querySelector("#notice").textContent.includes("标记选中慢跑")')
      }else{
        await select(name)
        if(name==='coach'){
          await click('#choices button[value=boxing]')
          await waitFor('document.querySelector("#cue").textContent.includes("拳击")')
          await evaluate('document.querySelector("canvas").focus();true')
          await call('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowUp',code:'ArrowUp'})
          await call('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowUp',code:'ArrowUp'})
          await waitFor('document.querySelector("#cue").textContent.includes("跳绳")')
        }else if(name==='tour'){
          await click('canvas')
          await waitFor('document.querySelector("#notice").textContent.includes("亮度")')
        }else{
          await click('#targets button[value=box]')
          await waitFor('document.querySelector("#playing").textContent==="拳击"')
          await evaluate('(()=>{const a=document.querySelector("#angle");a.value=-3;a.dispatchEvent(new Event("input"))})()')
          await waitFor('document.querySelector("#notice").textContent.includes("停留选中慢跑")')
        }
      }
      await click('#pause')
      await waitFor('document.querySelector("#state").textContent==="已暂停"')
      assert(await evaluate('document.documentElement.scrollWidth<=innerWidth'))
      assert(await evaluate('document.querySelector("canvas").getContext("2d").getImageData(0,0,480,352).data.some((v,i)=>i%4===1&&v>10)'))
      if(captures){
        await evaluate('scrollTo(0,0)')
        const {data}=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:true})
        writeFileSync(join(captures,width+'-'+name+'.png'),Buffer.from(data,'base64'),{flag:'wx'})
      }
      const before=downloads.length
      await click('#save')
      await until(()=>downloads.length>before,'scene download')
      const path=files[name]=join(profile,downloads[before])
      assert.deepEqual(JSON.parse(readFileSync(path)),name==='relay'?relayMenu:templates[name])
      await click('#pause')
      await ready(name==='relay'?'menu':name)
    }
    const {root}=await call('DOM.getDocument')
    const {nodeId}=await call('DOM.querySelector',{nodeId:root.nodeId,selector:'#file'})
    for(const name of ['tour','menu','coach','relay']){
      await call('DOM.setFileInputFiles',{nodeId,files:[files[name]]})
      await ready(name==='relay'?'menu':name)
      if(name==='relay')await waitFor('document.querySelector("#notice").textContent.includes("标记选中拳击")')
    }
    checks.push({width,height,downloaded:4,reloaded:4})
  }
  assert.deepEqual(failures,[])
  await send('Target.closeTarget',{targetId})
  await send('Browser.close').catch(()=>{})
  console.log(JSON.stringify({product,offline:true,checks,failures}))
}finally{
  if(browser?.pid&&browser.exitCode===null){
    browser.kill()
    await Promise.race([closed,delay(1500,null,{ref:false})])
    if(browser.exitCode===null&&!browser.signalCode)browser.kill('SIGKILL')
  }
  rmSync(profile,{recursive:true,force:true,maxRetries:3})
}
