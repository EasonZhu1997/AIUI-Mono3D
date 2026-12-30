// Build and drive the product timed page on a virtual clock. Shared by the
// readout test and bench. Desktop only: the clock, canvas and storage are fakes.
import {execFileSync} from 'node:child_process'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {compileFunction,constants} from 'node:vm'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setImmediate as turn} from 'node:timers/promises'
import {createHash} from 'node:crypto'
import {Clock,plane} from './playback-fixtures.mjs'

const root=new URL('../',import.meta.url).pathname

export function buildTimed(...flags){
  const dir=mkdtempSync(join(tmpdir(),'timed-readout-')),out=join(dir,'page')
  execFileSync(process.execPath,[join(root,'tools/misa-360.mjs'),'--eye-v3',out,'zh','timed',...flags],
    {stdio:'pipe'})
  const filename=join(out,'pages/index/index.ink')
  const ink=readFileSync(filename,'utf8')
  const body=ink.split('<script setup>')[1].split('</script>')[0]
    .replace(/^import .+$/gm,'').replace('export default {','return {')
  const create=compileFunction(body,['wx','model','performance','setTimeout','clearTimeout'],
    {filename,importModuleDynamically:constants.USE_MAIN_CONTEXT_DEFAULT_LOADER})
  const wasm=readFileSync(join(out,'assets/misa360.wasm'))
  return {bytes:Buffer.byteLength(ink),ink,
    dispose:()=>rmSync(dir,{recursive:true,force:true}),
    async open(ctx=plane()){
      const host=new Clock(),writes=[]
      const model={arrayBuffer:()=>wasm}
      const app=create({createCanvasContext:()=>ctx},model,host,host.setTimeout.bind(host),host.clearTimeout.bind(host))
      app.setData=d=>{writes.push(d);Object.assign(app.data,d)}
      app.onShow();await app.open()
      if(!app.loop)throw Error('page did not open: '+JSON.stringify(app.data))
      return {app,host,ctx,writes}
    }}
}

// Turn at 24 degrees per second for `seconds`, advancing one display tick at a time.
export async function turnFor(page,seconds,tickMs=1000/60,{ctx:given,frames=false}={}){
  const run=await page.open(given)
  const {app,host,ctx}=run
  app.onKeyUp({code:'Enter',preventDefault(){}})
  const flushes=()=>ctx.flushes??ctx.traffic.flushes
  const start=host.nowMs,before=flushes(),setData0=run.writes.length
  const wall=process.hrtime.bigint()
  const hashes=[]
  let seen=before
  for(let t=start+tickMs;t<=start+seconds*1000;t+=tickMs){
    host.advance(t)
    if(frames&&flushes()>seen){seen=flushes();hashes.push(createHash('sha1').update(ctx.pixels??ctx.bytes).digest('hex'))}
  }
  const wallNs=Number(process.hrtime.bigint()-wall)
  await turn()
  const result={setData:run.writes.length-setData0,submits:flushes()-before,wallNs,
    angles:run.writes.slice(setData0).filter(w=>'angle' in w).map(w=>w.angle),pixels:Buffer.from(ctx.pixels??ctx.bytes),hashes}
  app.onHide();app.onUnload();await turn()
  return result
}

// Present a fake AIUI runtime version and an ImageData class to the page.
export async function withHost(ink,ImageData,run){
  const saved=Object.getOwnPropertyDescriptor(globalThis,'navigator'),image=Object.getOwnPropertyDescriptor(globalThis,'ImageData')
  Object.defineProperty(globalThis,'navigator',{value:{versions:{ink}},configurable:true,writable:true})
  if(ImageData)Object.defineProperty(globalThis,'ImageData',{value:ImageData,configurable:true,writable:true})
  try{return await run()}
  finally{
    if(saved)Object.defineProperty(globalThis,'navigator',saved);else delete globalThis.navigator
    if(image)Object.defineProperty(globalThis,'ImageData',image);else delete globalThis.ImageData
  }
}

