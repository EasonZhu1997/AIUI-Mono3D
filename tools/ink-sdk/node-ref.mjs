// Node-side reference for one Ink project: run the page script with a frozen
// clock (performance.now()=0, timers with delay>0 never fire, rAF runs), the
// same condition the browser runner uses for its frozen first frame. Only
// putImageData / clearRect / solid fillRect are rasterized; any vector, text,
// pattern or drawImage call marks the result "vector" (no pixel reference).
// Usage: node node-ref.mjs <project dir> <out.rgba> [steps]
import {readFileSync,writeFileSync,mkdirSync,cpSync,rmSync,existsSync} from 'node:fs'
import {join,dirname,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
import {setImmediate as drain} from 'node:timers/promises'

const [proj,out,stepsArg]=process.argv.slice(2)
const steps=Number(stepsArg||240)
const app=JSON.parse(readFileSync(join(proj,'app.json')))
const pagePath=app.pages[0]
const ink=readFileSync(join(proj,pagePath+'.ink'),'utf8')
const setup=ink.match(/<script setup>([\s\S]*?)<\/script>/)[1]
const work=join(process.env.M3D_INK_WORK||join(tmpdir(),'mono3d-ink-sdk'),'node-ref-run',resolve(proj).replace(/[^\w]/g,'_'))
rmSync(work,{recursive:true,force:true});mkdirSync(dirname(work),{recursive:true})
cpSync(proj,work,{recursive:true})
let code=setup.replace(/import\s*(\w+)\s*from\s*['"]wx['"];?/,'const $1=globalThis.__ink.wx;')
code=code.replace(/import\s*(\w+)\s*from\s*['"]([^'"]+\.(?:wasm|png|jpg|glb|bin|m3s|mp3|wav))['"](\s*with\s*\{[^}]*\})?;?/g,
  (_,n,p)=>'const '+n+'=globalThis.__ink.asset(new URL('+JSON.stringify(p)+',import.meta.url));')
const refFile=join(work,pagePath+'.__ref.mjs')
writeFileSync(refFile,code)
// Canvas sizes from WXML.
const sizes={}
for(const m of ink.matchAll(/<canvas\b([^>]*)>/g)){
  const a=m[1],id=a.match(/\bid="([^"]+)"/)?.[1]
  sizes[id]=[Number(a.match(/\bwidth="(\d+)"/)?.[1]||300),Number(a.match(/\bheight="(\d+)"/)?.[1]||150)]
}
let T=0
const timers=[],rafs=[]
let seq=0
const result={canvases:{},vector:[],unsupported:[],puts:0,flushes:0,clears:0,logs:[],errors:[],setData:0}
function parseColor(s){
  if(typeof s!=='string')return null
  let m=s.match(/^#([0-9a-f]{6})$/i)
  if(m){const v=parseInt(m[1],16);return [v>>16,(v>>8)&255,v&255,255]}
  m=s.match(/^#([0-9a-f]{3})$/i)
  if(m)return [...m[1]].map(c=>parseInt(c+c,16)).concat(255)
  m=s.match(/^rgba?\(([^)]+)\)$/)
  if(m){const p=m[1].split(',').map(Number);return [p[0],p[1],p[2],Math.round((p[3]??1)*255)]}
  if(s==='black')return [0,0,0,255]
  return null
}
function makeCtx(id){
  const [w,h]=sizes[id]||[480,352]
  const px=new Uint8ClampedArray(w*h*4)
  result.canvases[id]={w,h,px}
  let transformed=false
  const base={
    canvas:{width:w,height:h},fillStyle:'#000',strokeStyle:'#000',lineWidth:1,globalAlpha:1,globalCompositeOperation:'source-over',font:'10px sans-serif',
    createImageData(a,b){const W=typeof a==='object'?a.width:a,H=typeof a==='object'?a.height:b;return {width:W,height:H,data:new Uint8ClampedArray(W*H*4)}},
    putImageData(img,x,y,dx=0,dy=0,dw,dh){
      result.puts++
      const W=img.width,H=img.height,data=img.data
      dw??=W;dh??=H
      for(let j=dy;j<dy+dh;j++){const Y=y+j;if(Y<0||Y>=h)continue
        for(let i=dx;i<dx+dw;i++){const X=x+i;if(X<0||X>=w)continue
          const s=(j*W+i)*4,d=(Y*w+X)*4;px[d]=data[s];px[d+1]=data[s+1];px[d+2]=data[s+2];px[d+3]=data[s+3]}}
    },
    getImageData(x,y,W,H){const o=new Uint8ClampedArray(W*H*4);for(let j=0;j<H;j++)o.set(px.subarray(((y+j)*w+x)*4,((y+j)*w+x+W)*4),j*W*4);return {width:W,height:H,data:o}},
    clearRect(x,y,W,H){result.clears++;if(transformed)result.vector.push('clearRect+transform');
      for(let j=Math.max(0,y);j<Math.min(h,y+H);j++)px.fill(0,(j*w+Math.max(0,x))*4,(j*w+Math.min(w,x+W))*4)},
    fillRect(x,y,W,H){const c=parseColor(this.fillStyle);if(!c||transformed||this.globalAlpha!==1){result.vector.push('fillRect:'+String(this.fillStyle).slice(0,20));return}
      for(let j=Math.max(0,y);j<Math.min(h,y+H);j++)for(let i=Math.max(0,x);i<Math.min(w,x+W);i++)px.set(c,(j*w+i)*4)},
    flush(){result.flushes++},
    save(){},restore(){transformed=false},
    setTransform(a,b,c,d,e,f){transformed=!(a===1&&b===0&&c===0&&d===1&&e===0&&f===0)},
    transform(){transformed=true},translate(){transformed=true},scale(){transformed=true},rotate(){transformed=true},
    createPattern(){result.vector.push('createPattern');return {}},
  }
  for(const n of ['beginPath','moveTo','lineTo','stroke','fill','arc','closePath','fillText','strokeText','drawImage','quadraticCurveTo','bezierCurveTo','rect','strokeRect','clip'])
    base[n]=(...a)=>{if(!['beginPath','moveTo','closePath','rect','clip'].includes(n))result.vector.push(n)}
  base.measureText=s=>({width:String(s).length*6})
  return new Proxy(base,{get(t,k){if(k in t)return t[k];if(typeof k==='string'&&!result.unsupported.includes(k))result.unsupported.push(k);return undefined}})
}
const ctxs={}
globalThis.__ink={
  wx:{createCanvasContext:id=>ctxs[id]??=makeCtx(id),onMemoryWarning(){},offMemoryWarning(){},
    request(o){setTimeout(()=>o?.fail?.({errMsg:'offline'}),0)},getSystemInfoSync:()=>({})},
  asset(url){const b=readFileSync(url);return {size:b.length,type:'application/octet-stream',arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)}}
}
const realNow=performance.now.bind(performance)
Object.defineProperty(globalThis,'performance',{value:{now:()=>T,timeOrigin:0,mark(){},measure(){}},configurable:true})
const EPOCH=1798600000000
Date.now=()=>EPOCH+Math.round(T)
globalThis.setTimeout=(fn,d=0,...a)=>{const id=++seq;timers.push({id,fn,at:T+Math.max(0,+d||0),a});return id}
globalThis.clearTimeout=id=>{const i=timers.findIndex(t=>t.id===id);if(i>=0)timers.splice(i,1)}
globalThis.setInterval=(fn,d)=>{const id=++seq;timers.push({id,fn,at:T+d,a:[],every:d});return id}
globalThis.clearInterval=globalThis.clearTimeout
globalThis.requestAnimationFrame=fn=>{const id=++seq;rafs.push({id,fn});return id}
globalThis.cancelAnimationFrame=id=>{const i=rafs.findIndex(t=>t.id===id);if(i>=0)rafs.splice(i,1)}
const con={log:(...a)=>result.logs.push(a.join(' ').slice(0,300)),info:(...a)=>result.logs.push(a.join(' ').slice(0,300)),
  warn:(...a)=>result.logs.push('warn '+a.join(' ').slice(0,300)),error:(...a)=>result.errors.push(a.map(String).join(' ').slice(0,500))}
globalThis.console=con
process.on('unhandledRejection',e=>result.errors.push('unhandled '+String(e?.stack||e).slice(0,500)))
let page
try{
  const def=(await import(pathToFileURL(refFile).href)).default
  page={...def,data:structuredClone(def.data??{})}
  page.setData=(v,cb)=>{result.setData++;Object.assign(page.data,v);cb?.()}
  page.querySelector=()=>null
  await page.onLoad?.({});await page.onShow?.()
  await page.onReady?.()
  const t0=realNow()
  for(let i=0;i<steps&&realNow()-t0<45000;i++){
    await drain();await drain()
    const due=timers.filter(t=>t.at<=T).sort((a,b)=>a.at-b.at||a.id-b.id)
    for(const t of due){const k=timers.indexOf(t);if(k<0)continue;timers.splice(k,1);if(t.every)timers.push({...t,at:T+t.every});try{t.fn(...t.a)}catch(e){result.errors.push('timer '+String(e?.stack||e).slice(0,400))}}
    const r=rafs.splice(0)
    for(const f of r){try{f.fn(T)}catch(e){result.errors.push('raf '+String(e?.stack||e).slice(0,400))}}
    if(process.env.M3D_DUMP){const c=Object.values(result.canvases)[0];if(c){const h=c.px.reduce((a,v,i)=>i%7?a:(a*31+v)|0,0);if(h!==globalThis.__lastH){globalThis.__lastH=h;writeFileSync(process.env.M3D_DUMP+'/'+String(i).padStart(4,'0')+'.rgba',c.px)}}}
  }
  // Same inputs as the browser runner, with the clock still frozen.
  const snap=()=>JSON.stringify(page.data)+'|'+Object.values(result.canvases).map(c=>{let h=0;for(let i=0;i<c.px.length;i+=4)h=(h*31+c.px[i+1]+c.px[i+3])|0;return h}).join(',')
  const run=async()=>{for(let i=0;i<30;i++){await drain();for(const t of timers.filter(t=>t.at<=T)){timers.splice(timers.indexOf(t),1);try{t.fn(...t.a)}catch(e){result.errors.push('timer '+e)}}for(const f of rafs.splice(0)){try{f.fn(T)}catch(e){result.errors.push('raf '+e)}}}}
  const ev=(type,code,parameters)=>{const e={type,code,key:code,repeat:false,parameters,defaultPrevented:false,preventDefault(){e.defaultPrevented=true}};return e}
  result.inputs=[]
  for(const [kind,code,params] of [['key','ArrowDown'],['key','Enter'],['key','ArrowUp'],['ring','Swipe',{direction:'right'}],['ring','Swipe',{direction:'left'}],['ring','Tap'],['ring','Fist']]){
    const before=snap();let prevented=false
    try{
      if(kind==='key'){const d=ev('keydown',code),u=ev('keyup',code);page.onKeyDown?.(d);await run();page.onKeyUp?.(u);prevented=d.defaultPrevented||u.defaultPrevented}
      else if(page.onRingEvent){const d=ev('keydown',code,params),u=ev('keyup',code,params);page.onRingEvent(d);page.onRingEvent(u);prevented=d.defaultPrevented||u.defaultPrevented}
      else prevented=null
    }catch(e){result.errors.push('input '+code+' '+String(e).slice(0,200))}
    await run()
    result.inputs.push({kind,code,dir:params?.direction,changed:snap()!==before,prevented,handlers:kind==='key'?!!(page.onKeyDown||page.onKeyUp):!!page.onRingEvent})
  }
}catch(e){result.errors.push('load '+String(e?.stack||e).slice(0,800))}
const ids=Object.keys(result.canvases)
const summary={project:proj,page:pagePath,canvases:ids.map(id=>({id,w:result.canvases[id].w,h:result.canvases[id].h})),
  vector:[...new Set(result.vector)],unsupported:result.unsupported,puts:result.puts,flushes:result.flushes,clears:result.clears,
  setData:result.setData,inputs:result.inputs,data:page?JSON.stringify(page.data).slice(0,300):null,logs:result.logs.slice(0,20),errors:result.errors.slice(0,10),pendingTimers:timers.length,pendingRaf:rafs.length}
if(ids.length&&out){writeFileSync(out,result.canvases[ids[0]].px)}
process.stderr.write(JSON.stringify(summary)+"\n")
process.exit(0)
