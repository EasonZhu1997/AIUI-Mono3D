import {templateDeck,templates} from './templates.js'
import {cubeFaces} from '../cube-lab/scene.js'

export function interactionLab(meta,files){
  const get=id=>document.getElementById(id),canvas=document.querySelector('canvas')
  const tabs=[...document.querySelectorAll('nav button')],angle=get('angle')
  const titles={jog:'慢跑',rope:'跳绳',boxing:'拳击',run:'慢跑',box:'拳击'}
  const help={
    coach:'点选动作，或向左转到 3° 停留 450 毫秒切到跳绳，向右则切到拳击。下方提示跟随动作时间。',
    tour:'点立方体的可见面，或从六面列表中查阅。转头后，准星在同一面停留 650 毫秒即可选中。',
    menu:'点画面里的按钮，或向左、右各转 3° 停留 450 毫秒选片。向左转到 8° 停留 300 毫秒可回到慢跑。转头只改变指向。'
  }
  const names={tap:'点击',confirm:'确认',yaw:'转头',dwell:'停留'}
  let name,buttons,paused=false,ready=false,aiming=false,serial=0
  function status(message,error=false){
    get('notice').textContent=message
    get('notice').classList.toggle('error',error)
  }
  function controls(){
    get('state').textContent=!ready?'载入中':paused?'已暂停':'播放中'
    get('actions').disabled=get('reset').disabled=!ready||paused
    get('save').disabled=get('pause').disabled=!ready
    get('pause').textContent=paused?'继续':'暂停'
    for(const b of buttons)b.disabled=!ready||paused
  }
  function mark(id){
    for(const b of buttons)b.setAttribute('aria-pressed',String(b.value===id))
  }
  function onEvent(e){
    if(e.type==='confirm'&&name==='tour'){
      const f=cubeFaces.find(face=>face.id===e.id)
      mark(f.id)
      get('cue').textContent=f.name+'  '+f.id
      status(names[e.source]+'选中'+f.name+'，单绿亮度 '+f.green+' / 255。')
    }
    if(e.type==='select'){
      mark(name==='menu'?templates.menu.triggers.find(t=>t.hotspot&&t.clip===e.clip).hotspot:e.clip)
      status((names[e.source]??'已')+'选中'+titles[e.clip]+'。')
    }
    if(e.type==='marker'){
      get('playing').textContent=titles[e.clip]
      get('cue').textContent=titles[e.clip]+' · 第 '+(e.cycle+1)+' 轮 · '+(e.id==='start'?'开始':'半程')
    }
  }
  function refresh(){
    const p=deck.player
    if(!p||!aiming)return
    const focus=p.focus
    for(const b of buttons)b.classList.toggle('focus',b.value===focus)
    get('progress').style.transform='scaleX('+p.dwellProgress+')'
  }
  const deck=templateDeck(canvas.getContext('2d'),{meta,read:id=>Uint8Array.from(atob(files[id]),c=>c.charCodeAt(0)),
    onEvent,onFrame:refresh,onError:error=>status(error.message,true)})
  function point(value){
    aiming=value
    deck.player?.setPointing(value)
    get('aim').hidden=!value||name!=='tour'
    get('progress').parentElement.hidden=!value||name==='coach'
    if(!value)for(const b of buttons)b.classList.remove('focus')
    refresh()
  }
  function center(){
    angle.value=0
    get('value').textContent='0°'
    point(false)
  }
  function turn(){
    if(!ready||paused)return
    point(true)
    const degrees=Number(angle.value),a=-degrees*Math.PI/360
    get('value').textContent=(degrees<0?'左 ':degrees>0?'右 ':'')+Math.abs(degrees)+'°'
    deck.player.simulate([0,Math.sin(a),0,Math.cos(a)])
  }
  function choose(b){
    if(!ready||paused)return
    point(false)
    const p=deck.player,id=b.value
    if(name==='coach')p.dispatch('key',templates.coach.triggers.find(t=>t.key&&t.clip===id).key)
    else if(name==='menu'){
      const h=templates.menu.hotspots.find(h=>h.id===id)
      p.dispatch('tap',{x:h.x+h.width/2,y:h.y+h.height/2})
    }else{
      p.dispatch('focus',id)
      p.dispatch('confirm')
    }
  }
  async function switchTo(tab){
    const owner=++serial
    name=tab.value
    ready=paused=false
    buttons=[]
    for(const t of tabs)t.setAttribute('aria-pressed',String(t===tab))
    get('choices').textContent=''
    get('targets').textContent=''
    get('menuNote').hidden=name!=='menu'
    get('playing').textContent=''
    get('title').textContent=tab.lastChild.textContent
    get('help').textContent=help[name]
    get('cue').textContent=name==='tour'?'六面导览':''
    const items=name==='tour'?cubeFaces:name==='menu'?templates.menu.hotspots:
      templates.coach.triggers.filter(t=>t.key).map(t=>({id:t.clip}))
    for(const item of items){
      const b=document.createElement('button')
      b.value=item.id
      b.textContent=item.name?item.name+' '+item.id:titles[item.id]
      b.onclick=()=>choose(b)
      if(name==='menu'){
        Object.assign(b.style,{left:item.x/480*100+'%',top:item.y/352*100+'%',
          width:item.width/480*100+'%',height:item.height/352*100+'%'})
        get('targets').appendChild(b)
      }else get('choices').appendChild(b)
      buttons.push(b)
    }
    mark(name==='coach'?'jog':name==='menu'?'run':null)
    center();controls();status('')
    try{
      if(!await deck.select(name)||owner!==serial)return
      ready=true
      point(false)
      controls()
      status(name==='tour'?'点击或转头，查看不同面的亮度。':'当前动作是慢跑。')
    }catch(error){
      if(owner!==serial)return
      get('state').textContent='加载失败'
      status(error.message,true)
    }
  }
  for(const tab of tabs)tab.onclick=()=>switchTo(tab)
  angle.oninput=turn
  get('reset').onclick=()=>{center();deck.player.recenter();status('朝向已回正。')}
  get('pause').onclick=()=>{
    paused=!paused
    center()
    deck.player.setPaused(paused)
    controls()
  }
  canvas.onclick=e=>{
    if(!ready||paused||name!=='tour')return
    point(false)
    const r=canvas.getBoundingClientRect()
    if(!deck.player.dispatch('tap',{x:(e.clientX-r.left)*480/r.width,y:(e.clientY-r.top)*352/r.height}))
      status('请点在立方体表面，避开棱线。')
  }
  document.addEventListener('keydown',e=>{
    if(!ready||paused||e.altKey||e.ctrlKey||e.metaKey||e.isComposing)return
    if(e.target!==angle&&(e.key==='ArrowLeft'||e.key==='ArrowRight')){
      e.preventDefault()
      angle.value=Number(angle.value)+(e.key==='ArrowLeft'?-1:1)
      turn()
    }else if(!e.repeat&&/^[1-6]$/.test(e.key))buttons[Number(e.key)-1]?.click()
  })
  get('save').onclick=()=>{
    const a=document.createElement('a')
    const json=JSON.stringify(templates[name],null,2)
    a.href=URL.createObjectURL(new Blob([json],{type:'application/json'}))
    a.download=name+'.json'
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),0)
  }
  if(document.hidden)deck.hide()
  document.addEventListener('visibilitychange',()=>{
    center()
    if(document.hidden)deck.hide()
    else deck.show()?.catch(error=>status(error.message,true))
  })
  window.addEventListener('pagehide',e=>{if(!e.persisted){serial++;deck.dispose()}})
  return switchTo(tabs[0])
}
