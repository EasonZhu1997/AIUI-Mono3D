// Local build only. Uses the installed official @yodaos-pkg/aix-cli 1.0.0.
import {mkdirSync,readFileSync,writeFileSync,copyFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {verifyAix} from './aix-readback.mjs'
import {writeAssets} from './assets.mjs'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
const read=f=>readFileSync(join(root,f))
const {version}=JSON.parse(read('package.json'))
const profiles=JSON.parse(read('tools/profiles.json'))
const [dest,filter='all',...rest]=process.argv.slice(2)
if(!dest?.trim()||rest.length||!['all','legacy','taichi','gym'].includes(filter))
  throw Error('npm run dist:local -- <new directory> [all|legacy|taichi|gym]')
const local=process.env.MONO3D_LOCAL_GYM
if(local&&filter!=='gym')throw Error('Local inputs require the isolated gym build')
const out=resolve(dest)
const include=key=>filter==='all'||filter===key
mkdirSync(out)
for(const dir of ['projects','aix','previews','checks','web'])mkdirSync(join(out,dir))
const node=(...args)=>execFileSync(process.execPath,args,{cwd:root})
const cli=(...args)=>execFileSync(process.env.AIX_CLI||'aix',args,{cwd:root,encoding:'utf8'})
const sha=f=>createHash('sha256').update(readFileSync(f)).digest('hex')
const records=[]
for(const [stem,[profile,kernel]] of Object.entries(profiles)){
  const tai=profile==='taichi',gym=profile==='gym'
  if(!include(gym?'gym':tai?'taichi':'legacy'))continue
  const assets=gym?gymAssets(local):null
  if(gym)writeAssets(join(out,'motions'),assets.pack,{http:true})
  for(const lang of ['zh','en','ja','fr']){
    const name=stem+(local?'-LOCAL-':'-')+lang,app=join(out,'projects',name)
    const pkg=join(out,'aix',name+'.aix'),preview=join(out,'previews',name+'.html')
    if(gym)node('tools/gym.mjs',app,lang)
    else if(tai)node('tools/taichi.mjs',app,lang)
    else node('tools/misa-360.mjs',...stem.startsWith('Misa-eye')?['--eye-v3']:[],app,lang,profile)
    const check=cli('check',app,'--format','json')
    writeFileSync(join(out,'checks',name+'.json'),check)
    assert.deepEqual(JSON.parse(check).diagnostics,[])
    cli('pack',app,'-o',pkg)
    cli('preview',pkg,'--html-out',preview)
    const agent=JSON.parse(readFileSync(join(app,'agent.json')))
    const config=JSON.parse(readFileSync(preview,'utf8').match(/id="aix-preview-config" type="application\/json">(.*?)<\/script>/s)[1])
    const state=config.initialState
    assert.equal(state.sourceKind,'aix-file')
    assert.equal(agent.version,version)
    assert.equal(agent.id,'develop.rokid.agent.'+readFileSync(join(app,'.aix/agent-id'),'utf8').trim())
    const files=Object.fromEntries(state.files.map(f=>[f.path,Buffer.from(f.base64,'base64')]))
    const manifest=JSON.parse(files['META-INF/aix/manifest.json'])
    assert.equal(state.version,manifest.version)
    assert.equal(agent.id,'develop.rokid.agent.'+manifest.agent_id)
    assert.equal(files.VERSION.toString(),state.version)
    for(const e of manifest.entries){
      if(e.path!=='VERSION')assert.deepEqual(files[e.path],readFileSync(join(app,e.path)))
      assert.equal(createHash('sha256').update(files[e.path]).digest('hex'),e.sha256)
    }
    if(gym){
      for(const [id,b] of Object.entries(assets.files))assert.deepEqual(files['assets/'+id+'.wasm'],b)
      assert.deepEqual(files['assets/word.png'],read('assets/brand/mono3d-dark.png'))
      const page=files['pages/index/index.ink'].toString()
      const ui=JSON.parse(read('examples/characters/misa-gym/ui.json'))
      assert(page.includes('const ui='+JSON.stringify(ui[lang])))
      assert(page.includes('const catalog='+JSON.stringify(assets.meta)))
    }else assert.deepEqual(files['assets/'+(tai?'taichi':'misa360')+'.wasm'],read('examples/characters/'+kernel))
    assert.deepEqual(files['assets/icon.png'],read('assets/brand/mark-128.png'))
    const readback=verifyAix(pkg,app,join(out,'aix',name))
    records.push({name:name+'.aix',lang,version,profile,kernel,agent:agent.id,uuid:state.version,
      readback,...gym?{gym:assets.meta}:{},
      package_id:manifest.package_id,bytes:readFileSync(pkg).length,sha256:sha(pkg),preview_sha256:sha(preview)})
    console.log(name,version,state.version,records.at(-1).bytes)
  }
}
for(const key of ['name','agent','uuid','package_id','sha256'])
  assert.equal(new Set(records.map(r=>r[key])).size,records.length)
writeFileSync(join(out,'AIX.json'),JSON.stringify(records,null,2)+'\n')
writeFileSync(join(out,'aix','SHA256SUMS'),records.map(r=>r.sha256+'  '+r.name+'\n').join(''))
if(!process.env.AIX_ONLY&&include('legacy')){
  node('examples/characters/misa-360/preview.mjs',join(out,'web','Misa-360.html'))
  node('examples/characters/misa-360/preview.mjs','--eye-v3',join(out,'web','Misa-eye-v3.html'))
}
if(!process.env.AIX_ONLY&&include('taichi'))node('tools/taichi.mjs','--html',join(out,'web','Misa-TaiChi.html'))
if(!process.env.AIX_ONLY&&include('gym'))node('tools/gym.mjs','--html',join(out,'web',local?'Misa-Gym-LOCAL.html':'Misa-Gym.html'))
copyFileSync(join(root,'LICENSE'),join(out,'LICENSE'))
copyFileSync(join(root,'examples/characters/misa-taichi/ASSETS.md'),join(out,'ASSETS.md'))
if(local)writeFileSync(join(out,'LOCAL-ONLY.txt'),'Imported assets for local review only. Do not redistribute.\n')
