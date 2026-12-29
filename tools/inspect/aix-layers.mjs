// Local inspection of a complete opt-in build. Never execute packaged JS,
// Wasm or network input. Re-derive all layout and raw pins from this tree.
import assert from 'node:assert/strict'
import {existsSync,readFileSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {inspectAssets} from './assets.mjs'
import {parseJS} from '../bundle.mjs'
import {bankLoader,bankModule,bankPath,gymSources,usesNetwork} from '../aix-layers/pages.mjs'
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
  const source=readFileSync(join(dir,'pages/index/index.ink'),'utf8')
  assert(Buffer.byteLength(source)<=131072,'Layered Ink exceeds 128 KiB')
  const script=source.match(/<script setup>([\s\S]*?)<\/script>/)[1]
  const {body}=parseJS(script,plan.profile)
  function declaration(name){
    const matches=body.filter(n=>n.type==='VariableDeclaration'&&n.declarations.some(d=>d.id.name===name))
    assert.equal(matches.length,1,'Expected one '+name)
    assert.equal(matches[0].declarations.length,1)
    return matches[0]
  }
  // Establish the requested mode from the actual page, not the manifest
  // supplied with a potentially swapped deferred module.
  const slice=node=>script.slice(node.start,node.end)
  const options=declaration('motionOptions').declarations[0].init
  const settings=JSON.parse(slice(options.properties[1].argument))
  assert.equal(slice(options),'{wx,...'+JSON.stringify(settings)+'}','Action options')
  const network=usesNetwork(settings.base)
  assert.deepEqual(json(join(dir,'app.json')).permissions,network?['INTERNET']:undefined,'Action permissions')
  const gym=plan.kind==='gym'
  if(gym){
    const {layered}=gymSources(network)
    const anchor=body.find(n=>n.type==='FunctionDeclaration'&&n.id.name==='actionSource')
    const offset=layered.indexOf('function actionSource(')
    assert(anchor&&offset>=0&&anchor.start>=offset&&script.startsWith(layered,anchor.start-offset),'Gym action source')
  }else{
    assert(slice(declaration('loadBank'))===bankLoader(!!manifest.runtime,network,plan.profile),'Action loader')
  }
  if(manifest.runtime){
    assert.notEqual(plan.kind,'gym')
    const module=pin(bankModule(network))
    expected.runtime={path:bankPath,encoding:'identity',...module}
    exact(join(dir,'lib'),['actions.js'])
    assert.deepEqual(pin(readFileSync(join(dir,bankPath))),module,'Local action module')
  }else assert(!existsSync(join(dir,'lib')))
  assert.deepEqual(manifest,expected,'Asset version, chunks, offsets, codecs, digests or clips changed')
  exact(path,['manifest.json',...Object.keys(plan.core)])
  for(const {id,bytes,sha256} of expected.core)
    assert.deepEqual(pin(readFileSync(join(path,id))),{bytes,sha256},'Core mismatch: '+id)
  const pins=declaration(gym?'catalog':'motionPins').declarations[0].init
  assert.deepEqual(JSON.parse(slice(pins)),gym?plan.meta:clientPins(expected),'Runtime pins')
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
      const copy=join(root,'aix',name)
      inspectProject(copy,plan,wire)
      for(const file of ['app.json','pages/index/index.ink'])
        assert(readFileSync(join(copy,file)).equals(readFileSync(join(dir,name,file))),'Readback differs: '+file)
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
