// Measure the same project builders and page adapter as buildLayers.
// Only the decoded client pins are emitted in Ink. Wire encoding sizes,
// application IDs and package manifests are intentionally not synthesized.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {languages,projectArgs} from '../profiles.mjs'
import {catalog,pin,planFor,profiles} from './catalog.mjs'
import {bankModule,bankPath,deferredBank,layeredPage} from './pages.mjs'

const cwd=new URL('../../',import.meta.url)
const loopback='http://127.0.0.1:38923/actions'
export function checkLayerPages(record){
  const tmp=mkdtempSync(join(tmpdir(),'mono3d-layer-budget-'))
  const seen=new Set()
  const env={...process.env}
  delete env.MONO3D_LOCAL_GYM
  delete env.MONO3D_STAGE_INPUT
  try{
    for(const stem of Object.keys(profiles)){
      const plan=planFor(stem),{profile}=plan,gym=plan.kind==='gym'
      const manifest=catalog(plan)
      for(const lang of languages){
        const dir=join(tmp,stem+'-'+lang)
        execFileSync(process.execPath,projectArgs(stem,profile,dir,lang),{cwd,env})
        const source=readFileSync(join(dir,'pages/index/index.ink'),'utf8')
        for(const defer of gym?[false]:[false,true])for(const network of [false,true]){
          const runtime=defer?{path:bankPath,encoding:'identity',...pin(bankModule(network))}:undefined
          for(const browserCache of [false,true]){
            const name='layer/'+profile+'-'+lang+'/'+(defer?'defer':'inline')+
              (network?'-http':'-cache')+(browserCache?'-bridge-trace':'')
            const page=layeredPage(source,{...manifest,runtime},lang,{
              base:network?loopback:undefined,identity:false,trace:browserCache,browserCache})
            assert.equal(page.includes(deferredBank),defer,name)
            assert.equal(page.includes(loopback),network,name)
            assert.equal(page.includes('motionOptions.hostCache='),browserCache,name)
            assert.equal(page.includes('../../assets/motion.wasm'),false,name)
            assert(!seen.has(name),name)
            seen.add(name)
            record(name,page)
          }
        }
        rmSync(dir,{recursive:true})
      }
    }
  }finally{rmSync(tmp,{recursive:true,force:true})}
  assert.equal(seen.size,240,'layered page count')
  for(const name of ['timed-zh/defer-cache','timed-ja/inline-http-bridge-trace','gym-ja/inline-cache'])
    assert(seen.has('layer/'+name),'Missing layered page '+name)
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const pages={},limit=128*1024
  checkLayerPages((name,page)=>{
    const {bytes:size,sha256}=pin(Buffer.from(page))
    assert(size>0&&size<=limit,name+' '+size+' bytes (128 KiB limit)')
    pages[name]={size,free:limit-size,sha256}
  })
  const keys=Object.keys(pages),tightest=keys.reduce((a,b)=>pages[a].free<=pages[b].free?a:b)
  console.log(JSON.stringify({limit,count:keys.length,tightest,free:pages[tightest].free,pages},null,2))
}
