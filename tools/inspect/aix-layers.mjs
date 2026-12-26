// Local inspection of a complete opt-in build. Never execute packaged JS,
// Wasm or network input. Re-derive all layout and raw pins from this tree.
import assert from 'node:assert/strict'
import {existsSync,readFileSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {inspectAssets} from './assets.mjs'
import {parseJS} from '../bundle.mjs'
import {bankModule,bankPath,deferredBank} from '../aix-layers/pages.mjs'
import {catalog,clientPins,mergePacks,pin,planFor,profiles,suffixes,transportManifest,
  version,wirePins} from '../aix-layers/catalog.mjs'

const json=path=>JSON.parse(readFileSync(path))
function exact(directory,names){
  assert.deepEqual(readdirSync(directory).sort(),names.sort(),directory+' unexpected or missing entry')
}

export function inspectProject(dir,plan,wire){
  const path=join(dir,'assets')
  const manifest=json(join(path,'manifest.json'))
  const expected=catalog(plan,wire)
  if(manifest.runtime){
    assert.notEqual(plan.kind,'gym')
    expected.runtime={path:bankPath,encoding:'identity',...pin(bankModule())}
    exact(join(dir,'lib'),['actions.js'])
    assert.deepEqual(pin(readFileSync(join(dir,bankPath))),pin(bankModule()),'Local action module')
  }else assert(!existsSync(join(dir,'lib')))
  assert.deepEqual(manifest,expected,'Asset version, chunks, offsets, codecs, digests or clips changed')
  exact(path,['manifest.json',...Object.keys(plan.core)])
  for(const {id,bytes,sha256} of expected.core)
    assert.deepEqual(pin(readFileSync(join(path,id))),{bytes,sha256},'Core mismatch: '+id)
  const source=readFileSync(join(dir,'pages/index/index.ink'),'utf8')
  const script=source.match(/<script setup>([\s\S]*?)<\/script>/)[1]
  assert.equal(script.includes(deferredBank),!!manifest.runtime)
  const gym=plan.kind==='gym',key=gym?'catalog':'motionPins'
  const declarations=parseJS(script,plan.profile).body.filter(n=>n.type==='VariableDeclaration')
    .flatMap(n=>n.declarations).filter(n=>n.id.name===key)
  assert.equal(declarations.length,1,'Expected one '+key)
  const {start,end}=declarations[0].init
  assert.deepEqual(JSON.parse(script.slice(start,end)),gym?plan.meta:clientPins(expected),'Runtime pins')
  assert(!script.includes('../../assets/motion.wasm'))
  return {profile:plan.profile,coreBytes:expected.core.reduce((n,a)=>n+a.bytes,0),
    optionalBytes:expected.assets.reduce((n,a)=>n+a.bytes,0),clips:expected.clips.length}
}

export function inspectLayers(root){
  const dir=join(root,'projects'),actions=join(root,'actions')
  const names=readdirSync(dir)
  const selected=Object.keys(profiles).filter(stem=>names.some(name=>name.slice(0,-3)===stem))
  const plans=new Map(selected.map(stem=>[stem,planFor(stem)]))
  const merged=mergePacks(plans.values())
  assert(merged.chunks.size,'No profiles')
  const wire=wirePins(actions,merged.chunks.keys())
  exact(actions,['manifest.json',...Object.keys(wire).flatMap(hash=>
    Object.values(suffixes).map(suffix=>hash+'.bin'+suffix))])
  assert.deepEqual(json(join(actions,'manifest.json')),transportManifest(merged,wire),'Action transport pins')
  const report=inspectAssets(actions,version,{http:true})
  const packed=existsSync(join(root,'AIX.json'))
  const records=packed?json(join(root,'AIX.json')):[]
  if(packed)assert.deepEqual(records.map(r=>r.name).sort(),names.map(name=>name+'.aix').sort())
  const projects=names.map(name=>{
    assert.match(name,/-(en|zh|ja|fr)$/)
    const plan=plans.get(name.slice(0,-3))
    assert(plan,'Unexpected profile '+name)
    const stats=inspectProject(join(dir,name),plan,wire)
    if(packed){
      const record=records.find(r=>r.name===name+'.aix')
      assert.equal(record.version,version)
      assert.deepEqual(pin(readFileSync(join(root,'aix',record.name))),{bytes:record.bytes,sha256:record.sha256})
      inspectProject(join(root,'aix',name),plan,wire)
    }
    return {name,...stats}
  })
  return {version,packed,projects,...report}
}

const entryURL=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(import.meta.main??(entryURL&&(entryURL===import.meta.url||import.meta.resolve(entryURL)===import.meta.url))){
  if(process.argv.length!==3)throw Error('node tools/inspect/aix-layers.mjs <layered build>')
  console.log(JSON.stringify(inspectLayers(process.argv[2]),null,2))
}
