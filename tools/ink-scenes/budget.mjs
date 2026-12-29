// Serial, offline byte checks. Project pages retain their asset imports.
// Self-contained pages must also pass the no-asset/no-loader check.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readdirSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {parseArgs} from 'node:util'
import {checkPlayer} from '../dist-check.mjs'
import {languages} from '../profiles.mjs'
import {starterInk} from '../starter-projects.mjs'
import {hash,inspectPage,limit} from './codec.mjs'
import {source,targets} from './sources.mjs'

const {values:{all,layers}}=parseArgs({options:{all:{type:'boolean'},layers:{type:'boolean'}}})
const cwd=new URL('../../',import.meta.url)
// Pin this CLI process to the public inputs and the standard probe template.
// Project builds also exercise the larger opt-in gesture handler below.
delete process.env.MONO3D_LOCAL_GYM
delete process.env.MONO3D_STAGE_INPUT
const pages={}
function record(name,page){
  const size=Buffer.byteLength(page)
  assert(!Object.hasOwn(pages,name)&&size>0&&size<=limit,name+' '+size+' bytes (128 KiB limit)')
  pages[name]={size,free:limit-size,sha256:hash(page)}
}

for(const name of ['static','cube'])record('project/'+name,starterInk(name))
const scratch=mkdtempSync(join(tmpdir(),'mono3d-ink-budget-'))
try{
  function project(lang,profile,flag,gesture=false){
    const key=[profile,flag.slice(2),gesture?'gesture':'',lang].filter(Boolean).join('-')
    const dir=join(scratch,key),flags=flag?[flag]:[]
    const args=profile==='gym'?['tools/gym.mjs',...flags,dir,lang]:
      ['tools/misa-360.mjs','--eye-v3',dir,lang,profile,...flags]
    const env=gesture?{...process.env,MONO3D_STAGE_INPUT:'1'}:process.env
    execFileSync(process.execPath,args,{cwd,env})
    const raw=readFileSync(join(dir,'pages/index/index.ink')),page=raw.toString('utf8')
    assert(raw.equals(Buffer.from(page)),key+' invalid UTF-8')
    const assets=readdirSync(join(dir,'assets')).filter(f=>f.endsWith('.wasm')).map(f=>f.slice(0,-5))
    checkPlayer(page,profile,lang,assets)
    if(profile==='gym'){
      assert.equal(page.includes('onHeadGesture('),gesture,key+' gesture')
      assert.equal(page.includes('surface:{exclusive:true,retained:true}'),flag==='--retained',key+' surface')
    }
    if(flag==='--trace')for(const label of ['begin','summary','spans','seconds'])
      assert(page.includes('M3D '+label),key+' missing '+label)
    record('project/'+key,page)
    rmSync(dir,{recursive:true})
  }
  for(const lang of languages){
    for(const flag of ['','--retained']){
      project(lang,'gym',flag,true)
      if(all)project(lang,'gym',flag)
    }
    for(const profile of ['timed','adaptive','performance']){
      if(all)project(lang,profile,'')
      project(lang,profile,'--trace')
    }
  }
}finally{rmSync(scratch,{recursive:true,force:true})}

// Fixed-width synthetic tags are never exported for collection.
for(const name of targets){
  if(!all&&!['eye-b','eye-r2','gym-jog'].includes(name))continue
  const eye=name.startsWith('eye-'),gym=name.startsWith('gym-')
  async function check(variant,options){
    const key='standalone/'+name+'/'+variant
    const {page}=await source(name,options)
    inspectPage(page,key)
    const m=options.measurement
    const marked=!!m&&!m.control
    assert.equal(page.split('M3RG1_').length,marked?2:1,key)
    if(marked)assert(page.includes('M3RG1_'+m.tag+' '),key)
    record(key,page)
  }
  await check('plain',{})
  if(!eye){
    await check('trace',{trace:true})
    await check('trace-extra',gym?{trace:true,double:true,uncached:name==='gym-rope'}:{trace:true,full:true})
  }
  const compare48=name==='eye-r2'||name==='eye-stock'
  for(const reference48 of compare48?[false,true]:[false]){
    await pair(reference48,false)
    if(all&&name==='eye-r2')await pair(reference48,true)
  }
  async function pair(reference48,long){
    const label=(long?'long':'short')+(reference48?'-48':'')
    for(const trace of [false,true]){
      const tag=trace?'LONGSTART123456T':'LONGSTART1234567'
      const measurement={tag,trace,reference48,long}
      if(all&&!trace)await check(label+'-control',{measurement:{...measurement,control:true}})
      await check(label+(trace?'-T':''),{measurement})
    }
  }
}

if(layers){
  const {checkLayerPages}=await import('../aix-layers/budget.mjs')
  checkLayerPages(record)
}
const keys=Object.keys(pages)
// A lost target or locale must not turn a partial run into a passing one.
assert.equal(keys.filter(k=>k.startsWith('project/')).length,all?42:22,'project page count')
assert.equal(keys.filter(k=>k.startsWith('standalone/')).length,all?60:13,'standalone page count')
for(const key of ['project/cube','project/gym-retained-gesture-ja','project/performance-trace-ja',
  'standalone/eye-b/short-T','standalone/eye-r2/short-48-T','standalone/gym-jog/short'])
  assert(Object.hasOwn(pages,key),'missing budget check for '+key)
const tightest=keys.reduce((a,b)=>pages[a].free<=pages[b].free?a:b)
console.log(JSON.stringify({limit,count:keys.length,tightest,free:pages[tightest].free,pages},null,2))
