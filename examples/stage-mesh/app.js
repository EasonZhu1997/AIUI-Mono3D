import {loadMono3D,workBytes,pixelBytes} from '../../lib/mono3d.js'
import {transform} from '../../lib/matrix.js'
import {createPlayback} from '../../lib/playback.js'
import {createMeshStage} from '../../lib/stage-mesh.js'
import {createVariantStage} from '../../lib/stage-variants.js'
import {trainingPair} from './scene.js'

export async function startStageMesh(files,groups){
  const find=id=>document.getElementById(id)
  const ctx=find('plane').getContext('2d')
  const read=id=>{
    if(Uint8Array.fromBase64)return Uint8Array.fromBase64(files[id])
    const encoded=atob(files[id]),bytes=new Uint8Array(encoded.length)
    for(let i=0;i<bytes.length;i++)bytes[i]=encoded.charCodeAt(i)
    return bytes
  }
  const arena={start:4096,end:65536},out=arena.end+workBytes(2)
  const pages=Math.ceil((out+pixelBytes)/65536)
  const core=await loadMono3D(read('stock'),new WebAssembly.Memory({initial:pages,maximum:pages}),arena.end,out)
  const hello=new Float32Array(read('hello').buffer),jog=new Float32Array(read('jog').buffer)
  let stage,loop,eye,paused=false,scene,mode='pair'
  const status=find('status')
  function error(e){find('error').textContent=e.message}
  function stop(){
    loop?.dispose()
    stage?.dispose()
    eye?.dispose()
    eye=stage=loop=scene=null
  }
  function build(){
    if(eye)stop()
    stage?.dispose()
    const {camera,layers}=scene=trainingPair(groups,hello,jog,{actors:mode==='solo'?1:2,
      distance:find('cross').checked ? .08 : .53,yaw:+find('yaw').value*Math.PI/180})
    // Leave headroom for both tracks throughout the full orbit.
    camera.matrix[7]=-1.07
    camera.focal=730
    stage=createMeshStage(ctx,{...arena,renderer:core,camera,layers,batch:find('batch').checked,
      scale:find('scale').checked?2:1})
    // Changing the projection or submission plan preserves the source time,
    // including the exact row currently held while paused.
    if(loop){loop.invalidate();return}
    loop=createPlayback({hz:40,continuous:true,draw:frame=>stage.draw(frame),onError:error,onSubmit(){
      const s=stage.stats()
      status.textContent=s.scale+'× 采样 · '+s.batch.drawsPerFrame+' 次 draw · 源帧 '+s.rows.join(' / ')
    }})
    if(paused)loop.setPaused(true)
    loop.play({count:150,fps:60})
  }
  function variantMode(){
    if(!eye){
      stop()
      eye=createVariantStage(ctx,{read,playback:{hz:40},surface:{exclusive:true,retained:true},
        warmMs:16,firstFrameMs:25,onError:error,
        onSubmit({row}){
          const v=eye.stats().variants
          status.textContent=v.key+' · 源帧 '+row+' · 首帧 '+v.firstMs.toFixed(2)+' ms · 实例命中 '+v.hits+
            ' · 预热 '+v.prepared+' 行 · 窄带上传 '+v.bandPuts+' 次'
        }})
      if(paused)eye.setPaused(true)
    }
    const spec={character:'eye-v3',kernel:mode,id:6,row:0,zoom:1.025,yaw:Math.PI/2}
    if(find('warm').checked)eye.prepare([spec])
    eye.play(spec)
  }
  function select(){
    mode=find('mode').value
    const variants=mode==='r2'||mode==='b'
    find('pairOptions').hidden=variants
    find('eyeOptions').hidden=!variants
    find('cross').disabled=mode==='solo'
    if(variants)variantMode()
    else build()
  }
  find('mode').onchange=select
  for(const id of ['batch','cross','scale'])find(id).onchange=build
  find('yaw').oninput=()=>{
    const angle=+find('yaw').value
    find('degrees').textContent=angle+'°'
    scene.camera.matrix=transform(0,-1.07,-5.6,0,angle*Math.PI/180)
    loop.invalidate()
  }
  find('reopen').onclick=()=>{stop();select()}
  find('replay').onclick=variantMode
  find('pause').onclick=()=>{
    paused=!paused
    const current=loop??eye
    current.setPaused(paused)
    find('pause').textContent=paused?'继续':'暂停'
  }
  addEventListener('pagehide',stop)
  addEventListener('pageshow',e=>{if(e.persisted)select()})
  select()
  find('controls').disabled=false
}
