// Run the real generated debug page on a virtual clock: a late wake of 1.2 s
// must show up as a classified gap, and cache/resource records must appear.
import assert from 'node:assert/strict'
import test from 'node:test'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Clock,plane} from '../playback-fixtures.mjs'

const root=new URL('../../',import.meta.url).pathname
for(const profile of ['timed','r2'])test(profile+' debug page records a 1.2 s late wake, display pairing and periodic accounts',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'debug-page-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const out=join(dir,'p')
  execFileSync(process.execPath,[join(root,'tools/misa-360.mjs'),'--eye-v3',out,'zh',profile,'--trace'],{stdio:'pipe'})
  const ink=readFileSync(join(out,'pages/index/index.ink'),'utf8')
  assert(Buffer.byteLength(ink)<=131072)
  const wasm=readFileSync(join(out,'assets/misa360.wasm'))
  const body=ink.split('<script setup>')[1].split('</script>')[0]
    .replace(/^import .+$/gm,'').replace('export default {','return {')
  const launch=Function('wx','model','performance','requestAnimationFrame','cancelAnimationFrame','setTimeout','clearTimeout','console',body)
  const host=new Clock(),ctx=plane(),logs=[]
  const page=launch({createCanvasContext:()=>ctx},{arrayBuffer:()=>wasm},host,
    host.requestAnimationFrame.bind(host),host.cancelAnimationFrame.bind(host),
    host.setTimeout.bind(host),host.clearTimeout.bind(host),{log:x=>logs.push(String(x))})
  page.setData=d=>Object.assign(page.data,d)
  page.onShow()
  if(page.open)await page.open();else await page.onReady()
  assert(page.loop)
  if(profile==='timed')page.onKeyUp({code:'Enter',preventDefault(){}})
  for(let i=1;i<=3800;i++){
    // One display pulse and one timer both arrive 1.2 s late.
    if(i===900&&host.timer)host.nowMs=host.timer.at+1200
    host.pulse(host.nowMs+1000/60+(i===900?1200:0))
    if(host.timer&&host.timer.at<=host.nowMs)host.wake()
  }
  page.onKeyUp({code:'KeyT',preventDefault(){}})
  const lines=logs.filter(l=>l.startsWith('M3D '))
  const gaps=lines.filter(l=>l.startsWith('M3D gap ')).map(l=>JSON.parse(l.slice(8)))
  assert(gaps.some(g=>g.gapMs>=1100),JSON.stringify(gaps))
  const big=gaps.find(g=>g.gapMs>=1100)
  assert.match(big.cause,/^(unaccounted|late-wake|slow-draw|slow-submit|display-wait)$/)
  const accounts=lines.filter(l=>l.startsWith('M3D account ')).map(l=>JSON.parse(l.slice(12)))
  assert(accounts.length>=1,'accounts')
  assert(accounts.every(a=>a.wasmBytes>1e6),JSON.stringify(accounts[0]))
  const debug=JSON.parse(lines.find(l=>l.startsWith('M3D debug ')).slice(10))
  assert(debug.submits>1000)
  assert(debug.poses.displayPulses>100)
  // Node has User Timing, a 0.21 host does not. Both must work.
  assert.equal(debug.userTiming.available,typeof performance.measure==='function')
  // Existing readers still see exactly the lines they know.
  assert(lines.some(l=>l.startsWith('M3D summary ')))
  for(const l of lines)assert(Buffer.byteLength(l)<4096)
  page.onUnload()
})
