// Separate, local native distribution. No legacy profiles, identity imports,
// external models or private Gym inputs. Every project has a fresh agent ID.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {runInNewContext} from 'node:vm'
import {inkModelMinimum} from '../lib/ink-renderer.js'
import {buildInkProject,inkModel} from './ink-project.mjs'
import {packInkProject} from './ink-pack.mjs'
import {parseGlb} from './glb-audit.mjs'
import {tmpdir} from 'node:os'
import {compareFiles,inventory} from './dist-check.mjs'
import {verifyAix} from './aix-readback.mjs'
import {languages} from './profiles.mjs'

const scenes=['geometry','eye','360','gym','taichi','dynamic']
const shapes=['box','sphere','plane','line','point']
const catalog=JSON.parse(readFileSync(new URL('../examples/ink/ui.json',import.meta.url)))
const {version}=JSON.parse(readFileSync(new URL('../package.json',import.meta.url)))
const pageName='pages/index/index.ink'
const envelope='META-INF/aix/manifest.json'
const usage='node tools/distribute-native.mjs OUT [all|zh|en|fr|ja]'
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const publicText=text=>assert(!/(?:file:\/\/|\/(?:Users|Volumes|home|tmp|private|var|mnt)\/|[A-Za-z]:\\\\|Local review only|LOCAL-ONLY)/i.test(text),
  'Private path or local asset marker in native distribution')

// In addition to Ink animation and container checks, actually read positions
// and triangle indices from BIN. These public sources use float XYZ and u16.
export function inspectNativeModel(bytes){
  const {clips,warnings}=inkModel(bytes)
  const {json,bin}=parseGlb(bytes)
  publicText(JSON.stringify(json))
  assert(clips.length&&json.buffers[0].uri===undefined&&!json.images?.length)
  assert.equal(json.buffers[0].byteLength,bin.length)
  function attribute(index,type,componentType,width){
    const a=json.accessors[index],v=json.bufferViews[a.bufferView]
    assert(a.type===type&&a.componentType===componentType&&Number.isSafeInteger(a.count)&&a.count>0)
    const start=a.byteOffset??0,stride=v.byteStride??width
    assert(Number.isSafeInteger(start)&&start>=0&&Number.isSafeInteger(stride)&&stride>=width)
    assert(start+stride*(a.count-1)+width<=v.byteLength,'GLB accessor overrun')
    return {count:a.count,at:i=>(v.byteOffset??0)+start+i*stride}
  }
  let triangles=0
  for(const mesh of json.meshes)for(const p of mesh.primitives){
    const pos=attribute(p.attributes.POSITION,'VEC3',5126,12)
    const ix=attribute(p.indices,'SCALAR',5123,2)
    assert.equal(ix.count%3,0)
    let extent=false
    for(let i=0;i<ix.count;i++){
      const vertex=bin.readUInt16LE(ix.at(i))
      assert(vertex<pos.count,'GLB index out of range')
      const at=pos.at(vertex)
      for(let k=0;k<12;k+=4){
        const value=bin.readFloatLE(at+k)
        assert(Number.isFinite(value),'Invalid GLB position')
        if(value!==bin.readFloatLE(pos.at(0)+k))extent=true
      }
    }
    assert(extent,'Empty GLB geometry')
    triangles+=ix.count/3
  }
  assert(triangles>0)
  return {bytes:bytes.length,sha256:sha(bytes),triangles,clips,warnings}
}

// Exercise the exact page built here and byte-checked by the official Reader.
// This is a simulated host route check, never a claim of visible rendering.
function pageRoute(page,scene,lang,built){
  const script=page.match(/<script setup>([\s\S]*?)<\/script>/)?.[1]
  const markup=page.match(/<page>([\s\S]*?)<\/page>/)?.[1]?.replace(/<!--[\s\S]*?-->/g,'')
  assert(script&&markup&&!/<canvas\b|\.wasm\b|WebAssembly/i.test(page),'Expected native Ink page')
  const geometry=scene==='geometry',component=geometry?'geometry':'model'
  const tags=Array.from(markup.matchAll(/<(model|box|sphere|plane|line|point)\b/g),m=>m[1])
  assert.deepEqual(tags,geometry?shapes:['model'])
  if(geometry){
    for(const tag of shapes)assert(markup.includes('<'+tag+' ink:if="{{clip===\''+tag+'\'}}"'))
  }else{
    assert.match(markup,/<model\b[^>]*src="{{src}}"[^>]*animation-name="{{clip}}"/)
  }
  const logs=[]
  const host={navigator:{versions:{ink:'0.22.0'}},performance:{now:()=>0},
    console:{log:line=>{if(line.startsWith('MONO '))logs.push(JSON.parse(line.slice(5)))}}}
  const probe=script.replace('export default {','const page={')+'\n'+
    'page.setData=patch=>Object.assign(page.data,patch)\n'+
    'page.onLoad();page.onShow()\n'+
    'const loaded={...page.data};page.onUnload()\n'+
    'JSON.stringify({config,loaded})'
  const {config,loaded}=JSON.parse(runInNewContext(probe,host,{timeout:1000,
    contextCodeGeneration:{strings:false,wasm:false}}))
  const route=logs.find(row=>row[0]==='route')
  assert.deepEqual(route,['route','native','ink-'+component])
  assert.equal(config.scene,scene)
  assert.deepEqual(config.ui,catalog[lang])
  assert.deepEqual(config.items,built.items)
  assert(loaded.mounted&&!loaded.failed&&loaded.clip===config.items[0].clip&&loaded.src===config.items[0].src)
  assert.equal(built.renderer,route[1])
  assert.equal(built.component,component)
  assert.equal(built.reason,route[2])
  return {renderer:route[1],reason:route[2],component,tags}
}

function readPackage(project,scene,lang,built,proof){
  const get=name=>readFileSync(join(project+'.readback',name))
  const files=scene==='geometry'?[]:['assets/actor.glb']
  assert(!proof.files.some(file=>/\.wasm$/i.test(file)),'Unexpected Wasm payload')
  assert.deepEqual(proof.files,['AGENTS.md','LICENSE',envelope,'VERSION','agent.json','app.json',
    'assets/icon.png',pageName,...files].sort())
  for(const file of proof.files)if(!/\.(glb|png)$/.test(file))publicText(get(file).toString())
  const manifest=JSON.parse(get(envelope)),agent=JSON.parse(get('agent.json'))
  const uuid=get('VERSION').toString()
  assert.equal(agent.version,version)
  assert.equal(agent.name,'Mono3D Native '+scene+' '+lang.toUpperCase())
  assert.equal(agent.id,'develop.rokid.agent.'+manifest.agent_id)
  assert.equal(manifest.agent_id,readFileSync(join(project,'.aix/agent-id'),'utf8').trim())
  assert.equal(uuid,manifest.version)
  assert.equal(proof.engine,'>='+inkModelMinimum)
  assert.equal(proof.supports['0.21.1'],false)
  assert.equal(proof.supports['0.22.0'],true)
  const page=get(pageName),pageBytes=page.length
  assert(pageBytes>0&&pageBytes<=131072)
  const route=pageRoute(page.toString(),scene,lang,built)
  const models={},items=[]
  for(const file of files){
    const data=get(file),model=inspectNativeModel(data)
    assert.deepEqual(built.assets[file],{bytes:model.bytes,sha256:model.sha256})
    models[file]=model
    for(const clip of model.clips)items.push({src:'/'+file,clip})
  }
  if(scene==='geometry')for(const clip of shapes)items.push({src:'',clip})
  assert.deepEqual(built.items.map(({src,clip})=>({src,clip})),items)
  const data=readFileSync(project+'.aix')
  assert(data.length>0&&data.length===proof.bytes&&sha(data)===proof.sha256)
  return {scene,lang,version,...route,agent:agent.id,uuid,package_id:manifest.package_id,
    bytes:proof.bytes,sha256:proof.sha256,pageBytes,models,readback:proof}
}

export async function distributeNative(dest,filter='all',...extra){
  if(typeof dest!=='string'||!dest.trim()||dest.startsWith('-')||extra.length||
     filter!=='all'&&!languages.includes(filter))throw Error(usage)
  return nativeBatch(dest,{filter})
}

// Shared by dist:local and dist:native. Never trust paths or scripts from
// AIX.json. Verify against freshly generated sources without repacking.
export async function nativeBatch(dest,{filter='all',group='all',verify=false,ink='0.22.0'}={}){
  if(!['all','gym','taichi'].includes(group)||filter!=='all'&&!languages.includes(filter))
    throw Error('Unknown native group or locale')
  if(process.env.MONO3D_LOCAL_GYM)throw Error('Unset MONO3D_LOCAL_GYM for a public native distribution')
  const out=resolve(dest),records=[]
  if(verify){
    inventory(out)
    const scratch=mkdtempSync(join(tmpdir(),'mono3d-native-check-'))
    try{return await batch(scratch)}finally{rmSync(scratch,{recursive:true,force:true})}
  }
  return batch(out)

  async function batch(work){
    if(!verify)mkdirSync(out) // Never merge into an earlier distribution or follow an output symlink.
    for(const lang of filter==='all'?languages:[filter]){
      mkdirSync(join(work,lang))
      for(const scene of group==='all'?scenes:[group]){
        const stem='Mono3D-native-'+scene+'-'+lang,path=lang+'/'+stem,project=join(out,path)
        const generated=join(work,path)
        const built=await buildInkProject(generated,{scene,lang,renderer:'native',ink})
        assert.equal(built.scene,scene)
        assert.equal(built.renderer,'native')
        let proof
        if(verify){
          compareFiles(generated,project,true)
          const data=readFileSync(project+'.aix')
          const copy=generated+'.readback'
          proof={...verifyAix(project+'.aix',project,copy,built.engine),bytes:data.length,sha256:sha(data)}
          compareFiles(copy,project+'.readback')
        }else proof=packInkProject(project,built.engine)
        const record={name:stem+'.aix',file:path+'.aix',project:path,extracted:path+'.readback',
          ...readPackage(project,scene,lang,built,proof)}
        for(const key of ['file','name','agent','uuid','package_id','sha256'])
          assert(!records.some(r=>r[key]===record[key]),'Duplicate native '+key)
        records.push(record)
        console.log(record.file,record.reason,record.bytes)
      }
    }
    const manifest=JSON.stringify(records,null,2)+'\n'
    publicText(manifest)
    const sums=records.map(r=>r.sha256+'  '+r.file).concat(sha(manifest)+'  AIX.json')
    for(const [name,content] of Object.entries({'AIX.json':manifest,SHA256SUMS:sums.join('\n')+'\n'})){
      if(verify)assert.equal(readFileSync(join(out,name),'utf8'),content,'Stale '+name)
      else writeFileSync(join(out,name),content,{flag:'wx'})
    }
    if(verify){
      const expected=inventory(work).concat('AIX.json','SHA256SUMS',...records.map(r=>r.file))
      assert.deepEqual(inventory(out),expected.sort(),'Unexpected distribution files')
    }
    return records
  }
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)
  await distributeNative(...process.argv.slice(2))
