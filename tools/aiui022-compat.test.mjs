import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {auditAll,auditTemplate,auditManifest,templates,only022} from './aiui022-audit.mjs'
import {projectFiles as native3d} from '../examples/native-3d/build.mjs'
import {probeRuntime022} from '../lib/host-capabilities.js'

const root=new URL('../',import.meta.url).pathname

test('shipped templates have nonblank descriptions, class-only WXSS and no 0.22 built-in tag names',()=>{
  assert(templates(root).length>=16)
  const bad=auditAll(root).filter(f=>f.severity!=='info')
  assert.deepEqual(bad,[])
})

test('0.22-only templates stay exempt only while their project pins engine >=0.22.0',()=>{
  assert.deepEqual([...only022],['examples/native-3d/native.ink.in'])
  const config=JSON.parse(native3d('zh','develop.rokid.agent.test')['app.json'])
  assert.match(config.engine,/^>=0\.22\./)
  assert.equal(auditManifest(config)[0].id,'engine','the audit still reports the pin, so it cannot be hidden by accident')
  const found=auditAll(root).filter(f=>f.file==='examples/native-3d/native.ink.in')
  assert(found.some(f=>f.id==='exempt'))
  assert.deepEqual(found.filter(f=>f.severity!=='info'),[])
})

test('audit flags the 0.22 hazards it claims to check',()=>{
  const dir=mkdtempSync(join(tmpdir(),'audit022-'))
  try{
    const file=join(dir,'x.ink.in')
    writeFileSync(file,'<script def>{"navigationBarTitleText":"  ","workers":[]}</script>'+
      '<page><model src="a"/></page><style>.a + .b{color:red!important}#id{width:calc(1px + 2px)}</style>')
    const ids=auditTemplate(file,dir).map(f=>f.id)
    for(const id of ['description','workers','tag','style','selector'])assert(ids.includes(id),id)
    writeFileSync(file,'<script def>{"description":"Shows a cube","navigationBarTitleText":""}</script><page><view/></page><style>.a{color:red}</style>')
    assert.deepEqual(auditTemplate(file,dir),[])
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('manifest audit keeps 0.20 and 0.21 hosts installable',()=>{
  assert.deepEqual(auditManifest({pages:['pages/index/index'],engine:'>=0.20.0'}),[])
  assert.equal(auditManifest({engine:'>=0.22.0'})[0].id,'engine')
  assert.equal(auditManifest({workers:[]})[0].id,'workers')
})

test('0.22 probes report absent on an older host and present when the host provides them',()=>{
  const none={}
  assert.deepEqual(probeRuntime022(none),{ink:null,performanceObserver:false,userTiming:false,
    imageProcessor:false,imageBlob:false,abortSignalAny:false,cssSupports:false})
  const denied=new Proxy({},{get(){throw Error('denied')}})
  assert.equal(probeRuntime022(denied).performanceObserver,false)
  const host={navigator:{versions:{ink:'0.22.0'}},PerformanceObserver(){},createImageProcessor(){},createImageBlob(){},
    performance:{mark(){},measure(){},getEntriesByName(){}},AbortSignal:{any(){}},CSS:{supports(){}}}
  assert.deepEqual(probeRuntime022(host),{ink:'0.22.0',performanceObserver:true,userTiming:true,
    imageProcessor:true,imageBlob:true,abortSignalAny:true,cssSupports:true})
  // mark without measure is not User Timing
  assert.equal(probeRuntime022({performance:{mark(){}}}).userTiming,false)
})

test('the probe never calls the host feature it detects',()=>{
  const host={PerformanceObserver:assert.fail,createImageProcessor:assert.fail,
    performance:{mark:assert.fail,measure:assert.fail,getEntriesByName:assert.fail},AbortSignal:{any:assert.fail}}
  assert.equal(probeRuntime022(host).userTiming,true)
})

test('generators still write an engine range that includes 0.20 hosts',async()=>{
  const {readFileSync}=await import('node:fs')
  for(const file of ['tools/misa-360.mjs','tools/dynamic.mjs'])
    assert(readFileSync(root+file,'utf8').includes("engine:'>=0.20.0'"),file)
})

test('Ink 0.21 binds performance lexically; the probe still finds User Timing there',()=>{
  // Only the default scope may read the lexical binding; an explicit scope never does.
  assert.equal(probeRuntime022({}).userTiming,false)
  assert.equal(typeof probeRuntime022().userTiming,'boolean')
})
