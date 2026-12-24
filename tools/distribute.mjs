// Local build only. Uses the installed official @yodaos-pkg/aix-cli 1.0.0.
import {mkdirSync,readFileSync,writeFileSync,copyFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'

const root=fileURLToPath(new URL('../',import.meta.url))
const read=f=>readFileSync(join(root,f))
const {version}=JSON.parse(read('package.json'))
const profiles=JSON.parse(read('tools/profiles.json'))
const [dest,filter='all',...rest]=process.argv.slice(2)
if(!dest?.trim()||rest.length||!['all','legacy','taichi'].includes(filter))
  throw Error('npm run dist:local -- <new directory> [all|legacy|taichi]')
const out=resolve(dest)
mkdirSync(out)
for(const dir of ['projects','aix','previews','checks','web'])mkdirSync(join(out,dir))
const node=(...args)=>execFileSync(process.execPath,args,{cwd:root})
const cli=(...args)=>execFileSync(process.env.AIX_CLI||'aix',args,{cwd:root,encoding:'utf8'})
const sha=f=>createHash('sha256').update(readFileSync(f)).digest('hex')
const records=[]
for(const [stem,[profile,kernel]] of Object.entries(profiles)){
  const tai=profile==='taichi'
  if(filter!=='all'&&tai!==(filter==='taichi'))continue
  for(const lang of ['zh','en','ja','fr']){
    const name=stem+'-'+lang,app=join(out,'projects',name)
    const pkg=join(out,'aix',name+'.aix'),preview=join(out,'previews',name+'.html')
    if(tai)node('tools/taichi.mjs',app,lang)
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
    assert.deepEqual(files['assets/'+(tai?'taichi':'misa360')+'.wasm'],read('examples/characters/'+kernel))
    assert.deepEqual(files['assets/icon.png'],read('assets/brand/mark-128.png'))
    records.push({name:name+'.aix',lang,version,profile,kernel,agent:agent.id,uuid:state.version,
      package_id:manifest.package_id,bytes:readFileSync(pkg).length,sha256:sha(pkg),preview_sha256:sha(preview)})
    console.log(name,version,state.version,records.at(-1).bytes)
  }
}
for(const key of ['name','agent','uuid','package_id','sha256'])
  assert.equal(new Set(records.map(r=>r[key])).size,records.length)
writeFileSync(join(out,'AIX.json'),JSON.stringify(records,null,2)+'\n')
writeFileSync(join(out,'aix','SHA256SUMS'),records.map(r=>r.sha256+'  '+r.name+'\n').join(''))
if(!process.env.AIX_ONLY&&filter!=='taichi'){
  node('examples/characters/misa-360/preview.mjs',join(out,'web','Misa-360.html'))
  node('examples/characters/misa-360/preview.mjs','--eye-v3',join(out,'web','Misa-eye-v3.html'))
}
if(!process.env.AIX_ONLY&&filter!=='legacy')node('tools/taichi.mjs','--html',join(out,'web','Misa-TaiChi.html'))
copyFileSync(join(root,'LICENSE'),join(out,'LICENSE'))
