// Build into a new directory, or check a previous run without replacing it.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {cpSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs'
import {dirname,join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {verifyAix} from './aix-readback.mjs'
import {identity,matrix,pin,prefix,sha} from './rg-identity.mjs'

const [original,digest,dest,flag,...rest]=process.argv.slice(2)
if(original&&digest==='--pin'&&!dest){
  console.log(pin(resolve(original)).digest)
  process.exit(0)
}
if(!original||!digest||!dest||flag&&flag!=='--check'||rest.length||!process.env.AIX_CLI)
  throw Error('AIX_CLI=... node tools/check-rg-packages.mjs <original-projects> <pin> <output> [--check]')
const source=resolve(original),out=resolve(dest),{ids}=pin(source,digest)
const cli=realpathSync(process.env.AIX_CLI)
const read=f=>JSON.parse(readFileSync(f))
const pkg=read(join(dirname(cli),'../package.json'))
assert.deepEqual([pkg.name,pkg.version],['@yodaos-pkg/aix-cli','1.0.0'])
const build=!flag
if(build){
  mkdirSync(out)
  for(const dir of ['projects','aix','checks'])mkdirSync(join(out,dir))
}
const root=mkdtempSync(join(tmpdir(),'rg-reader-'))
const records=[],failures=[]
const generate=fileURLToPath(new URL('rg-realtime.mjs',import.meta.url))
const index=join(out,'index.json')
const sidecar=dir=>join(dir,'.aix/agent-id')
function verify(item){
  const {key,name,subject,mode}=item,expected=ids[key]
  const app=join(out,'projects',key),archive=join(out,'aix',key+'.aix'),check=join(out,'checks',key+'.json')
  if(build)execFileSync(process.execPath,[generate,app,subject,mode,'--identity-from',join(source,key)])
  assert.equal(identity(app,name),expected,'wrong original identity')
  const uuid=expected.slice(prefix.length)
  assert.equal(readFileSync(sidecar(app),'utf8').trim(),uuid,'wrong packer identity')
  const diagnostics=execFileSync(cli,['check',app,'--format','json'])
  if(build)writeFileSync(check,diagnostics,{flag:'wx'})
  assert.deepEqual(read(check),JSON.parse(diagnostics))
  assert.deepEqual(read(check).diagnostics,[])
  if(build)execFileSync(cli,['pack',app,'-o',archive])
  const extracted=join(root,key)
  const result=verifyAix(archive,app,extracted)
  assert.equal(result.engine,'>=0.20.0')
  const manifest=read(join(extracted,'META-INF/aix/manifest.json'))
  assert.equal(manifest.agent_id,uuid)
  assert.equal(identity(extracted,name),expected)
  assert.equal(readFileSync(sidecar(app),'utf8').trim(),uuid)
  const page=readFileSync(join(extracted,'pages/index/index.ink'))
  assert(page.length>0&&page.length<=131072)
  const def=JSON.parse(page.toString().match(/<script def>(.*?)<\/script>/)[1])
  assert.deepEqual(def.schema.data,{})
  assert(page.includes('const requested='+JSON.stringify(mode)))
  assert(page.includes('>'+subject+' · {{mode}}'))
  const bytes=readFileSync(archive)
  return {key,agent:expected,reader:manifest.agent_id,version:manifest.version,
    packageId:manifest.package_id,bytes:bytes.length,sha256:sha(bytes),pageBytes:page.length}
}
try{
  for(const item of matrix){
    try{records.push(verify(item));console.log('PASS',item.key)}
    catch(e){failures.push(item.key);console.error('FAIL',item.key,e.message)}
  }
  assert.deepEqual(failures,[])
  assert.deepEqual(readdirSync(join(out,'aix')).sort(),matrix.map(x=>x.key+'.aix').sort())
  for(const key of ['agent','reader','version','packageId','sha256'])
    assert.equal(new Set(records.map(r=>r[key])).size,12,key)
  if(build)writeFileSync(index,JSON.stringify({digest,records},null,2)+'\n',{flag:'wx'})
  assert.deepEqual(read(index),{digest,records})
  // Give a real project the next project's UUID. It must pack successfully
  // and then fail the Reader's exact agent assertion, not an unrelated check.
  const [a,b]=records,bad=join(root,'split'),badPkg=bad+'.aix'
  cpSync(join(out,'projects',a.key),bad,{recursive:true})
  writeFileSync(sidecar(bad),b.reader+'\n')
  execFileSync(cli,['pack',bad,'-o',badPkg])
  assert.throws(()=>verifyAix(badPkg,bad,join(root,'negative')),{
    code:'ERR_ASSERTION',operator:'strictEqual',actual:a.agent,expected:b.agent})
  console.log('PASS rejected split RG identity')
}finally{rmSync(root,{recursive:true,force:true})}
