import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {PNG} from 'pngjs'
import {Group} from 'three'
import {bakeSequence,SequencePlayer} from '../../../lib/sequence.js'
import {turntable} from '../../../examples/glb-preview/turntable.js'
import {checkPage} from '../../../skills/aiui-mono3d/scripts/check-page.mjs'
import {bundleModules,checkInlinePage,checkOfflineScript,fitInkPage} from '../../bundle.mjs'
import {wrapSequence,wrapAsset} from '../../sequence-asset.mjs'
import {createScene} from '../scene.mjs'
import {importRoute,importedModel} from './native.mjs'
import {buildInkProject} from '../../ink-project.mjs'
import {packInkProject} from '../../ink-pack.mjs'
import {convert} from './mesh.mjs'
import {check,localPath,Problem} from './common.mjs'

const read=name=>readFileSync(new URL('../../../'+name,import.meta.url))
const {version}=JSON.parse(read('package.json'))
const template=name=>read('examples/glb-preview/'+name).toString('utf8')
const json=obj=>JSON.stringify(obj,null,2)+'\n'
const png=pixels=>PNG.sync.write({width:480,height:352,data:Buffer.from(pixels)})
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')

function project(files,report,payload,kernel){
  const live=!!kernel,orbit=!report.motion,folder=orbit?'aiui':'motion-aiui'
  const page=orbit?'preview.html':'motion.html'
  const name=orbit?'Mono3D Orbit':'Mono3D Clip'
  const modules=live?['lib/mono3d.js','lib/matrix.js','lib/lighting.js','examples/glb-preview/turntable.js']:['lib/sequence.js']
  const license=read('LICENSE').toString('utf8')
  const bundle='/*\n'+license.trim()+'\n*/\n'+bundleModules([...modules,'lib/host-submit.js'])
  const {data,offset}=live?wrapAsset(payload,'M3D'):wrapSequence(payload)
  check(WebAssembly.validate(data),'Invalid packed data')
  const {vertices,faces,budget}=report
  const scene=live?'return turntable(kernel,bytes,'+JSON.stringify({vertices,faces})+')':
    'const player=new SequencePlayer(bytes)\n  return {clip:'+!orbit+',seconds:player.count/player.fps,frame:t=>player.seek(Math.floor(t*player.count))}'
  const build=(src,arg='')=>'async function buildScene('+arg+'){\n  '+src+'\n  '+scene+'\n}'
  const embedded=(key,b)=>"const "+key+"=decode('"+Buffer.from(b).toString('base64')+"')\n  "
  const html=template('preview.html.in')
    .replace('MODE_LABEL',orbit?(live?'Live mesh · 360°':'Baked orbit · 360°'):'Baked clip '+report.motion.clip+' · fixed view')
    .replace('STATS_LABEL',faces+' triangles / '+budget+' target'+(report.overBudget?' · over budget':'')+
      ' &nbsp;·&nbsp; '+vertices+' vertices &nbsp;·&nbsp; 480 × 352')
    .replace('// ENGINE',()=>bundle+'\n'+build((live?embedded('kernel',kernel):'')+embedded('bytes',payload)))
  checkInlinePage(page,html)
  files.set(page,html)

  if(report.ink.renderer==='native')return
  const asset=live?'mesh.wasm':orbit?'orbit.wasm':'motion.wasm'
  const imports=['wx','../../assets/'+asset]
  let declarations="import asset from '../../assets/"+asset+"'"
  if(live){
    imports.push('../../assets/mono3d.wasm')
    declarations+="\nimport engine from '../../assets/mono3d.wasm'"
    files.set(folder+'/assets/mono3d.wasm',kernel)
  }
  const source=(live?'const kernel=await engine.arrayBuffer()\n  ':'')+
    'const bytes=new Uint8Array(await asset.arrayBuffer(),'+offset+')'
  const ink=fitInkPage(template('page.ink.in').replace('// ASSETS',declarations)
    .replace('// ENGINE',()=>bundle+'\n'+bundleModules(['lib/ink-gate.js'])+'\n'+build(source+'\n  if(inkBlocked(page,true))return','page')),folder)
  checkOfflineScript(ink.match(/<script setup>([\s\S]*?)<\/script>/)[1],folder,'module',imports)
  files.set(folder+'/pages/index/index.ink',ink)
  files.set(folder+'/assets/'+asset,data)
  const id=randomUUID()
  files.set(folder+'/.aix/agent-id',id+'\n')
  files.set(folder+'/assets/icon.png',read('assets/brand/mark-128.png'))
  files.set(folder+'/app.json',json({pages:['pages/index/index'],agentName:name,nativeVersion:version,engine:'>=0.20.0'}))
  files.set(folder+'/agent.json',json({id:'develop.rokid.agent.'+id,name,version}))
  files.set(folder+'/LICENSE',license)
}

async function motion(model,clip,files,report){
  const fps=24
  const duration=model.animations[clip].duration
  check(Number.isFinite(duration)&&Math.round(duration*fps)>=2&&duration<=30,
    'Expected at least two frames and at most 30 seconds. Trim the clip or use npm run bake:glb.')
  const {count,draw}=await createScene(model,{clip,fps,yaw:0,levels:11,scale:1})
  let first,changed=false
  const bytes=bakeSequence({count,fps,keyInterval:'auto',maxBytes:16*1024*1024,draw:i=>{
    const frame=draw(i)
    if(!first)first=frame.slice()
    else if(!changed&&Buffer.compare(first,frame)!==0)changed=true
    return frame
  }})
  check(changed,'Selected clip has no visible motion at 24 fps. Check the rig and animation binding.')
  const player=new SequencePlayer(bytes)
  files.set('motion.png',png(player.seek(0)))
  files.set('motion.m3s',bytes)
  report.motion={clip,fps,count,duration,bytes:bytes.length,sha256:sha(bytes),mode:'fixed-view replay'}
  project(files,report,bytes)
}

export async function build(bytes,out,options){
  if(options.renderingEnabled===false)throw new Problem('Ink rendering-disabled')
  out=localPath(out)
  let result
  try{result=await convert(bytes,options)}
  catch(e){
    if(e instanceof Problem)throw e
    throw new Problem('Malformed GLB structure or unsupported scene')
  }
  const {mesh,model,report}=result
  report.ink=importRoute(bytes,options)
  if(report.ink.renderer==='native'){
    report.local=true
    report.warnings.push('Local preview only. Source BIN may retain unused animation data and textures. Do not redistribute.')
  }
  report.sourceBytes=bytes.length
  report.sourceSha256=sha(bytes)
  report.meshBytes=mesh.length
  report.meshSha256=sha(mesh)
  const files=new Map([['mesh.bin',mesh]])
  const kernel=read('assets/mono3d.wasm')
  const live=report.orbit==='live'
  let scene,orbit
  if(live)scene=await turntable(kernel,mesh,report)
  else{
    // Keep texture cutouts in the displayed result. Spin about the bounds
    // center, even when the root is translated far from the world origin.
    const pivot=new Group()
    pivot.position.fromArray(report.center).negate()
    pivot.add(model.scene)
    try{
      const {draw,count}=await createScene({scene:pivot,animations:[]},{clip:0,fps:80,yaw:0,levels:11,scale:1})
      orbit=bakeSequence({count,draw,fps:16,keyInterval:'auto',maxBytes:16*1024*1024})
      files.set('orbit.m3s',orbit)
      const player=new SequencePlayer(orbit)
      scene={frame:t=>player.seek(Math.floor(t*count))}
    }catch{
      throw new Problem('Texture orbit bake failed. Check the images and 16 MiB sequence limit, or export geometry only.')
    }finally{
      pivot.remove(model.scene)
      model.scene.updateMatrixWorld(true)
    }
  }
  let best=0
  report.litPixels=[]
  for(let i=0;i<16;i++){
    const pixels=scene.frame(i/16)
    let lit=0
    for(let k=1;k<pixels.length;k+=4)if(pixels[k])lit++
    report.litPixels.push(lit)
    if(lit>best){
      best=lit
      report.posterYaw=i*22.5
      files.set('poster.png',png(pixels))
    }
  }
  check(best>0,'No visible pixels after projection')
  project(files,report,live?mesh:orbit,live?kernel:null)
  if(options.clip!==undefined){
    try{await motion(model,options.clip,files,report)}
    catch(e){
      if(e instanceof Problem)throw e
      throw new Problem('Animation bake failed. Check binding, textures and the 16 MiB sequence limit.')
    }
  }
  const folders=report.motion?['aiui','motion-aiui']:['aiui']
  const native=report.ink.renderer==='native'
  const models=new Map()
  if(native){
    try{
      models.set('aiui',importedModel(bytes,report.center))
      if(report.motion)models.set('motion-aiui',importedModel(bytes,report.center,options.clip))
    }catch{throw new Problem('Unsupported Ink model. Use --renderer wasm to preserve the original projection.')}
  }
  mkdirSync(out,{mode:0o700})
  for(const [file,data] of files){
    const path=join(out,file)
    mkdirSync(dirname(path),{recursive:true})
    writeFileSync(path,data,{flag:'wx'})
    if(/\.(ink|html)$/.test(file))check(checkPage(path,'stage').scale===1,'Unexpected canvas size')
  }
  for(const folder of folders){
    const project=join(out,folder)
    let engine='>=0.20.0'
    if(native){
      const built=await buildInkProject(project,{scene:'model',glb:models.get(folder),
        strictGreen:true,renderer:'native',ink:options.ink??'0.22.0',available:options.available,
        renderingEnabled:options.renderingEnabled,assetReady:options.assetReady})
      engine=built.engine
    }
    if(options.pack)(report.packages??={})[folder]=packInkProject(project,engine)
  }
  writeFileSync(join(out,'mesh.json'),json(report),{flag:'wx'})
  return report
}
