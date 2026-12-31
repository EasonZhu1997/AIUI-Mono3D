// Local, separate from the ordinary 32-package distribution. Each language
// gets its own intact project + archive even if the other verification fails.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash,randomUUID} from 'node:crypto'
import {cpSync,existsSync,mkdirSync,readFileSync,realpathSync,writeFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {dirname,join,resolve} from 'node:path'
import {build} from '../examples/native-3d/build.mjs'

const [dir,...extra]=process.argv.slice(2)
if(!dir?.trim()||extra.length||!process.env.AIX_CLI)
  throw Error('AIX_CLI=/path/to/aix node tools/check-native-3d.mjs <new-directory>')
const cli=realpathSync(process.env.AIX_CLI),dist=dirname(cli)
const {name,version}=JSON.parse(readFileSync(join(dist,'../package.json')))
assert.deepEqual([name,version],['@yodaos-pkg/aix-cli','1.0.0'])
const {AixReaderWasm,calculate_package_id}=createRequire(import.meta.url)(join(dist,'pkg/reader/aix_web.js'))
const out=resolve(dir),report={},failures=[]
mkdirSync(out)
const sha=b=>createHash('sha256').update(b).digest('hex')
const idPath=app=>join(app,'.aix/agent-id')
const prefix='develop.rokid.agent.'
const files=['LICENSE','agent.json','app.json','assets/Misa.glb','pages/index/index.ink']
function check(app){
  const sidecar=existsSync(idPath(app))?readFileSync(idPath(app),'utf8').trim():null
  const diagnostics=execFileSync(cli,['check',app,'--format','json'])
  writeFileSync(app+'.check.json',diagnostics,{flag:'wx'})
  assert.deepEqual(JSON.parse(diagnostics).diagnostics,[])
  const pkg=app+'.aix'
  execFileSync(cli,['pack',app,'-o',pkg])
  const bytes=readFileSync(pkg),reader=new AixReaderWasm(bytes)
  try{
    const get=k=>Buffer.from(reader.read_file(k))
    const envelope='META-INF/aix/manifest.json',manifest=JSON.parse(get(envelope))
    const agent=JSON.parse(get('agent.json')),config=JSON.parse(get('app.json'))
    assert.deepEqual(reader.list().map(e=>e.name).sort(),[...files,'VERSION',envelope].sort())
    assert.equal(manifest.format,'aix')
    assert.equal(manifest.package_id,calculate_package_id(manifest.entries))
    assert.deepEqual(manifest.entries.map(e=>e.path).sort(),[...files,'VERSION'].sort())
    for(const entry of manifest.entries){
      const data=get(entry.path)
      assert.equal(data.length,entry.size)
      assert.equal(sha(data),entry.sha256)
      if(entry.path!=='VERSION')assert(data.equals(readFileSync(join(app,entry.path))),entry.path)
    }
    assert.equal(config.nativeVersion,agent.version)
    assert.equal(config.agentName,agent.name)
    assert.equal(manifest.agent_id,reader.get_agent_id())
    assert.equal(manifest.version,reader.get_version())
    assert.equal(get('VERSION').toString(),reader.get_version())
    assert.deepEqual(config.pages,['pages/index/index'])
    const pages=reader.get_pages()
    assert.deepEqual(pages.map(p=>p.name),config.pages)
    const def=JSON.parse(get('pages/index/index.ink').toString().match(/<script def>(.*?)<\/script>/)[1])
    assert.deepEqual(def.schema.data,{})
    assert.deepEqual(pages[0].data_schema,def.schema.data)
    assert.deepEqual(pages[0].size,{width:480,height:352})
    assert.equal(config.engine,'>=0.22.0')
    assert.equal(reader.get_engine(),config.engine)
    assert.equal(manifest.engine,config.engine)
    const supports={}
    for(const v of ['0.19.0','0.20.0','0.21.1','0.22.0','0.22.1']){
      supports[v]=reader.supports_engine(v)
      assert.equal(supports[v],v.startsWith('0.22.'))
    }
    const pageBytes=get('pages/index/index.ink').length
    assert(pageBytes>0&&pageBytes<=131072)
    const result={sha256:sha(bytes),bytes:bytes.length,pageBytes,sidecar,agent:agent.id,reader:reader.get_agent_id(),
      uuid:manifest.version,packageId:manifest.package_id,engine:config.engine,supports}
    writeFileSync(app+'.reader.json',JSON.stringify(result,null,2),{flag:'wx'})
    assert.equal(agent.id,prefix+result.reader,'AIX identity mismatch')
    assert.equal(sidecar,result.reader,'missing or incorrect build-time identity')
    assert.equal(readFileSync(idPath(app),'utf8').trim(),sidecar)
    return result
  }finally{reader.free()}
}

for(const lang of ['zh','en']){
  try{
    const app=join(out,lang)
    build(app,lang)
    report[lang]=check(app)
    console.log('PASS',lang,report[lang])
  }catch(error){failures.push(lang);console.error('FAIL',lang,error)}
}
if(report.zh&&report.en){
  assert.notEqual(report.zh.agent,report.en.agent)
  // Pack an actual split-identity project. No generic pack error counts.
  const bad=join(out,'mismatch')
  cpSync(join(out,'zh'),bad,{recursive:true})
  const other=randomUUID()
  writeFileSync(idPath(bad),other+'\n')
  assert.throws(()=>check(bad),{code:'ERR_ASSERTION',operator:'strictEqual',message:/^AIX identity mismatch(?:\n|$)/,
    actual:report.zh.agent,expected:prefix+other})
  console.log('PASS rejected mismatched package identity')
}
assert.deepEqual(failures,[],'native-3d failures: '+failures.join(', '))
