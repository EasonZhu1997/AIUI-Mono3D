// Local build only. Uses the installed official @yodaos-pkg/aix-cli 1.0.0.
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {targetArgs,targetRenderer} from './ink-target.mjs'
import {verifyAix} from './aix-readback.mjs'
import {writeAssets} from './assets.mjs'
import {readProfiles,projectArgs,languages} from './profiles.mjs'
import {checkPlayer,compareFiles,inventory} from './dist-check.mjs'
import {bindReleaseId,identitySha256,releaseIds} from './dist-identity.mjs'
import {checkInlinePage} from './bundle.mjs'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'
import {report} from './bench-report.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
const read=f=>readFileSync(join(root,f))
const {version}=JSON.parse(read('package.json'))
const {rest:args,preview,pack,target}=targetArgs(process.argv.slice(2))
const verify=args.at(-1)==='--check'
if(verify)args.pop()
const skipPreview=args.at(-1)==='--no-preview'
if(skipPreview)args.pop()
const [dest,filter='all',...rest]=args
const usage='npm run dist:local -- <directory> [all|legacy|taichi|gym] [--renderer=auto|native|wasm] [--host=VERSION] [--identity-from AIX.json] [--no-preview] [--check]'
if(dest==='--help'&&process.argv.length===3){
  console.log(usage+'\nRequires local aix and Reader 1.0.0 (AIX_CLI or PATH). Default group is all.\n'+
    'With --renderer=auto, build standalone clip previews on 0.22. Omit for full legacy controls.\n'+
    'Only for public Mono3D updates: all --identity-from <v0.16.1 AIX.json> retains the pinned agent IDs.\n'+
    'Build in a new directory. Use --no-preview to skip the SDK registry lookup.\n'+
    'Append --check with the same options to verify an existing build offline without replacing it.')
  process.exit(0)
}
if(pack||!dest?.trim()||dest.startsWith('-')||!['all','legacy','taichi','gym'].includes(filter)||
   rest.length&&(rest.length!==2||rest[0]!=='--identity-from'||filter!=='all'||!rest[1].trim()))
  throw Error(usage)
const decision=targetRenderer({...target,scene:'model',requirements:{
  releaseIdentity:!!rest.length,legacyControls:!preview||filter==='legacy'}})
console.log('dist:local',decision.renderer,decision.reason)
if(decision.renderer==='native'){
  const {nativeBatch}=await import('./distribute-native.mjs')
  await nativeBatch(dest,{verify,group:filter,ink:target.ink})
}else{
const profiles=readProfiles()
const local=process.env.MONO3D_LOCAL_GYM
if(local&&filter!=='gym')throw Error('Local inputs require the isolated gym build')
const ids=rest.length?releaseIds(rest[1],profiles):null
const out=resolve(dest)
const include=key=>filter==='all'||filter===key
const node=(...args)=>execFileSync(process.execPath,args,{cwd:root})
const cli=(...args)=>execFileSync(process.env.AIX_CLI||'aix',args,{cwd:root,encoding:'utf8'})
const sha=f=>createHash('sha256').update(readFileSync(f)).digest('hex')
const records=[]

function release(work,stem,profile,kernel,lang,assets){
  const tai=profile==='taichi',gym=profile==='gym'
  const name=stem+(local?'-LOCAL-':'-')+lang,app=join(out,'projects',name)
  const pkg=join(out,'aix',name+'.aix'),preview=join(out,'previews',name+'.html')
  const generated=join(work,'projects',name),check=join(out,'checks',name+'.json')
  node(...projectArgs(stem,profile,generated,lang))
  if(ids&&!verify)bindReleaseId(generated,ids.get(name+'.aix'))
  if(verify)compareFiles(generated,app,true)
  const page=readFileSync(join(app,'pages/index/index.ink'),'utf8')
  checkPlayer(page,profile,lang,gym?Object.keys(assets.files):[tai?'taichi':'misa360'])
  if(!verify)writeFileSync(check,cli('check',app,'--format','json'),{flag:'wx'})
  assert.deepEqual(JSON.parse(readFileSync(check)).diagnostics,[])
  if(!verify)cli('pack',app,'-o',pkg)
  // The official Reader checks every entry against the project and the
  // manifest in both modes, even with no SDK preview available.
  const unpacked=join(work,'aix',name)
  const readback=verifyAix(pkg,app,unpacked)
  if(verify)compareFiles(unpacked,join(out,'aix',name))
  const files=Object.fromEntries(readback.files.map(file=>[file,readFileSync(join(unpacked,file))]))
  const manifest=JSON.parse(files['META-INF/aix/manifest.json'])
  if(!skipPreview){
    if(!verify)cli('preview',pkg,'--html-out',preview)
    const config=JSON.parse(readFileSync(preview,'utf8').match(/id="aix-preview-config" type="application\/json">(.*?)<\/script>/s)[1])
    const state=config.initialState
    assert.equal(state.sourceKind,'aix-file')
    assert.equal(state.version,manifest.version)
    assert.deepEqual(state.files.map(f=>f.path).sort(),readback.files)
    for(const f of state.files)assert(Buffer.from(f.base64,'base64').equals(files[f.path]),'Preview mismatch: '+f.path)
  }
  const agent=JSON.parse(files['agent.json'])
  if(ids)assert.equal(agent.id,ids.get(name+'.aix'),'Unexpected release identity: '+name)
  assert.equal(agent.version,version)
  assert.equal(agent.id,'develop.rokid.agent.'+readFileSync(join(app,'.aix/agent-id'),'utf8').trim())
  assert.equal(agent.id,'develop.rokid.agent.'+manifest.agent_id)
  if(gym){
    for(const [id,b] of Object.entries(assets.files))assert(files['assets/'+id+'.wasm'].equals(b),id)
    assert.deepEqual(files['assets/word.png'],read('assets/brand/mono3d-dark.png'))
    assert(page.includes('const catalog='+JSON.stringify(assets.meta)))
  }else assert(files['assets/'+(tai?'taichi':'misa360')+'.wasm'].equals(read('examples/characters/'+kernel)),kernel)
  assert.deepEqual(files['assets/icon.png'],read('assets/brand/mark-128.png'))
  records.push({name:name+'.aix',lang,version,profile,kernel,agent:agent.id,uuid:manifest.version,
    readback,...gym?{gym:assets.meta}:{},
    package_id:manifest.package_id,bytes:readFileSync(pkg).length,sha256:sha(pkg),preview_sha256:skipPreview?null:sha(preview)})
  console.log(name,version,manifest.version,records.at(-1).bytes)
  return name
}

function output(file,content){
  const path=join(out,file)
  if(verify)assert(readFileSync(path).equals(Buffer.from(content)),'Stale '+file)
  else writeFileSync(path,content,{flag:'wx'})
}

function distribute(work){
  for(const dir of ['projects','aix','previews','checks','web'])mkdirSync(join(work,dir))
  const names=[]
  for(const [stem,[profile,kernel]] of Object.entries(profiles)){
    if(!include(profile==='gym'?'gym':profile==='taichi'?'taichi':'legacy'))continue
    const assets=profile==='gym'?gymAssets(local):null
    if(assets)writeAssets(join(work,'motions'),assets.pack,{http:true})
    for(const lang of languages)names.push(release(work,stem,profile,kernel,lang,assets))
  }
  for(const key of ['name','agent','uuid','package_id','sha256'])
    assert.equal(new Set(records.map(r=>r[key])).size,records.length)
  for(const [dir,expected] of Object.entries({
    projects:names,checks:names.map(n=>n+'.json'),previews:skipPreview?[]:names.map(n=>n+'.html'),
    aix:[...names,...names.map(n=>n+'.aix'),...(verify?['SHA256SUMS']:[])]
  }))assert.deepEqual(readdirSync(join(out,dir)).sort(),expected.sort(),dir+' profile set')
  output('AIX.json',JSON.stringify(records,null,2)+'\n')
  output('aix/SHA256SUMS',records.map(r=>r.sha256+'  '+r.name+'\n').join(''))
  if(!process.env.AIX_ONLY&&include('legacy')){
    node('examples/characters/misa-360/preview.mjs',join(work,'web','Misa-360.html'))
    node('examples/characters/misa-360/preview.mjs','--eye-v3',join(work,'web','Misa-eye-v3.html'))
  }
  if(!process.env.AIX_ONLY&&include('taichi'))node('tools/taichi.mjs','--html',join(work,'web','Misa-TaiChi.html'))
  if(!process.env.AIX_ONLY&&include('gym'))node('tools/gym.mjs','--html',join(work,'web',local?'Misa-Gym-LOCAL.html':'Misa-Gym.html'))
  const web=readdirSync(join(work,'web'))
  for(const name of web)checkInlinePage(name,readFileSync(join(work,'web',name),'utf8'))
  if(verify){
    compareFiles(join(work,'web'),join(out,'web'))
    if(include('gym'))compareFiles(join(work,'motions'),join(out,'motions'))
  }
  output('LICENSE',read('LICENSE'))
  output('ASSETS.md',read('examples/characters/misa-taichi/ASSETS.md'))
  if(local)output('LOCAL-ONLY.txt','Imported assets for local review only. Do not redistribute.\n')
  // Keep AIX.json's array contract. Host and timestamp describe the original
  // build, so only compare its reproducible fields during a read-only check.
  const summary={filter,local:!!local,packages:records.length,aixOnly:!!process.env.AIX_ONLY,
    previews:!skipPreview,manifestSha256:sha(join(out,'AIX.json')),identitySha256:ids?identitySha256:null}
  if(verify){
    // Older builds always included previews and omitted this field.
    const saved={previews:true,identitySha256:null,...JSON.parse(readFileSync(join(out,'build.json')))}
    for(const [key,value] of Object.entries({format:1,benchmark:'dist-local',version,...summary}))
      assert.equal(saved[key],value,'build.json '+key)
    console.log('Verified',records.length,'local packages and',web.length,'standalone page'+(web.length===1?'':'s'))
  }else output('build.json',JSON.stringify(report('dist-local',summary),null,2)+'\n')
}

if(verify){
  inventory(out)
  const scratch=mkdtempSync(join(tmpdir(),'mono3d-dist-check-'))
  try{distribute(scratch)}finally{rmSync(scratch,{recursive:true,force:true})}
}else{
  mkdirSync(out)
  distribute(out)
}
}
