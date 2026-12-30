// Functional pass over the whole catalog in one Ink Web runtime.
// Usage: node tools/ink-sdk/func.mjs <work dir> <sdk dir> <label> [--only substr] [--limit n]
// Needs <work>/catalog.json (catalog.mjs) and <work>/node-ref/ (node-ref-all.mjs).
// Writes <work>/func-<label>/<id>.json and .rgba, plus summary.json.
import {readFileSync,writeFileSync,mkdirSync,cpSync,rmSync,existsSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {createHash} from 'node:crypto'
import {loadavg} from 'node:os'
import {startServer,launch,pageLines,isProblem} from './cdp.mjs'

const [workArg,sdk,label,...rest]=process.argv.slice(2)
const work=resolve(workArg)
const only=rest.includes('--only')?rest[rest.indexOf('--only')+1]:null
const limit=rest.includes('--limit')?Number(rest[rest.indexOf('--limit')+1]):Infinity
const raw=join(work,'func-'+label)
mkdirSync(raw,{recursive:true})
const sdkVersion=JSON.parse(readFileSync(join(sdk,'package.json'))).version
const catalog=JSON.parse(readFileSync(join(work,'catalog.json'))).catalog.filter(c=>!only||c.id.includes(only)).slice(0,limit)
const wait=ms=>new Promise(r=>setTimeout(r,ms))
const hash=b=>createHash('sha256').update(b).digest('hex').slice(0,16)

// The recording page starts its 3 s preparation *after* loading Wasm.
// A frozen clock cannot leave preparation. Advance only these two pages,
// once their own ready marker has arrived, without changing the bundle.
async function prepare(p,id){
  if(id!=='recording/root'&&id!=='scenes/recording')return
  for(let i=0;i<150;i++){
    if(pageLines(p.console).some(l=>l.text.includes('MONO3D ready'))){
      await p.ev('__clock.step(3100)')
      return
    }
    await wait(100)
  }
  throw Error('Recording did not signal ready')
}

// Measurement variant: hidden text and a host-message hook that pushes a
// blank page (onHide) and pops it again (onShow). Everything else unchanged.
function variant(dir,id){
  const d=join(work,'var-'+label,id.replace(/\//g,'_'))
  rmSync(d,{recursive:true,force:true});cpSync(dir,d,{recursive:true})
  const app=JSON.parse(readFileSync(join(d,'app.json')))
  const page=join(d,app.pages[0]+'.ink')
  let ink=readFileSync(page,'utf8')
  const hook="onMessage(e){var d=e&&e.data;if(d&&d.m3d==='hide')__m3dwx.navigateTo({url:'/pages/m3dblank/index'})},"
  const setup=ink.indexOf('<script setup>')+'<script setup>'.length
  ink=ink.slice(0,setup)+"\nimport __m3dwx from 'wx'\n"+ink.slice(setup)
  const at=ink.search(/export\s+default\s*\{/)
  if(at<0)return null
  const brace=ink.indexOf('{',at)+1
  ink=ink.slice(0,brace)+hook+ink.slice(brace)
  ink=/<style>/.test(ink)?ink.replace('<style>','<style>text{opacity:0;}'):ink+'\n<style>text{opacity:0;}</style>'
  writeFileSync(page,ink)
  mkdirSync(join(d,'pages/m3dblank'),{recursive:true})
  writeFileSync(join(d,'pages/m3dblank/index.ink'),"<script setup>\nimport wx from 'wx'\nexport default {onMessage(){wx.navigateBack()}}\n</script>\n<page><view style=\"width:480px;height:352px;background-color:#000\"></view></page>\n")
  app.pages.push('pages/m3dblank/index')
  writeFileSync(join(d,'app.json'),JSON.stringify(app))
  return d
}

async function frame(p){
  // RGBA of the host canvas, which shows the composited Ink page at scale 1.
  const b64=await p.ev(`(()=>{const d=document.getElementById('c').getContext('2d').getImageData(0,0,480,352).data;let s='';for(let i=0;i<d.length;i+=8192)s+=String.fromCharCode.apply(null,d.subarray(i,i+8192));return btoa(s)})()`)
  return Buffer.from(b64,'base64')
}
function stats(px){let lit=0;for(let i=0;i<px.length;i+=4)if(px[i]>24||px[i+1]>24||px[i+2]>24)lit++;return {lit,hash:hash(px)}}
async function settle(p,ms=20000){
  // Wait until the frame is lit and unchanged on three consecutive polls.
  const t0=Date.now();let last=null,same=0,f
  while(Date.now()-t0<ms){
    await wait(250)
    try{f=await frame(p)}catch{continue}
    const h=hash(f)
    if(h===last&&stats(f).lit>0){if(++same>=3)break}else same=0
    last=h
  }
  return {px:f,ms:Date.now()-t0}
}
function compare(ref,px){
  // Node reference composited on the black page background.
  let equal=0,close=0,max=0,litRef=0
  for(let i=0;i<ref.length;i+=4){
    const a=ref[i+3]/255
    let d=0
    for(let k=0;k<3;k++)d=Math.max(d,Math.abs(Math.round(ref[i+k]*a)-px[i+k]))
    if(d===0)equal++;if(d<=2)close++;if(d>max)max=d
    if(ref[i]*a>24||ref[i+1]*a>24||ref[i+2]*a>24)litRef++
  }
  const n=ref.length/4
  return {equal:+(equal/n).toFixed(5),within2:+(close/n).toFixed(5),maxDiff:max,litRef}
}
const nodeRef=JSON.parse(readFileSync(join(work,'node-ref/summary.json')))
const inputs=[['key','ArrowDown'],['key','Enter'],['key','ArrowUp'],['ring','{code:"Swipe",parameters:{direction:"right"}}'],
  ['ring','{code:"Swipe",parameters:{direction:"left"}}'],['ring','{code:"Tap"}'],['ring','{code:"Fist"}']]

const server=await startServer(sdk,{fps:60})
const browser=await launch()
const summary=[]
try{
  for(const c of catalog){
    const key=c.id.replace(/\//g,'__'),rec={id:c.id,group:c.group,sdk:sdkVersion,load:loadavg()}
    const t0=Date.now()
    // A. Original project.
    server.setBundle(c.dir);server.requests.length=0
    let p=await browser.open('http://127.0.0.1:'+server.port+'/')
    try{
      for(let i=0;i<150&&!await p.ev('window.ready===true').catch(()=>false);i++)await wait(100)
      await prepare(p,c.id)
      const s0=await settle(p)
      rec.paint={...stats(s0.px),settleMs:s0.ms}
      const lines0=pageLines(p.console).length
      await p.ev('__clock.thaw()')
      const hs=[]
      for(const t of [400,800,1600]){await wait(t-(hs.length?[400,800,1600][hs.length-1]:0));hs.push(stats(await frame(p)).hash)}
      rec.animating=new Set([rec.paint.hash,...hs]).size>1
      await p.ev('__clock.freeze()');await wait(400)
      rec.inputs=[]
      for(const [kind,arg] of inputs){
        const before=stats(await frame(p)).hash,n=pageLines(p.console).length
        let consumed=null
        if(kind==='key'){await p.ev(`view.dispatchInput('keydown','${arg}');view.dispatchInput('keyup','${arg}');0`)}
        else consumed=await p.ev(`window.ring?ring.dispatchRingGesture(${arg}):'no-ring-api'`).catch(e=>'error '+e.message)
        await wait(500)
        const after=stats(await frame(p))
        rec.inputs.push({kind,arg,frameChanged:after.hash!==before,consumed,lit:after.lit,logs:pageLines(p.console).slice(n).map(l=>l.text.slice(0,160))})
      }
      rec.closedByInput=await p.ev('view.isRunning?view.isRunning():null').catch(()=>null)
      const before=p.console.length
      await p.ev('view.destroy();0')
      await wait(600)
      rec.unload={afterDestroy:p.console.slice(before).map(c=>c.type+' '+c.text.slice(0,200)).filter(t=>!/DEBUG/.test(t)).slice(0,10)}
    }catch(e){rec.harnessError=String(e.message).slice(0,500)}
    rec.problems=[...p.exceptions.map(e=>'exception '+e.slice(0,400)),...p.console.filter(isProblem).map(c=>c.type+' '+c.text.slice(0,400))]
    rec.pageLog=pageLines(p.console).slice(0,40).map(l=>l.type+' '+l.text.slice(0,200))
    rec.external=p.network.filter(u=>!u.startsWith('http://127.0.0.1:'+server.port+'/')&&!u.startsWith('data:')&&!u.startsWith('blob:'))
    rec.served=[...new Set(server.requests.filter(r=>!r.startsWith('/sdk/')&&!r.startsWith('/bundle/')&&r!=='/'))]
    await p.close()
    // B. Variant: frozen first frame (text hidden), hide/show, unload.
    const vd=variant(c.dir,c.id)
    if(vd){
      server.setBundle(vd)
      p=await browser.open('http://127.0.0.1:'+server.port+'/')
      try{
        for(let i=0;i<150&&!await p.ev('window.ready===true').catch(()=>false);i++)await wait(100)
        await prepare(p,c.id)
        const s=await settle(p)
        writeFileSync(join(raw,key+'.rgba'),s.px)
        const ref=nodeRef[c.id],refFile=join(work,'node-ref',key+'.rgba')
        if(ref&&!ref.crash&&ref.puts>0&&!ref.vector?.length&&existsSync(refFile)&&ref.canvases?.[0]?.w===480&&ref.canvases[0].h===352)
          rec.firstFrame={ref:'node',...compare(readFileSync(refFile),s.px),nodePuts:ref.puts}
        else rec.firstFrame={ref:null,reason:!ref||ref.crash?'node crash':ref.vector?.length?'vector drawing: '+ref.vector.join(','):ref.puts===0?'no frame at t=0 in Node ('+(ref.errors?.[0]||'timer start')?.slice(0,80)+')':'canvas size'}
        await p.ev('__clock.thaw()');await wait(800)
        const n=pageLines(p.console).length
        await p.ev("view.dispatchMessageEvent({m3d:'hide'});0");await wait(1200)
        const hidden=stats(await frame(p))
        await p.ev("view.dispatchMessageEvent({m3d:'show'});0")
        // Reopening a recording starts a fresh preparation period.
        await wait(c.id==='recording/root'||c.id==='scenes/recording'?5000:1500)
        const a=stats(await frame(p));await wait(800);const b=stats(await frame(p))
        rec.hideShow={hiddenLit:hidden.lit,shownLit:b.lit,animatingAfterShow:a.hash!==b.hash,logs:pageLines(p.console).slice(n).map(l=>l.text.slice(0,160)).slice(0,10)}
        const before=p.console.length
        await p.ev('view.destroy();0');await wait(600)
        rec.hideShow.afterDestroy=p.console.slice(before).filter(isProblem).map(c=>c.text.slice(0,200))
      }catch(e){rec.variantError=String(e.message).slice(0,500)}
      rec.variantProblems=[...p.exceptions.map(e=>'exception '+e.slice(0,300)),...p.console.filter(isProblem).map(c=>c.type+' '+c.text.slice(0,300))]
      rec.variantExternal=p.network.filter(u=>!u.startsWith('http://127.0.0.1:'+server.port+'/')&&!u.startsWith('data:')&&!u.startsWith('blob:'))
      await p.close()
    }
    rec.ms=Date.now()-t0
    writeFileSync(join(raw,key+'.json'),JSON.stringify(rec,null,1))
    summary.push(rec)
    const ff=rec.firstFrame?.ref?('ff='+rec.firstFrame.equal):'ff=-'
    console.log(c.id.padEnd(34),'lit='+rec.paint?.lit,'anim='+rec.animating,ff,'prob='+rec.problems.length+'/'+(rec.variantProblems?.length??'-'),
      'ext='+rec.external.length,'hs='+(rec.hideShow?rec.hideShow.shownLit+'/'+rec.hideShow.animatingAfterShow:'-'),(rec.harnessError||rec.variantError||'').slice(0,80))
  }
}finally{
  await browser.close();server.close()
  writeFileSync(join(raw,'summary.json'),JSON.stringify(summary,null,1))
  console.log('profile removed:',!existsSync(browser.profile))
}
