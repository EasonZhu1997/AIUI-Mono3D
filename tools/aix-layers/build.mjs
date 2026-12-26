// Local opt-in only. Default projects and the 32-package distribution
// still use the original templates, assets and build entry points.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdirSync,readFileSync,writeFileSync,rmSync,unlinkSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {parseArgs} from 'node:util'
import {projectArgs} from '../profiles.mjs'
import {verifyAix} from '../aix-readback.mjs'
import {writeAssets} from '../assets.mjs'
import {inspectLayers} from '../inspect/aix-layers.mjs'
import {catalog,mergePacks,pin,planFor,profiles,transportManifest,version,wirePins} from './catalog.mjs'
import {bankModule,bankPath,layeredPage} from './pages.mjs'

const root=fileURLToPath(new URL('../../',import.meta.url))
const json=path=>JSON.parse(readFileSync(path))
const save=(path,data)=>writeFileSync(path,JSON.stringify(data)+'\n')
const cli=(...args)=>execFileSync(process.env.AIX_CLI||'aix',args,{cwd:root,encoding:'utf8'})

function packProject(out,name,lang,profile,app){
  const pkg=join(out,'aix',name+'.aix'),dest=join(out,'aix',name)
  const check=JSON.parse(cli('check',app,'--format','json'))
  assert.deepEqual(check.diagnostics,[])
  save(join(out,'checks',name+'.json'),check)
  cli('pack',app,'-o',pkg)
  const readback=verifyAix(pkg,app,dest)
  const agent=json(join(dest,'agent.json'))
  const manifest=json(join(dest,'META-INF/aix/manifest.json'))
  assert.equal(agent.version,version)
  return {name:name+'.aix',lang,version,profile,agent:agent.id,uuid:manifest.version,
    package_id:manifest.package_id,readback,...pin(readFileSync(pkg))}
}

function choose(list,filter){
  if(filter==='all')return list
  const values=filter.split(',')
  const result=list.filter(item=>values.includes(item))
  if(!result.length||result.length!==values.length)throw Error('Invalid or duplicate option: '+filter)
  return result
}

export function buildLayers(target,{profile='all',lang='all',base,identity=false,trace=false,browserCache=false,
    pack=false,defer=false,brQuality,gzipLevel}={}){
  if(process.env.MONO3D_LOCAL_GYM)throw Error('Only the public Gym catalog is supported')
  if(base!==undefined&&(!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}\/actions$/.test(base)||!new URL(base).port))
    throw Error('Expected an explicit local http://127.0.0.1:<port>/actions URL')
  const selected=choose(Object.values(profiles).map(v=>v[0]),profile)
  const languages=choose(['zh','en','ja','fr'],lang)
  const plans=Object.keys(profiles).filter(s=>selected.includes(profiles[s][0])).map(planFor)
  const out=resolve(target),actions=join(out,'actions')
  mkdirSync(out)
  try{
    for(const dir of pack?['projects','aix','checks']:['projects'])mkdirSync(join(out,dir))
    const merged=mergePacks(plans)
    const report=writeAssets(actions,merged,{http:true,brQuality,gzipLevel})
    const wire=wirePins(actions,merged.chunks.keys())
    save(join(actions,'manifest.json'),transportManifest(merged,wire))
    const records=[]
    for(const plan of plans){
      const manifest=catalog(plan,wire)
      const module=defer&&plan.kind!=='gym'?bankModule():null
      if(module)manifest.runtime={path:bankPath,encoding:'identity',...pin(module)}
      for(const locale of languages){
        const name=plan.stem+'-'+locale,app=join(out,'projects',name)
        execFileSync(process.execPath,projectArgs(plan.stem,plan.profile,app,locale),{cwd:root})
        const assets=join(app,'assets'),page=join(app,'pages/index/index.ink')
        if(module){
          mkdirSync(join(app,'lib'))
          writeFileSync(join(app,bankPath),module,{flag:'wx'})
        }
        if(plan.kind==='gym'){
          const motion=join(assets,'motion.wasm')
          assert.equal(readFileSync(motion).length,plan.meta.files.motion.bytes)
          unlinkSync(motion)
        }else{
          const path=join(assets,plan.name)
          assert(readFileSync(path).equals(plan.original),'Unexpected source kernel')
          writeFileSync(path,plan.core[plan.name])
        }
        const src=layeredPage(readFileSync(page,'utf8'),manifest,locale,{base,identity,trace,browserCache})
        writeFileSync(page,src)
        save(join(assets,'manifest.json'),manifest)
        if(base){
          const path=join(app,'app.json'),config=json(path)
          assert.equal(config.permissions,undefined)
          save(path,{...config,permissions:['INTERNET']})
        }
        if(pack)records.push(packProject(out,name,locale,plan.profile,app))
      }
    }
    if(pack){
      for(const key of ['name','agent','uuid','package_id','sha256'])
        assert.equal(new Set(records.map(r=>r[key])).size,records.length)
      save(join(out,'AIX.json'),records)
      writeFileSync(join(out,'aix/SHA256SUMS'),records.map(r=>r.sha256+'  '+r.name+'\n').join(''))
    }
    const {projects}=inspectLayers(out)
    return {...report,projects:projects.length,packages:records.length}
  }catch(error){
    // mkdirSync above guarantees this is our new output, never an old build.
    rmSync(out,{recursive:true,force:true})
    throw error
  }
}

const entryURL=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(import.meta.main??(entryURL&&(entryURL===import.meta.url||import.meta.resolve(entryURL)===import.meta.url))){
  const {positionals:[target,...extra],values}=parseArgs({allowPositionals:true,options:{
    profile:{type:'string'},lang:{type:'string'},base:{type:'string'},pack:{type:'boolean'},
    identity:{type:'boolean'},trace:{type:'boolean'},'browser-cache':{type:'boolean'},defer:{type:'boolean'},
    'br-quality':{type:'string'},'gzip-level':{type:'string'}}})
  if(!target?.trim()||extra.length)throw Error('node tools/aix-layers/build.mjs <new directory> [options]')
  const level=k=>values[k]===undefined?undefined:/^\d+$/.test(values[k])?Number(values[k]):NaN
  console.log(JSON.stringify(buildLayers(target,{...values,browserCache:values['browser-cache'],
    brQuality:level('br-quality'),gzipLevel:level('gzip-level')})))
}
