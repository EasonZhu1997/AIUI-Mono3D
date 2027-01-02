// Check the three unmodified starter layouts. Packing is local and opt-in.
// Never execute a script or Wasm supplied by the project being checked.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {lstatSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {parseArgs} from 'node:util'
import {checkOfflineScript} from './bundle.mjs'
import {tmpdir} from 'node:os'
import {createInkStarters} from './starter-projects.mjs'
import {inventory,compareFiles} from './dist-check.mjs'
import {inkModelMinimum} from '../lib/ink-renderer.js'
import {verifyAix} from './aix-readback.mjs'
import {checkStarterFiles,packDestination} from './starters/layout.mjs'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'

const {positionals:[root,...rest],values:{pack}}=parseArgs({
  allowPositionals:true,options:{pack:{type:'string'}}})
if(!root?.trim()||rest.length||pack!==undefined&&!pack.trim())
  throw Error('node tools/check-starter-projects.mjs <projects> [--pack <new directory>]')
const read=file=>readFileSync(new URL('../'+file,import.meta.url))
const {version}=JSON.parse(read('package.json'))
const assets={static:()=>({}),cube:()=>({mono3d:read('assets/mono3d.wasm')}),gym:()=>gymAssets().files}
const ids=new Set()
const report={}
inventory(root)
const first=JSON.parse(readFileSync(resolve(root,'static/app.json')))
const native=first.engine==='>='+inkModelMinimum
if(native){
  // Do not execute the input. Compare the whole layout to fresh public
  // output, including the exact GLBs, generated script and markup.
  const lang=first.agentName.split(' ').at(-1).toLowerCase()
  const scratch=mkdtempSync(join(tmpdir(),'mono3d-starter-'))
  try{
    const ref=join(scratch,'projects')
    await createInkStarters(ref,lang)
    assert.deepEqual(inventory(root),inventory(ref))
    for(const kind of Object.keys(assets))compareFiles(join(ref,kind),resolve(root,kind),true)
  }finally{rmSync(scratch,{recursive:true,force:true})}
}
for(const [kind,load] of Object.entries(assets)){
  const dir=resolve(root,kind)
  assert(lstatSync(dir).isDirectory())
  const modules=native?{}:load()
  if(!native)checkStarterFiles(dir,kind,modules)
  const bytes=path=>readFileSync(join(dir,path))
  const id=bytes('.aix/agent-id').toString().trim()
  assert.match(id,/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/)
  assert(!ids.has(id),'Duplicate starter ID')
  ids.add(id)
  const agent=JSON.parse(bytes('agent.json'))
  assert.equal(agent.id,'develop.rokid.agent.'+id)
  assert.equal(agent.version,version)
  assert(agent.name.trim())
  assert.deepEqual(JSON.parse(bytes('app.json')),{pages:['pages/index/index'],agentName:agent.name,
    nativeVersion:version,engine:first.engine})
  assert(bytes('LICENSE').length&&bytes('assets/icon.png').length)
  const page=bytes('pages/index/index.ink').toString()
  const scripts=[...page.matchAll(/<script setup>([\s\S]*?)<\/script>/g)]
  assert.equal(scripts.length,1,kind+' setup')
  if(native){
    const component=kind==='cube'?'box':'model'
    assert(page.includes('<'+component+' ')&&!/\.wasm|<canvas/.test(page))
    report[kind]={version,renderer:'native',component,packed:false}
    continue
  }
  assert.equal(first.engine,'>=0.20.0')
  assert.match(page,/<canvas id="stage" [^>]*width="480" height="352"/)
  const imports=['wx']
  for(const [name,source] of Object.entries(modules)){
    const file='assets/'+name+'.wasm',data=bytes(file)
    assert(WebAssembly.validate(data)&&data.equals(source),kind+' stale or invalid '+file)
    imports.push('../../'+file)
  }
  const {body}=checkOfflineScript(scripts[0][1],kind,'module',imports)
  assert.deepEqual(body.filter(n=>n.type==='ImportDeclaration').map(n=>n.source.value).sort(),imports.sort())
  assert.equal(body.filter(n=>n.type==='ExportDefaultDeclaration').length,1)
  report[kind]={version,modules:Object.keys(modules),packed:false}
}
if(pack){
  const out=packDestination(root,pack)
  mkdirSync(out)
  const cli=(...args)=>execFileSync(process.env.AIX_CLI||'aix',args,{encoding:'utf8'})
  for(const [kind,result] of Object.entries(report)){
    const dir=resolve(root,kind),pkg=join(out,kind+'.aix')
    const check=cli('check',dir,'--format','json')
    writeFileSync(join(out,kind+'.json'),check,{flag:'wx'})
    assert.deepEqual(JSON.parse(check).diagnostics,[])
    cli('pack',dir,'-o',pkg)
    const {files,supports}=verifyAix(pkg,dir,join(out,kind),first.engine)
    const data=readFileSync(pkg)
    Object.assign(result,{packed:true,readBack:files.length,supports,bytes:data.length,
      sha256:createHash('sha256').update(data).digest('hex')})
  }
  writeFileSync(join(out,'SHA256SUMS'),Object.entries(report).map(([kind,result])=>
    result.sha256+'  '+kind+'.aix\n').join(''),{flag:'wx'})
}
console.log(JSON.stringify(report,null,2))
