// Evaluate the generated Ink setup with its real assets and a deterministic
// page clock. The browser companion checks actual SDK navigation and pixels.
import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {join,dirname,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {tmpdir} from 'node:os'
import {createHash} from 'node:crypto'

async function fixture(t,subject,mode){
  const root=mkdtempSync(join(tmpdir(),'mono3d-resume-')),dir=join(root,'app')
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const args=mode?['tools/rg-realtime.mjs',dir,subject,mode]:['tools/sequence-bench.mjs','--app',dir]
  execFileSync(process.execPath,args)
  const file=join(dir,'pages/index/index.ink'),page=readFileSync(file)
  assert(page.length<=131072)
  const code=page.toString().split('<script setup>')[1].split('</script>')[0]
  const deps={},assets={}
  for(const [,names,src] of code.matchAll(/^import (.+) from '([^']+)'/gm)){
    const path=resolve(dirname(file),src)
    if(src.endsWith('.wasm'))assets[names]=readFileSync(path)
    if(src.endsWith('.js')){
      const lib=await import(pathToFileURL(path))
      for(const key of names.slice(1,-1).split(','))deps[key]=lib[key]
    }
  }
  return ()=>{
    const frames=new Map(),jobs=new Map(),stale=[],pixels=[],logs=[],errors=[]
    let now=0,reads=0,contexts=0,tiles=0,flushes=0
    const reserve=(slots,fn,delay=0)=>{
      const id=Number(slots===jobs&&delay===0)
      assert(!slots.has(id),'duplicate reservation')
      slots.set(id,{fn,delay})
      return id
    }
    const cancel=(slots,id)=>{
      assert(slots.has(id))
      stale.push(slots.get(id).fn)
      slots.delete(id)
    }
    const deliver=(slots,id=0)=>{
      const {fn}=slots.get(id)
      slots.delete(id)
      fn()
    }
    function context(){
      return {
        save(){},restore(){},beginPath(){},setTransform(){},clearRect(){},
        createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
        putImageData(image){pixels.push(createHash('sha256').update(image.data).digest('hex'))},
        createPattern(){return {}},fillRect(){},flush(){flushes++}
      }
    }
    const host={
      ...deps,
      performance:{now:()=>now},
      wx:{createCanvasContext(){contexts++;return context()}},
      Canvas:class {constructor(){tiles++;const ctx=context();this.getContext=()=>ctx}},
      requestAnimationFrame:fn=>reserve(frames,fn),cancelAnimationFrame:id=>cancel(frames,id),
      setTimeout:(fn,ms)=>reserve(jobs,fn,ms),clearTimeout:id=>cancel(jobs,id),
      console:{log:x=>logs.push(x),error:(...args)=>errors.push(args)}
    }
    for(const [key,bytes] of Object.entries(assets))
      host[key]={async arrayBuffer(){reads++;return Uint8Array.from(bytes).buffer}}
    const make=new Function(...Object.keys(host),code.replace(/^import .*$/gm,'').replace('export default {','return {'))
    const app=make(...Object.values(host))
    app.setData=o=>Object.assign(app.data,o)
    const state=()=>[frames.size,jobs.size,pixels.length,flushes,logs.length,errors.length]
    function replayStale(){
      const before=state()
      for(const f of stale)f()
      assert.deepEqual(state(),before)
    }
    function idle(){assert.deepEqual(state().slice(0,2),[0,0]);replayStale()}
    return {app,logs,errors,pixels,frames,jobs,idle,replayStale,
      loads:()=>[contexts,reads,tiles],
      step(){now+=25;deliver(frames);if(jobs.has(1))deliver(jobs,1)},
      advance(){now+=jobs.get(0).delay;deliver(jobs)},
      hide(){app.onHide();app.onHide();now+=30000;idle()},
      show(){app.onShow();app.onShow();replayStale()}}
  }
}

for(const subject of ['Horse','Jog','Open','sequence']){
  for(const mode of subject==='sequence'?[null]:['native','direct','buffered','cycle']){
    test(subject+' '+(mode??'app')+' preserves foreground poses across repeated visibility and delayed loads',async t=>{
      const mount=await fixture(t,subject,mode)
      const control=mount(),page=mount()
      control.show()
      await control.app.onReady()
      page.show()
      const ready=page.app.onReady()
      page.hide()
      await ready
      page.idle()
      assert.equal(page.pixels.length,0)
      page.show()
      await page.app.onReady()
      const loads=page.loads()
      assert.deepEqual(loads,[1,mode?2:3,mode==='buffered'?2:0])
      for(let n=0;n<12;n++){
        if(n===3||n===9){
          page.hide()
          page.show()
          assert.equal(page.frames.size,1)
          if(mode==='cycle')assert.equal(page.jobs.get(0).delay,(subject==='Horse'?12000:6000)-25*n)
        }
        control.step()
        page.step()
      }
      assert.deepEqual(page.pixels,control.pixels)
      assert(new Set(page.pixels).size>=6)
      assert.deepEqual(page.loads(),loads)
      assert.deepEqual(page.errors,[])
      control.app.onUnload()
      control.idle()
      if(mode==='cycle'){
        const order=subject==='Horse'?'012210':'012210120021201102'
        for(const digit of order){
          const value=['native','direct','buffered'][digit]
          assert.equal(page.app.data.mode,value)
          page.step()
          const loaded=page.loads()
          page.hide();page.show();page.step()
          assert.deepEqual(page.loads(),loaded)
          page.advance()
        }
        assert.equal(page.app.data.mode,'DONE')
        assert.equal(page.logs.length,order.length+1)
      }else if(!mode){
        for(let n=0;n<600&&page.frames.size;n++){
          if(n===130){page.hide();page.show()}
          page.step()
        }
        assert.equal(page.app.data.label,'已结束')
        assert.equal(page.pixels.length,576)
        const runs=page.logs.slice(1).map(s=>JSON.parse(s.slice(6)))
        assert.deepEqual(runs.map(x=>[x.mode,x.frames,x.maxGap]),[
          ['live',40,25],['replay',240,25],['replay',240,25],['live',40,25]])
      }else{
        page.app.onMemoryWarning()
        assert.equal(page.app.data.mode,'STOP')
        assert.equal(page.errors.length,1)
      }
      const count=page.pixels.length
      page.hide();page.show();page.idle()
      assert.equal(page.pixels.length,count)
      page.app.onUnload();page.idle()
      const late=mount()
      const loading=late.app.onReady()
      late.hide();late.app.onUnload()
      await loading
      late.show();late.idle()
      assert.equal(late.pixels.length,0)
      assert.deepEqual(late.errors,[])
    })
  }
}

test('motion gate rejects a single repaint, a skipped navigation and a remount',async()=>{
  const {verifyNavigation}=await import('./ink-sdk/resume-edges.mjs')
  const rows=[10,20,30,40].map((hash,i)=>({ms:100*i,hash,lit:100}))
  const logs=['ready','hide','probe','hide','probe'].map(e=>({text:'RESUME 1 '+e}))
  const cycle={hidden:[{lit:0},{lit:0}],after:rows,changedMs:100}
  const valid={before:rows,cycles:[cycle,cycle],logs}
  verifyNavigation(valid)
  const reject=mutate=>{
    const r=structuredClone(valid)
    mutate(r)
    assert.throws(()=>verifyNavigation(r),assert.AssertionError)
  }
  reject(r=>{r.cycles[1].after=[rows[0],rows[1],rows[1],rows[1]]})
  reject(r=>{r.cycles[0].hidden=[rows[0],rows[1]]})
  reject(r=>{r.logs.at(-1).text='RESUME 2 probe'})
  reject(r=>{r.logs.splice(2,0,{text:'RESUME 1 ready'})})
})
