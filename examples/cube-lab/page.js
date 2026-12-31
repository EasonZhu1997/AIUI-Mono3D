import {cubeFaces,openCube} from './scene.js'

export function cubeLab(bytes){
  const get=s=>document.querySelector(s)
  const canvas=get('canvas'),ctx=canvas.getContext('2d')
  const title=get('#title'),description=get('#description')
  const intro=title.textContent,explain=description.textContent
  const buttons=new Map(),seen=new Set()
  const cells=[[2,2],[4,2],[3,2],[1,2],[2,1],[2,3]]
  let player,ticket=0,aiming,paused,selected,lastFocus
  for(const [i,face] of cubeFaces.entries()){
    const button=document.createElement('button'),code=document.createElement('small')
    code.textContent=button.dataset.face=face.id
    button.append(face.name,code)
    button.style.gridColumn=cells[i][0]
    button.style.gridRow=cells[i][1]
    button.onclick=()=>{
      if(!player)return
      useGaze(false)
      player.dispatch('focus',face.id)
      player.dispatch('confirm')
    }
    buttons.set(face.id,button)
    get('.net').append(button)
  }
  function refresh(){
    const focus=player.focus
    if(focus!==lastFocus){
      for(const [id,button] of buttons)button.classList.toggle('focus',focus===id)
      lastFocus=focus
    }
    if(aiming)get('#ring').style.strokeDashoffset=100*(1-player.dwellProgress)
  }
  function display(){
    const held=paused||!!selected
    get('#pause span').textContent=held?'继续':'暂停'
    get('#pause path').setAttribute('d',held?'M6 4v16l13-8Z':'M8 5v14M16 5v14')
    get('.reading').classList.toggle('still',held)
    get('#state').textContent=held?'已暂停':'旋转中'
    get('.stage').classList.toggle('aiming',aiming)
    get('#tap').setAttribute('aria-pressed',!aiming)
    get('#gaze').setAttribute('aria-pressed',aiming)
    get('#target').toggleAttribute('hidden',!aiming||held)
    get('#hint').textContent=aiming&&!held?
      '在画面上移动鼠标或拖动手指来模拟转头。中心准星在同一面停留 650 毫秒即可选中。':
      '点击立方体的可见面，或从展开图查阅任意一面。小圆点标记已观察的面。'
    for(const [id,button] of buttons){
      button.classList.toggle('seen',seen.has(id))
      button.setAttribute('aria-pressed',selected===id)
    }
    get('#count').textContent='已点亮 '+seen.size+' / 6'
    get('#back').hidden=get('#meter').hidden=!selected
    if(!selected){title.textContent=intro;description.textContent=explain}
    refresh()
  }
  function useGaze(enabled){
    aiming=enabled
    player.setPointing(enabled)
    if(!enabled)player.simulate([0,0,0,1])
    display()
  }
  function choose(id,source){
    const index=cubeFaces.findIndex(face=>face.id===id)
    const face=cubeFaces[index],other=cubeFaces[index^1]
    selected=id
    seen.add(id)
    player.setPaused(true)
    title.textContent=face.name+'　'+id
    const how=source==='dwell'?'停留选中':source==='tap'?'点中可见面':'展开图查阅'
    description.textContent=how+'。这个面的局部法线指向 '+id+'，与'+other.name+'（'+other.id+'）相对。单绿亮度为 '+face.green+' / 255。'
    get('#meter div').style.width=face.green/255*100+'%'
    useGaze(false)
  }
  function back(){
    selected=null
    // Returning from a detail should not dwell on the same face again.
    useGaze(false)
    player.setPaused(paused)
    canvas.focus({preventScroll:true})
  }
  function toggle(){
    if(!player)return
    if(selected){paused=false;player.dispatch('back');return}
    paused=!paused
    player.setPaused(paused)
    display()
  }
  function changeMode(value){
    if(!player)return
    if(selected)player.dispatch('back')
    if(value&&paused)toggle()
    useGaze(value)
    canvas.focus({preventScroll:true})
  }
  get('#pause').onclick=toggle
  get('#back').onclick=()=>player?.dispatch('back')
  get('#tap').onclick=()=>changeMode(false)
  get('#gaze').onclick=()=>changeMode(true)
  canvas.onclick=e=>{
    if(!player||aiming)return
    const r=canvas.getBoundingClientRect()
    player.dispatch('tap',{x:(e.clientX-r.left)*480/r.width,y:(e.clientY-r.top)*352/r.height})
  }
  canvas.onpointermove=e=>{
    if(!player||!aiming||paused)return
    const r=canvas.getBoundingClientRect()
    // Pure yaw and pitch about a fixed eye. A finger cannot move the camera.
    const y=((e.clientX-r.left)/r.width-.5)*.15
    const x=((e.clientY-r.top)/r.height-.5)*.12
    const sx=Math.sin(x),cx=Math.cos(x),sy=Math.sin(y),cy=Math.cos(y)
    player.simulate([sx*cy,cx*sy,-sx*sy,cx*cy])
  }
  document.addEventListener('keydown',e=>{
    if(!player||e.altKey||e.ctrlKey||e.metaKey)return
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      if(selected){
        const from=selected
        player.dispatch('back')
        player.dispatch('focus',from)
      }
      useGaze(false)
      player.dispatch('swipe',e.key==='ArrowLeft'?-1:1)
      canvas.focus({preventScroll:true})
      refresh()
    }else if(e.key==='Escape')player.dispatch('back')
    else if(e.target.closest('button'))return
    else if(e.key==='Enter')player.dispatch('confirm')
    else if(e.key===' '){if(!e.repeat)toggle()}
    else return
    e.preventDefault()
  })
  function leave(){
    ticket++
    player?.dispose()
    player=null
    ctx?.clearRect(0,0,480,352)
    get('main').hidden=get('#exit').hidden=true
    get('#closed').hidden=false
    get('#enter').focus()
  }
  function failed(error){
    get('#error').hidden=false
    get('#error').textContent='无法显示展品。'+error.message
    leave()
  }
  async function enter(){
    const current=++ticket
    get('#error').hidden=get('#closed').hidden=true
    get('#pause').disabled=true
    get('#exit').hidden=get('main').hidden=false
    get('#state').textContent='载入中'
    try{
      // Optional, for comparison only: ?scale=1 samples once, ?box=1 clears and uploads the lit rows.
      const query=new URLSearchParams(location.search)
      const next=await openCube(ctx,bytes,{events:{document},onConfirm:choose,onBack:back,
        scale:query.get('scale')==='1'?1:2,box:query.get('box')==='1',
        surface:query.get('box')==='1'?{exclusive:true,retained:true}:undefined,
        onError(error,info){if(info.fatal)failed(error);else console.error(error)},
        onSubmit(frame){
          get('time').textContent=(frame.elapsedMs/1000).toFixed(2)+' s'
          refresh()
        }})
      if(current!==ticket){next.dispose();return}
      player=next
      selected=lastFocus=null
      paused=false
      seen.clear()
      for(const b of buttons.values())b.classList.remove('focus')
      useGaze(false)
      get('#pause').disabled=false
      if(!document.hidden)player.show()
    }catch(error){if(current===ticket)failed(error)}
  }
  get('#exit').onclick=leave
  get('#enter').onclick=enter
  window.addEventListener('pagehide',leave)
  enter()
}
