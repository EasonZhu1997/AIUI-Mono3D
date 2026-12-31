// Offline check of a .glb against the AIUI 0.22 <model> export rules.
// Source: open.rokid.com/aiui/components/media-components/model (version=latest)
//   - self-contained glTF 2.0, meshes / buffers / textures embedded
//   - commonly used opaque materials, node T/R/S animation, skins
//   - animation interpolation STEP or LINEAR only
//   - no morph targets, no CUBICSPLINE
// Anything else (extensions, alpha blend, sparse accessors, external URIs,
// non-triangle modes) is reported as "unverified": the docs neither allow
// nor forbid it, so only a real device can settle it.
// Usage: node tools/glb-audit.mjs model.glb [more.glb] [--json]
import {readFileSync} from 'node:fs'
import {basename} from 'node:path'
import {pathToFileURL} from 'node:url'

export function parseGlb(bytes){
  const b=Buffer.from(bytes.buffer??bytes,bytes.byteOffset??0,bytes.byteLength)
  if(b.length<20||b.readUInt32LE(0)!==0x46546c67)throw Error('not a GLB (magic)')
  const version=b.readUInt32LE(4),total=b.readUInt32LE(8)
  if(version!==2)throw Error('GLB container version '+version)
  if(total!==b.length)throw Error('GLB length field '+total+' != file '+b.length)
  let json=null,bin=null
  for(let at=12;at+8<=b.length;){
    const size=b.readUInt32LE(at),type=b.readUInt32LE(at+4),start=at+8
    if(start+size>b.length)throw Error('chunk overruns file')
    if(type===0x4e4f534a&&!json)json=JSON.parse(b.toString('utf8',start,start+size))
    else if(type===0x004e4942&&!bin)bin=b.subarray(start,start+size)
    at=start+((size+3)&~3)
  }
  if(!json)throw Error('no JSON chunk')
  return {json,bin}
}

const MODES={0:'POINTS',1:'LINES',2:'LINE_LOOP',3:'LINE_STRIP',4:'TRIANGLES',5:'TRIANGLE_STRIP',6:'TRIANGLE_FAN'}

export function auditGlb(bytes,name='model.glb'){
  const {json:g,bin}=parseGlb(bytes)
  const fail=[],warn=[],info={}
  const add=(list,id,text)=>list.push({id,text})
  info.name=name
  info.bytes=bytes.byteLength
  info.generator=g.asset?.generator??null
  info.version=g.asset?.version??null
  if(info.version!=='2.0')add(fail,'version','asset.version is '+info.version+', glTF 2.0 required')
  // Self-contained: every buffer and image lives in the GLB BIN chunk.
  const external=[]
  for(const [i,x] of (g.buffers??[]).entries())if(x.uri!=null&&!/^data:/.test(x.uri))external.push('buffers['+i+'] '+x.uri)
  for(const [i,x] of (g.images??[]).entries())if(x.uri!=null&&!/^data:/.test(x.uri))external.push('images['+i+'] '+x.uri)
  if(external.length)add(fail,'external-uri','external resources: '+external.join(', '))
  if((g.buffers??[]).length>1||(g.buffers?.[0]&&g.buffers[0].uri==null&&!bin))
    add(warn,'buffers','multiple buffers or missing BIN chunk')
  // Required extensions are not on the supported list in the docs.
  info.extensionsUsed=g.extensionsUsed??[]
  info.extensionsRequired=g.extensionsRequired??[]
  if(info.extensionsRequired.length)
    add(fail,'extensions-required','extensionsRequired: '+info.extensionsRequired.join(', ')+' (docs list none as supported)')
  const optional=info.extensionsUsed.filter(x=>!info.extensionsRequired.includes(x))
  if(optional.length)add(warn,'extensions-used','extensionsUsed (not documented as supported): '+optional.join(', '))
  // Mesh features.
  let primitives=0,triangles=0,morph=0,nonTri=[],sparse=0
  const acc=g.accessors??[]
  for(const a of acc)if(a.sparse)sparse++
  for(const [mi,m] of (g.meshes??[]).entries()){
    if(m.weights)morph++
    for(const [pi,p] of m.primitives.entries()){
      primitives++
      const mode=p.mode??4
      if(mode!==4)nonTri.push('meshes['+mi+'].primitives['+pi+'] '+MODES[mode])
      else if(p.indices!=null)triangles+=acc[p.indices].count/3
      else triangles+=acc[p.attributes.POSITION].count/3
      if(p.targets?.length)morph++
    }
  }
  info.meshes=(g.meshes??[]).length
  info.primitives=primitives
  info.triangles=Math.round(triangles)
  info.nodes=(g.nodes??[]).length
  info.skins=(g.skins??[]).length
  info.joints=(g.skins??[]).reduce((s,x)=>s+x.joints.length,0)
  if(morph)add(fail,'morph-targets','morph targets present on '+morph+' mesh/primitive entries (not supported)')
  if(nonTri.length)add(warn,'primitive-mode','non-triangle primitives: '+nonTri.join(', '))
  if(sparse)add(warn,'sparse','sparse accessors: '+sparse)
  // Skin weight sets beyond JOINTS_0/WEIGHTS_0 are a common engine limit.
  let jointSets=0
  for(const m of g.meshes??[])for(const p of m.primitives)if(p.attributes.JOINTS_1!=null)jointSets++
  if(jointSets)add(warn,'joints-1','JOINTS_1/WEIGHTS_1 (more than 4 influences) on '+jointSets+' primitives')
  // Animations.
  const modes={},clips=[]
  for(const [ai,a] of (g.animations??[]).entries()){
    const paths={},interp={}
    let duration=0
    for(const s of a.samplers){
      const mode=s.interpolation??'LINEAR'
      interp[mode]=(interp[mode]??0)+1
      modes[mode]=(modes[mode]??0)+1
      const t=acc[s.input]
      if(t?.max?.[0]>duration)duration=t.max[0]
    }
    for(const c of a.channels)paths[c.target.path]=(paths[c.target.path]??0)+1
    clips.push({index:ai,name:a.name??null,channels:a.channels.length,paths,interpolation:interp,seconds:+duration.toFixed(3)})
    if(paths.weights)add(fail,'weights-channel','animation '+(a.name??ai)+' animates morph weights')
    if(interp.CUBICSPLINE)add(fail,'cubicspline','animation '+(a.name??ai)+' uses CUBICSPLINE')
    if(a.name==null||a.name==='')add(warn,'clip-name','animation '+ai+' has no name; animation-name cannot select it')
  }
  info.clips=clips
  info.interpolationTotals=modes
  // Materials. Docs: "common opaque materials".
  const mats=g.materials??[]
  info.materials=mats.map((m,i)=>({index:i,name:m.name??null,alphaMode:m.alphaMode??'OPAQUE',
    doubleSided:!!m.doubleSided,pbr:!!m.pbrMetallicRoughness,
    baseColorTexture:m.pbrMetallicRoughness?.baseColorTexture!=null,
    normalTexture:m.normalTexture!=null,emissive:!!m.emissiveFactor||m.emissiveTexture!=null,
    extensions:Object.keys(m.extensions??{})}))
  for(const m of info.materials){
    if(m.alphaMode==='BLEND')add(warn,'alpha-blend','material '+(m.name??m.index)+' uses alphaMode BLEND (docs: opaque materials)')
    if(m.alphaMode==='MASK')add(warn,'alpha-mask','material '+(m.name??m.index)+' uses alphaMode MASK')
    if(m.extensions.length)add(warn,'material-ext','material '+(m.name??m.index)+' uses '+m.extensions.join(', '))
  }
  const noMat=(g.meshes??[]).flatMap(m=>m.primitives).filter(p=>p.material==null).length
  if(noMat)add(warn,'default-material',noMat+' primitives have no material (default grey PBR)')
  info.textures=(g.textures??[]).length
  info.images=(g.images??[]).map((x,i)=>({index:i,mime:x.mimeType??null,bytes:x.bufferView!=null?g.bufferViews[x.bufferView].byteLength:null}))
  for(const x of info.images)if(x.mime&&!/^image\/(png|jpeg)$/.test(x.mime))
    add(warn,'image-format','image '+x.index+' is '+x.mime)
  info.imageBytes=info.images.reduce((s,x)=>s+(x.bytes??0),0)
  // Vertex attributes beyond what a single-colour pipeline needs.
  const attrs=new Set()
  for(const m of g.meshes??[])for(const p of m.primitives)for(const k of Object.keys(p.attributes))attrs.add(k)
  info.attributes=[...attrs].sort()
  info.cameras=(g.cameras??[]).length
  info.lights=(g.extensions?.KHR_lights_punctual?.lights??[]).length
  info.scenes=(g.scenes??[]).length
  return {info,fail,warn,ok:fail.length===0}
}

export function formatAudit({info,fail,warn,ok}){
  const out=[]
  out.push('# '+info.name+'  '+(ok?'PASS (documented rules)':'FAIL'))
  out.push('size '+info.bytes+' B, generator '+info.generator+', meshes '+info.meshes+', primitives '+info.primitives+
    ', triangles '+info.triangles+', nodes '+info.nodes+', skins '+info.skins+' ('+info.joints+' joints)')
  out.push('materials '+info.materials.length+', textures '+info.textures+', images '+info.images.length+' ('+info.imageBytes+' B)')
  out.push('clips: '+(info.clips.map(c=>(c.name??'#'+c.index)+' '+c.seconds+'s '+JSON.stringify(c.interpolation)).join('; ')||'none'))
  for(const x of fail)out.push('FAIL '+x.id+': '+x.text)
  for(const x of warn)out.push('WARN '+x.id+': '+x.text)
  return out.join('\n')
}

const entry=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(entry===import.meta.url){
  const args=process.argv.slice(2),json=args.includes('--json'),files=args.filter(a=>a!=='--json')
  if(!files.length)throw Error('usage: node tools/glb-audit.mjs model.glb [...] [--json]')
  const results=files.map(f=>auditGlb(readFileSync(f),basename(f)))
  console.log(json?JSON.stringify(results,null,2):results.map(formatAudit).join('\n\n'))
  process.exitCode=results.every(r=>r.ok)?0:1
}
