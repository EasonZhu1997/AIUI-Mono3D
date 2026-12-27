import {openScene,editorScene} from './scene.js'

// This page is generated as a single script. makeReference is supplied by
// build.mjs, or returns null when the optional desktop backend is absent.
export function startEditor({profiles,assets,meshes,marks}){
  const el=id=>document.getElementById(id)
  const status=text=>{el('status').textContent=text}
  const error=text=>{el('error').textContent=text}
  let current,reference,activeScale=1
  function cpuOnly(){
    reference=null
    el('reference').hidden=true
    el('compare').classList.add('single')
    el('difference').textContent='Three.js 或 WebGL 2 不可用，已保留 CPU 实画和场景导出。'
  }
  try{reference=makeReference(el('gpu'),meshes)}catch{reference=null}
  if(!reference)cpuOnly()
  el('gpu').addEventListener('webglcontextlost',cpuOnly)

  function draw(frame){
    if(reference){
      try{reference(current.scene.layers[0].asset,frame)}catch{cpuOnly()}
    }
    el('time').value=frame.row
    el('row').textContent='F'+String(frame.row).padStart(3,'0')
    el('stamp').textContent=(frame.row/current.track.fps).toFixed(2)+' / '+
      (current.track.frames/current.track.fps).toFixed(2)+' s'
    const last=frame.hits.at(-1)
    if(last)el('cue').textContent=last.id+' · F'+last.row
  }
  function setPlaying(playing){
    current.player.setPaused(!playing)
    el('play').setAttribute('aria-pressed',String(playing))
    el('play').textContent=playing?'暂停':'播放'
  }
  function sync(){
    const {asset,clip}=current.scene.layers[0]
    el('asset').value=asset
    el('clip').value=clip
    el('scale').value=activeScale
    el('yaw').value=current.frame.view.yaw
    el('angle').textContent=+current.frame.view.yaw.toFixed(2)+'°'
  }
  function seek(row){
    setPlaying(false)
    current.seek(row)
    const last=current.markers.events.filter(e=>e.row<=row).at(-1)
    el('cue').textContent=last?last.id+' · F'+last.row:'—'
  }

  // Stage in a detached canvas. An invalid file or failed preload keeps the
  // previous player, visible pixels, frame, selection and export intact.
  async function load(scene,scale,keep=false){
    const meta=profiles[scale-1]
    const canvas=document.createElement('canvas')
    canvas.id='cpu'
    canvas.width=480*scale
    canvas.height=352*scale
    canvas.setAttribute('aria-label','CPU 运行时画面')
    const read=id=>Uint8Array.from(atob(assets[meta.files[id].sha256]),c=>c.charCodeAt(0))
    const old=current,playing=old&&!old.player.stats().paused
    el('editor').disabled=true
    error('')
    let next
    try{
      const data=editorScene(scene,meta),clip=data.layers[0].clip
      next=await openScene(canvas.getContext('2d'),data,{meta,read,events:marks[clip],
        onFrame:frame=>{if(current===next)draw(frame)},
        onError:()=>error('画帧失败，请重新选择动作。')})
      if(keep&&old?.track.id===clip)next.seek(old.frame.row)
    }catch{
      if(next)await next.player.dispose()
      error('无法加载场景。请使用本页支持的单角色、固定视角 JSON。')
      if(old)sync()
      el('editor').disabled=!old
      return
    }
    current=next
    activeScale=scale
    old?.player.dispose()
    el('cpu').replaceWith(canvas)
    el('size').textContent=canvas.width+' × '+canvas.height
    el('time').max=next.track.frames-1
    el('rate').textContent='源 '+next.track.fps+' fps'
    el('ticks').replaceChildren(...next.markers.events.map(({id,row})=>{
      const tick=document.createElement('i')
      tick.style.left=100*row/(next.track.frames-1)+'%'
      tick.title=id+' · F'+row
      return tick
    }))
    sync()
    seek(next.frame.row)
    if(keep&&playing)setPlaying(true)
    if(document.hidden)next.player.hide()
    el('editor').disabled=false
    status('')
  }
  function change(){
    load({camera:current.scene.camera,layers:[{asset:el('asset').value,clip:el('clip').value}]},
      Number(el('scale').value),true)
  }
  for(const id of ['asset','clip','scale'])el(id).onchange=change
  el('yaw').oninput=()=>{
    current.rotate(Number(el('yaw').value))
    el('angle').textContent=+Number(el('yaw').value).toFixed(2)+'°'
  }
  el('play').onclick=()=>setPlaying(current.player.stats().paused)
  el('time').oninput=()=>seek(Number(el('time').value))
  el('next').onclick=()=>{
    const event=current.markers.events.find(e=>e.row>current.frame.row)??current.markers.events[0]
    seek(event.row)
  }
  el('save').onclick=()=>{
    const json=JSON.stringify(current.scene,null,2)+'\n'
    const link=document.createElement('a')
    link.href=URL.createObjectURL(new Blob([json],{type:'application/json'}))
    const {asset,clip}=current.scene.layers[0]
    link.download=asset+'-'+clip+'.json'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),1000)
  }
  el('import').onclick=()=>el('file').click()
  el('file').onchange=async()=>{
    const file=el('file').files[0]
    el('file').value=''
    if(!file)return
    el('editor').disabled=true
    try{
      if(file.size>16384)throw RangeError('Large file')
      await load(JSON.parse(await file.text()),activeScale)
    }catch{
      error('无法读取文件。请选择不超过 16 KiB 的场景 JSON。')
      el('editor').disabled=false
    }
  }
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)current?.player.hide()
    else current?.player.show()
  })
  window.addEventListener('pagehide',e=>{if(!e.persisted)current?.player.dispose()})
  load({layers:[{asset:'original',clip:'jog'}]},1)
}
