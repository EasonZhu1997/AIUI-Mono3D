import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {syncHorse} from './horse-kernel.mjs'
import {Misa360} from '../examples/characters/misa-360/misa.js'
const read=name=>readFileSync(new URL('../'+name,import.meta.url))
const bytes=name=>read('examples/characters/misa-360/'+name+'.wasm')
const make=(name='misa360')=>new WebAssembly.Instance(new WebAssembly.Module(bytes(name))).exports
const hash=v=>createHash('sha256').update(v).digest('hex')
test('horse page has exactly one current kernel and rejects stale, ambiguous or incompatible resources',()=>{
  const h=read('demo.html').toString(),k=read('assets/mono3d.wasm')
  assert.equal(syncHorse(h,k),h)
  const stale=h.replace(k.toString('base64'),'AAAA')
  assert.notEqual(stale,h)
  assert.equal(syncHorse(stale,k),h)
  assert.throws(()=>syncHorse(h+h,k))
  assert.throws(()=>syncHorse('',k))
  assert.throws(()=>syncHorse(h,bytes('misa360')))
})
test('state reuse skips raster only, resubmits after clears, invalidates across state and context changes',()=>{
  const m=new Misa360(make()).configure({reuse:true})
  function canvas(){return {writes:0,createImageData(w,h){return {data:new Uint8ClampedArray(w*h*4)}},
    putImageData(pic){this.writes++;this.hash=hash(pic.data)}}}
  const x=canvas(),y=canvas()
  const paint=(...args)=>m.paint(x,6,...args)
  assert.equal(paint(0),true)
  const saved=x.hash
  x.hash=null
  assert.equal(paint(.001),false)
  assert.equal(x.hash,saved)
  assert.equal(x.writes,2)
  for(const args of [[.02],[.02,1e-6],[.02,1e-6,.1],[.02,1e-6,.1,.96],[.02,1e-6,.1,.96,1,0]]){
    assert.equal(paint(...args),true)
    assert.equal(paint(...args),false)
  }
  assert.equal(m.paint(y,3,.02),true)
  assert.equal(m.paint(y,3,.02),false)
  m.invalidate()
  assert.equal(m.paint(y,3,.02),true)
  m.configure({reuse:true})
  assert.equal(m.paint(y,3,.02),true)
  m.frame(3,.02).fill(0)
  assert.equal(m.paint(y,3,.02),true)
  m.resize(320,240); assert.equal(m.paint(y,3,.02),true)
  m.resize(480,352); assert.equal(m.paint(y,3,.02),true)
  m.configure()
  assert.equal(m.paint(y,3,.02),true);assert.equal(m.paint(y,3,.02),true)
  assert.throws(()=>m.configure({reuse:4}));assert.throws(()=>m.paint(x,6,NaN))
  assert.throws(()=>m.configure({sharedUpload:2}))
})
test('public version stays in sync across labs, documentation and offline previews',async()=>{
  const {version}=JSON.parse(read('package.json'))
  for(const lang of ['','.en','.fr','.ja']){
    assert(read('README'+lang+'.md').toString().includes('**v'+version+'**'))
    assert(read('CHANGELOG'+lang+'.md').toString().includes('## '+version+' ·'))
  }
  assert(read('recording.html').toString().includes('v'+version+'　／'))
  assert(read('先看这里.txt').toString().includes('v'+version))
  const {execFileSync}=await import('node:child_process')
  const {mkdtempSync,rmSync}=await import('node:fs')
  const {tmpdir}=await import('node:os')
  const {join}=await import('node:path')
  const dir=mkdtempSync(join(tmpdir(),'mono3d-preview-'))
  try{
    for(const mode of [[],['--eye-v3']]){
      const dest=join(dir,'preview-'+mode.length+'.html')
      execFileSync(process.execPath,['examples/characters/misa-360/preview.mjs',...mode,dest])
      const page=readFileSync(dest,'utf8')
      assert(!page.includes('__VERSION__'))
      assert(page.includes('V'+version+'　/'))
    }
  }finally{rmSync(dir,{recursive:true,force:true})}
})
