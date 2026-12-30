// Build and drive the product timed page on a virtual clock. Shared by the
// readout test and bench. Desktop only: the clock, canvas and storage are fakes.
import {execFileSync} from 'node:child_process'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {compileFunction,constants} from 'node:vm'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setImmediate as turn} from 'node:timers/promises'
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
    async open(){
      const host=new Clock(),ctx=plane(),writes=[]
      const model={arrayBuffer:()=>wasm}
      const app=create({createCanvasContext:()=>ctx},model,host,host.setTimeout.bind(host),host.clearTimeout.bind(host))
      app.setData=d=>{writes.push(d);Object.assign(app.data,d)}
      app.onShow();await app.open()
      if(!app.loop)throw Error('page did not open: '+JSON.stringify(app.data))
      return {app,host,ctx,writes}
    }}
}

// Turn at 24 degrees per second for `seconds`, advancing one display tick at a time.
export async function turnFor(page,seconds,tickMs=1000/60){
  const run=await page.open()
  const {app,host,ctx}=run
  app.onKeyUp({code:'Enter',preventDefault(){}})
  const start=host.nowMs,before=ctx.flushes,setData0=run.writes.length
  const wall=process.hrtime.bigint()
  for(let t=start+tickMs;t<=start+seconds*1000;t+=tickMs)host.advance(t)
  const wallNs=Number(process.hrtime.bigint()-wall)
  await turn()
  const result={setData:run.writes.length-setData0,submits:ctx.flushes-before,wallNs,
    angles:run.writes.slice(setData0).map(w=>w.angle),pixels:Buffer.from(ctx.bytes)}
  app.onHide();app.onUnload();await turn()
  return result
}
