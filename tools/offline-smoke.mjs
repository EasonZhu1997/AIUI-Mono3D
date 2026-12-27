// Isolated headless Chrome over anonymous pipes, without a running server,
// personal browser profile, remote debugging port or browser npm dependency.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {EventEmitter,once} from 'node:events'
import {existsSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {setTimeout as delay} from 'node:timers/promises'
import {healthyMonitor,pageLabel} from './browser-report.mjs'

const chrome=process.env.CHROME_BIN||['/usr/bin/google-chrome','/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(existsSync)
if(!chrome)throw Error('Set CHROME_BIN to a local Chrome/Chromium executable')
const profile=mkdtempSync(join(tmpdir(),'mono3d-chrome-'))
const browser=spawn(chrome,['--headless','--disable-background-networking','--disable-sync',
  '--disable-component-update','--disable-default-apps','--no-pings','--host-resolver-rules=MAP * ~NOTFOUND',
  '--no-first-run','--no-default-browser-check','--user-data-dir='+profile,
  '--remote-debugging-pipe','about:blank'],{stdio:['ignore','ignore','inherit','pipe','pipe']})
const closed=once(browser,'close')
const events=new EventEmitter(),pending=new Map()
let serial=0,buffer=''
function fail(error){for(const request of pending.values())request.reject(error)}
browser.on('error',fail)
browser.on('exit',code=>fail(Error('Browser exited '+code)))
browser.stdio[3].on('error',fail)
browser.stdio[4].setEncoding('utf8').on('data',data=>{
  buffer+=data
  for(let i;(i=buffer.indexOf('\0'))>=0;){
    const msg=JSON.parse(buffer.slice(0,i))
    buffer=buffer.slice(i+1)
    if(!msg.id)events.emit(msg.method,msg.params)
    else if(msg.error)pending.get(msg.id)?.reject(Error(msg.error.message))
    else pending.get(msg.id)?.resolve(msg.result)
  }
})
function send(method,params={},sessionId){
  const id=++serial
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Chrome timeout: '+method)),30000)
    pending.set(id,{resolve,reject,timer})
    browser.stdio[3].write(JSON.stringify({id,method,params,sessionId})+'\0')
  }).finally(()=>{clearTimeout(pending.get(id).timer);pending.delete(id)})
}

// This probe is installed only in the fresh test target. Count real uploads
// and sample the composited canvas after playback has actually resumed.
function instrument(){
  const ctx=CanvasRenderingContext2D.prototype,put=ctx.putImageData
  const now=performance.now.bind(performance),frame=requestAnimationFrame.bind(window)
  let lastNow=-Infinity,lastFrame=-Infinity
  window.probe={uploads:0,offset:0,frame,nowReads:0,rollbacks:{now:0,raf:0}}
  delete ctx.flush
  ctx.putImageData=function(...args){put.apply(this,args);probe.uploads++}
  performance.now=()=>{
    probe.nowReads++
    const value=now()+probe.offset
    if(value<lastNow)probe.rollbacks.now++
    return lastNow=value
  }
  window.requestAnimationFrame=fn=>frame(time=>{
    const value=time+probe.offset
    const rollback=value<lastFrame
    if(rollback)probe.rollbacks.raf++
    const slider=rollback&&probe.slider
    if(slider)probe.before=slider.valueAsNumber
    lastFrame=value
    fn(value)
    if(slider)probe.held=slider.valueAsNumber
  })
}
async function exercise(healthyMonitor){
  // Wait on the native clock so only page reads count as rollback coverage.
  const frame=()=>new Promise(resolve=>probe.frame(resolve))
  const wait=async (test,why)=>{
    for(let i=0;i<360;i++){if(test())return;await frame()}
    throw Error(why+' '+document.querySelector('#error, #now')?.textContent)
  }
  const get=s=>document.querySelector(s)
  const paused=get('#play')||get('#pause')
  if(get('[data-mode="full"]')){
    await wait(()=>get('#pause').onclick,'lab did not initialize')
    get('[data-mode="full"]').click()
  }
  await wait(()=>probe.uploads>=3,'no animated canvas uploads')
  paused.click()
  await frame()
  const held=probe.uploads
  for(let i=0;i<5;i++)await frame()
  if(held!==probe.uploads)throw Error('uploads while paused')
  const dynamic=location.hash==='#mono3d-performance'
  let repair
  if(dynamic){
    const canvas=get('#stage'),ctx=canvas.getContext('2d')
    const read=()=>ctx.getImageData(0,0,canvas.width,canvas.height).data
    const count=()=>Number(get('#stats').textContent.match(/(\d+) submits/)?.[1])
    const original=read(),before=count()
    // The center button combines rotate(0) and recenter(). Neither is a
    // canvas repair. Only a real external write invalidates the front.
    for(let i=0;i<55;i++)get('#center').click()
    if(probe.uploads!==held||count()!==before)throw Error('held view resubmitted')
    ctx.clearRect(0,0,canvas.width,canvas.height)
    if(read().some(Boolean))throw Error('clear did not take effect')
    canvas.dispatchEvent(new Event('contextrestored'))
    if(probe.uploads!==held+1||count()!==before+1||
       !read().every((v,i)=>original[i]===v))throw Error('paused repair / monitor mismatch')
    repair={heldUpdates:110,submitsBefore:before,submitsAfter:count(),identical:true}
  }
  paused.click()
  await wait(()=>probe.uploads>held+2,'resume stalled')
  const debug=get('#simulate')&&(dynamic||location.hash==='#mono3d-stats')
  if(debug)await wait(()=>healthyMonitor(get('#stats')?.textContent),'runtime stats')
  if(dynamic&&!get('#stats')?.textContent.includes(' · dynamic · '))throw Error('Missing performance policy')
  async function checkClock(win){
    const p=win.probe,find=s=>win.document.querySelector(s)
    // The original 360, eye and Tai Chi viewers consume RAF timestamps
    // directly. Verify the displayed row on that exact backward callback.
    const slider=find('#surface')&&find('#clips')?find('input#time[type=range]'):
      find('#form')&&find('#chosen')?find('input#seek[type=range]'):null
    const after=p.uploads
    p.slider=slider
    p.offset=-750
    await wait(()=>p.uploads>after+1,'clock rollback stalled')
    if(!p.rollbacks.raf||((!slider||p.nowReads)&&!p.rollbacks.now))
      throw Error('page missed the injected clock rollback')
    let rows
    if(slider){
      if(!Number.isInteger(p.before)||p.before!==p.held)throw Error('rollback changed the displayed row')
      await wait(()=>slider.valueAsNumber!==p.held,'viewer row stalled after rollback')
      rows={before:p.before,held:p.held,resumed:slider.valueAsNumber}
    }
    const during=p.uploads
    p.offset=0
    await wait(()=>p.uploads>during+1,'clock recovery stalled')
    return rows
  }
  const viewerRows=await checkClock(window),embedded={}
  if(get('#simulate')){
    get('#simulate').click()
    await wait(()=>get('#simulate').ariaPressed==='true','3DoF simulation')
    get('#fixed').click()
    await wait(()=>get('#fixed').ariaPressed==='true','fixed mode')
    const select=get('#demo'),iframe=get('iframe')
    for(const key of ['classic','eye']){
      const previous=iframe.contentDocument
      select.value=key
      select.dispatchEvent(new Event('change'))
      // A local file can temporarily see an opaque about:blank between
      // srcdoc navigations. Only inspect the new same-origin document.
      await wait(()=>{
        const doc=iframe.contentDocument
        return doc&&doc!==previous&&doc.URL==='about:srcdoc'&&doc.defaultView.probe?.uploads>=2
      },'legacy viewer '+key)
      embedded[key]=await checkClock(iframe.contentWindow)
      if(!embedded[key])throw Error('missing embedded viewer timeline '+key)
      get('#close').click()
      const old=probe.uploads
      await wait(()=>probe.uploads>old+1,'return from '+key+' stalled')
    }
    if(!get('#retry').hidden)throw Error('gym load failed')
  }
  const canvas=get('canvas'),ctx=canvas.getContext('2d')
  if(typeof ctx.flush==='function')throw Error('expected a native canvas without flush')
  const {data}=ctx.getImageData(0,0,canvas.width,canvas.height)
  let min=255,max=0
  for(let i=1;i<data.length;i+=4*17){min=Math.min(min,data[i]);max=Math.max(max,data[i])}
  if(max===min)throw Error('uniform canvas')
  const monitor=get('#stats')?.textContent||null
  if(debug&&!healthyMonitor(monitor))throw Error('Invalid Gym monitor: '+monitor)
  return {width:canvas.width,height:canvas.height,greenRange:[min,max],uploads:probe.uploads,
    paused:true,resumed:true,clockRollbacks:probe.rollbacks,clockRecovered:true,viewerRows,embedded,
    rollbackAndLegacyViewer:!!get('#simulate'),
    split:!!get('script[src="engine.js"]')&&!!get('script[src="index.js"]'),
    monitor,...(repair&&{repair})}
}

// Exercise native focus traversal and button activation. Synthetic events
// alone cannot prove that the browser's default action actually ran.
async function checkGymKeyboard(call){
  async function read(expression){
    const {result,exceptionDetails}=await call('Runtime.evaluate',{expression,returnByValue:true})
    assert.ok(!exceptionDetails,exceptionDetails?.exception?.description)
    return result.value
  }
  async function press(code,number,key=code,text='',modifiers=0){
    const event={code,key,windowsVirtualKeyCode:number,modifiers}
    await call('Input.dispatchKeyEvent',{...event,type:text?'keyDown':'rawKeyDown',text})
    await call('Input.dispatchKeyEvent',{...event,type:'keyUp'})
    return read('[document.activeElement.id,gym.status().paused,probe.clicks]')
  }
  await read(`(()=>{
    const button=document.getElementById('play')
    button.focus()
    probe.clicks=0
    button.addEventListener('click',()=>probe.clicks++)
  })()`)
  const before=await read('gym.status().paused')
  const forward=await press('Tab',9)
  const backward=await press('Tab',9,'Tab','',8)
  const enter=await press('Enter',13,'Enter','\r')
  const space=await press('Space',32,' ',' ')
  const observed={forward,backward,enter,space}
  assert.deepEqual(observed,{
    forward:['timeline',before,0],backward:['play',before,0],
    enter:['play',!before,1],space:['play',before,1]
  })
  return observed
}

// A mouse click leaves the transport hovered when its text switches
// from Pause to Resume. Test the actual CSS cascade on the built page.
async function checkGymButtons(call){
  const luminance=css=>{
    const [r,g,b]=css.match(/\d+/g).map(s=>{
      const x=Number(s)/255
      return x<=.04045?x/12.92:((x+.055)/1.055)**2.4
    })
    return r*.2126+g*.7152+b*.0722
  }
  await call('DOM.enable')
  await call('CSS.enable')
  const {root}=await call('DOM.getDocument')
  const ratios={}
  for(const selector of ['#play','#sports [aria-pressed=true]','#models [aria-pressed=true]','#fixed']){
    const {nodeId}=await call('DOM.querySelector',{nodeId:root.nodeId,selector})
    assert(nodeId,selector)
    const records=ratios[selector]=[]
    try{
      for(const forcedPseudoClasses of [[],['hover'],['hover','active'],['focus-visible']]){
        await call('CSS.forcePseudoState',{nodeId,forcedPseudoClasses})
        const {computedStyle}=await call('CSS.getComputedStyleForNode',{nodeId})
        const get=name=>computedStyle.find(item=>item.name===name).value
        const fg=luminance(get('color')),bg=luminance(get('background-color'))
        const ratio=(Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05)
        assert(ratio>=4.5,selector+' '+forcedPseudoClasses+' contrast '+ratio)
        records.push(Number(ratio.toFixed(2)))
      }
    }finally{await call('CSS.forcePseudoState',{nodeId,forcedPseudoClasses:[]})}
  }
  return ratios
}

const failures=[]
events.on('Runtime.exceptionThrown',({exceptionDetails:e})=>failures.push(e.exception?.description??e.text))
events.on('Network.requestWillBeSent',({request})=>{
  if(/^(https?|wss?):/.test(request.url))failures.push('external request: '+request.url.slice(0,150))
})
try{
  const {product}=await send('Browser.getVersion')
  const paths=process.argv.slice(2)
  const pages=[]
  for(const path of paths.length?paths:['index.html','recording.html','demo.html']){
    const {targetId}=await send('Target.createTarget',{url:'about:blank'})
    const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true})
    const call=(method,params)=>send(method,params,sessionId)
    for(const domain of ['Page','Runtime','Network'])await call(domain+'.enable')
    await call('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0})
    await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+instrument+')()'})
    const loaded=once(events,'Page.loadEventFired',{signal:AbortSignal.timeout(30000)})
    const fragment=path.match(/#mono3d-(?:stats|performance)$/)?.[0]??''
    const url=pathToFileURL(resolve(path.slice(0,path.length-fragment.length)))
    if(fragment)url.hash=fragment
    const nav=await call('Page.navigate',{url:url.href})
    assert.ok(!nav.errorText,nav.errorText)
    await loaded
    const {result,exceptionDetails}=await call('Runtime.evaluate',{
      expression:'('+exercise+')('+healthyMonitor+')',awaitPromise:true,returnByValue:true})
    if(exceptionDetails)failures.push(exceptionDetails.exception?.description??exceptionDetails.text)
    assert.deepEqual(failures,[],path+' '+failures.join('\n'))
    if(result.value.rollbackAndLegacyViewer){
      result.value.controlContrast=await checkGymButtons(call)
      result.value.keyboard=await checkGymKeyboard(call)
    }
    const {split,...measurements}=result.value
    pages.push({path:pageLabel(path,split,pages.length),...measurements})
    await send('Target.closeTarget',{targetId})
  }
  console.log(JSON.stringify({product,offline:true,pages},null,2))
}finally{
  if(browser.pid&&browser.exitCode===null&&browser.signalCode===null)await send('Browser.close').catch(()=>{})
  await Promise.race([closed,delay(3000,null,{ref:false})]).catch(()=>{})
  if(browser.exitCode===null&&browser.signalCode===null)browser.kill('SIGKILL')
  rmSync(profile,{recursive:true,force:true,maxRetries:3})
}
