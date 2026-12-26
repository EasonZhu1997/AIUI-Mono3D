import {createStage} from '../../lib/stage.js'
import {probeTiming} from '../../lib/host-capabilities.js'
import {trainingStage} from './training.js'

export async function runTraining(meta,files){
  const ui=id=>document.getElementById(id),canvas=ui('plane'),ctx=canvas.getContext('2d')
  const names={jog:'慢跑',boxing:'拳击',rope:'跳绳'},codes={left:'A',right:'B'}
  const v=trainingStage.viewport
  // Borders and labels belong to the host. Stage never receives a clear,
  // transform, clipping path or full-screen image to restore them with.
  ctx.fillStyle='#09150f'
  ctx.fillRect(0,0,480,352)
  ctx.fillStyle='#a2dab1'
  ctx.font='11px monospace'
  ctx.fillText('A   MISA',14,18)
  ctx.fillText('B   BOXING',251,18)
  ctx.fillStyle='#64d892'
  for(const x of [11,239,467]){
    ctx.fillRect(x,22,2,6)
    ctx.fillRect(x,324,2,6)
  }
  ctx.fillStyle='#507f61'
  for(let x=12;x<=468;x+=12)ctx.fillRect(x,336,1,x%60?3:7)
  let hidden=false,paused=false
  function mark(id,clip){
    for(const b of ui(id).children)b.setAttribute('aria-pressed',String(b.value===clip))
  }
  const replay=location.hash==='#replay'
  let sampleMs=0
  const host=replay?{...probeTiming(),now:()=>sampleMs}:undefined
  const stage=createStage(ctx,{scene:trainingStage,meta,host,playback:{hz:40},
    read:id=>Uint8Array.from(atob(files[id]),c=>c.charCodeAt(0)),
    plugins:[{onEvent(e){
      if(e.type==='select'){
        mark(e.layer,e.clip)
        ui('live').textContent=codes[e.layer]+' 已切换到'+names[e.clip]+'。'
      }
    }}],onError:e=>{ui('error').textContent=e.message}})
  for(const {id,clip} of trainingStage.layers){
    for(const [value,title] of Object.entries(names)){
      const b=document.createElement('button')
      b.value=value
      b.textContent=title
      b.onclick=()=>stage.select(id,value)
      ui(id).append(b)
    }
    mark(id,clip)
  }
  function status(){
    ui('pause').disabled=ui('controls').disabled=hidden
    ui('pause').textContent=paused?'继续':'暂停'
    ui('hide').textContent=hidden?'显示画布':'隐藏画布'
    ui('cover').hidden=!hidden
    ui('status').textContent=hidden?'已隐藏':paused?'已暂停':'播放中'
  }
  function reset(){
    ui('angle').value=0
    ui('degree').textContent='0°'
  }
  function show(){reset();return stage.show()}
  ui('angle').oninput=()=>{
    const angle=Number(ui('angle').value),a=-angle*Math.PI/360
    ui('degree').textContent=(angle<0?'左 ':angle>0?'右 ':'')+Math.abs(angle)+'°'
    stage.simulate([0,Math.sin(a),0,Math.cos(a)])
  }
  ui('reset').onclick=()=>{reset();stage.recenter()}
  canvas.onkeyup=e=>stage.onKeyUp(e)
  ui('pause').onclick=()=>{paused=!paused;reset();stage.setPaused(paused);status()}
  ui('hide').onclick=async()=>{
    hidden=!hidden
    if(hidden)stage.hide()
    else if(!document.hidden)await show()
    status()
  }
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)stage.hide()
    else if(!hidden)void show()
  })
  window.addEventListener('pagehide',e=>{if(!e.persisted)stage.dispose()})
  if(!await show())throw Error('场景加载失败')
  status()
  if(replay){
    // Drive the real browser canvas with a deterministic series of sensor
    // samples. Live browser timer coverage is separate in offline-smoke.mjs.
    const read=()=>ctx.getImageData(0,0,480,352).data
    ui('angle').value=-3
    for(sampleMs=0;sampleMs<450;sampleMs+=25){
      ui('angle').oninput()
      if(stage.stats().layers[0].clip!=='jog')throw Error('停留提前触发')
    }
    ui('angle').oninput()
    if(stage.stats().layers[0].clip!=='rope')throw Error('转头停留失败')
    ui('pause').click()
    ui('left').children[1].click()
    if(stage.stats().layers[0].clip!=='boxing')throw Error('切换失败')
    canvas.dispatchEvent(new KeyboardEvent('keyup',{code:'Enter',cancelable:true}))
    if(stage.stats().layers[0].clip!=='jog')throw Error('按键失败')
    const before=read()
    ui('angle').value=3.5
    ui('angle').oninput()
    if(!read().some((v,i)=>before[i]!==v))throw Error('模拟旋转失败')
    const previous=stage.stats()
    await ui('hide').onclick()
    ctx.fillStyle='#673858'
    ctx.fillRect(v.x,v.y,v.width,v.height)
    await ui('hide').onclick()
    const next=stage.stats()
    if(next.calibration<=previous.calibration||next.submissions!==previous.submissions+1||
       !read().every((v,i)=>before[i]===v)||next.errors||ui('error').textContent)throw Error('恢复首帧错误')
    document.documentElement.dataset.test='passed'
    stage.dispose()
    ui('controls').disabled=ui('pause').disabled=ui('hide').disabled=true
    ui('status').textContent='首帧回放通过'
  }
}
