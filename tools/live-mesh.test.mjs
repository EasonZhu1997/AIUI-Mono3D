import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync, mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {Misa} from 'aiui-mono3d/misa-live'

const read=file=>readFileSync(new URL('../'+file,import.meta.url))
const report=JSON.parse(read('reports/rg-live-mesh.json'))
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const binary=readFileSync(new URL(import.meta.resolve('aiui-mono3d/misa-live.wasm')))
const fps=w=>(w.frames-1)*1e9/w.elapsedNs
const rounded=n=>Math.round(n*1000)/1000
const mean=(rows,f)=>rows.reduce((s,r)=>s+f(r),0)/rows.length

function verify(row,trace){
  const start=row.startNs??0, length=row.windowNs
  const times=trace.filter(t=>t>=start&&t<start+length)
  const bins=Array(Math.round(length/1e9)).fill(0),gaps=[]
  times.forEach((n,i)=>{
    bins[Math.min(bins.length-1,Math.floor((n-start)/1e9))]++
    if(i)gaps.push(n-times[i-1])
  })
  gaps.sort((a,b)=>a-b)
  assert.ok(gaps[0]>0)
  assert.deepEqual(bins,row.per)
  assert.equal(times.length,row.frames)
  assert.equal(Math.min(...bins),row.min1)
  assert.equal(times.at(-1)-times[0],row.elapsedNs)
  assert.equal(rounded(fps(row)),row.fps)
  assert.equal(rounded(gaps[Math.floor((gaps.length-1)*.95)]/1e6),row.p95Ms)
  assert.equal(rounded(gaps.at(-1)/1e6),row.maxMs)
  assert.equal(gaps.filter(n=>n>35e6).length,row.over35Ms)
}
test('live RG data reproduce all 90 s sessions, segments and 7 s comparison windows',()=>{
  assert.equal(sha(binary),report.productionWasm)
  assert.deepEqual(report.warmups.map(r=>r.mode),['baseline','live','screenshots'])
  for(const run of [...report.warmups,...report.meshComparison]){
    let time=run.firstNs
    const trace=[time,...run.intervalsNs.map(dt=>time+=dt)]
    verify(run,trace)
    if(run.segments){
      assert.deepEqual(run.segments.map(s=>s.action),['shoulder','twist','raise'])
      for(const segment of run.segments){
        assert.equal(segment.windowNs,30e9)
        verify(segment,trace)
      }
      assert.equal(run.per.length,90)
      assert.ok(run.rendered>=run.frames)
    }else{
      assert.equal(run.windowNs,7e9)
      assert.equal(run.adjacentRepeatedSamples,0)
      assert.equal(run.drawn,run.submitted+1)
      assert.ok(run.timedDraws>0&&run.timedDraws<=run.drawn)
    }
  }
  assert.deepEqual(report.meshComparison.map(w=>w.action+w.triangles),
    ['Jog4062','Jog1765','Open1765','Open4062','Open4062','Open1765','Jog1765','Jog4062'])
})
test('localized live mesh reports agree with the full runs and paired comparisons',()=>{
  const rows=report.warmups.map(w=>[fps(w).toFixed(2),w.min1,w.p95Ms.toFixed(2),w.maxMs.toFixed(2),w.over35Ms])
  for(const action of ['Jog','Open']){
    const [a,b]=[4062,1765].map(q=>report.meshComparison.filter(w=>w.triangles===q&&w.action===action))
    const before=mean(a,fps),after=mean(b,fps)
    const cost=key=>[a,b].map(values=>mean(values,w=>w[key]/w.timedDraws).toFixed(2)).join(' → ')
    rows.push([before.toFixed(2),after.toFixed(2),'+'+((after/before-1)*100).toFixed(1)+'%',cost('skinTotalMs'),cost('rasterTotalMs')])
  }
  for(const suffix of ['','.en','.ja','.fr']){
    const file='reports/rg-live-mesh'+suffix+'.md'
    const page=read(file).toString()
    for(const row of rows){
      const cells=row.join(' | ')
      const expected=suffix==='.fr'?cells.replaceAll('.',',').replaceAll('%','\u202f%'):cells
      assert.ok(page.includes('| '+expected+' |'),file+' '+expected)
    }
    for(const name of ['README','CHANGELOG'])assert.ok(read(name+suffix+'.md').toString().includes(file))
  }
})

test('all four generated projects draw from the same measured mesh through hide, pressure, completion and replay',async t=>{
  const tmp=mkdtempSync(join(tmpdir(),'misa-live-'))
  t.after(()=>rmSync(tmp,{recursive:true,force:true}))
  const dest=join(tmp,'demo')
  execFileSync(process.execPath,['tools/live-mesh.mjs',dest])
  const titles={zh:'肩部绕环',en:'Shoulder rolls',ja:'肩回し',fr:'Cercles d’épaules'}
  for(const [locale,name] of Object.entries(titles)){
    const file=path=>readFileSync(join(dest,locale,path))
    assert.deepEqual(file('assets/misa.wasm'),binary)
    const src=file('pages/index/index.ink').toString()
    for(const license of ['LICENSE','vendor/canvas-boost/LICENSE'])assert.ok(src.includes(read(license).toString().trim()))
    assert.doesNotMatch(src,/PoseCache|createDynamicPlayer|\.gif|\.png/)
    const js=src.split('<script setup>')[1].split('</script>')[0]
      .replace(/^import .*$/gm,'').replace('export default','return')
    const frames=[]
    let now=0,raf,task,trim
    const ctx={save(){},restore(){},setTransform(){},clearRect(){},fillRect(){},beginPath(){},flush(){},createPattern(){return {}},
      createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
      putImageData(pic){frames.push(sha(pic.data))}}
    const wx={createCanvasContext:()=>ctx,onMemoryWarning:f=>{trim=f},offMemoryWarning:f=>{assert.equal(f,trim);trim=null}}
    const host={wx,model:{arrayBuffer:()=>binary},performance:{now:()=>now},
      Canvas:class {getContext(){return {...ctx}}},
      requestAnimationFrame:f=>{assert.ok(!raf);raf=f;return 0},cancelAnimationFrame:()=>{raf=null},
      setTimeout:f=>{assert.ok(!task);task=f;return 1},clearTimeout:()=>{task=null}}
    const page=Function(...Object.keys(host),js)(...Object.values(host))
    page.setData=patch=>Object.assign(page.data,patch)
    const step=ms=>{
      now+=ms
      const f=raf;raf=null;f()
      if(task){const fn=task;task=null;fn()}
    }
    page.onShow()
    await page.onReady()
    step(1);step(25)
    assert.ok(page.data.title.startsWith(name))
    assert.equal(page.loop.stats().mode,'buffered')
    page.onHide()
    assert.ok(!raf&&!task)
    page.onShow();step(1);step(30000)
    assert.equal(page.last,30)
    trim();step(1);step(30000)
    assert.equal(page.last,60)
    assert.equal(page.loop.stats().mode,'direct')
    step(30000)
    assert.ok(page.done&&!raf&&!task)
    assert.ok(new Set(frames).size>=4)
    page.onKeyUp({code:'Enter'});step(1)
    assert.equal(page.last,0)
    page.onUnload()
    assert.ok(!trim&&!raf&&!task)
  }
})
test('front-facing API rejects invalid action indices and recenters out-of-range views',()=>{
  const ctx={createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),fillRect(){},putImageData(){}}
  const instance=new WebAssembly.Instance(new WebAssembly.Module(binary),{})
  const actor=new Misa(instance.exports,ctx)
  assert.throws(()=>actor.paint(ctx,3,0),RangeError)
  assert.throws(()=>actor.paint(ctx,0,Infinity),RangeError)
  actor.paint(ctx,1,.23)
  const hash=sha(actor.pic.data)
  actor.paint(ctx,1,.23,[0,0,1,0,0,1,0,0,-1,0,0,0])
  assert.equal(hash,sha(actor.pic.data))
})
