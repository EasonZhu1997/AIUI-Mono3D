// One vocabulary for the public input API, Stage, Ink and browser previews.
// Gesture and voice values are already resolved by the host. Never infer a
// second Enter from GlobalHook, a wake word or raw audio.
export function semanticInput(type,value,profile='stage'){
  if(type==='key'){
    const gym=profile==='gym',live=profile==='dynamic'
    if(value==='Backspace')return {type:'back'}
    if(value==='Enter'||live&&(value==='Space'||value==='NumpadEnter'))return {type:'confirm'}
    if(value==='ArrowUp'||value==='ArrowDown'||live&&(value==='ArrowLeft'||value==='ArrowRight'))
      return {type:'swipe',value:value==='ArrowUp'||value==='ArrowLeft'?-1:1}
    if(gym&&['ArrowLeft','ArrowRight','Space','KeyP','KeyR'].includes(value))return {type:'shortcut',value}
    return null
  }
  if(type==='voice'&&['back','confirm','swipe'].includes(value?.type))
    return semanticInput(value.type,value.value,profile)
  if(type==='gesture')return value==='nod'?{type:'confirm'}:null
  if(type==='swipe'&&value!==1&&value!==-1)return null
  return ['tap','swipe','focus','confirm','back','voice'].includes(type)?{type,value}:null
}

// Dynamic has historically left native defaults intact. Gym and Stage
// cancel exactly those key releases they handled, including explicit Back.
export function stageKeyUp(dispatch,event,page){
  if(!event||event.repeat||!semanticInput('key',event.code,page))return false
  if(!dispatch('key',event.code))return false
  if(page!=='dynamic'||event.code==='Backspace')event.preventDefault?.()
  return true
}

// A host can supply an explicit control id or a tap on the 480 x 352
// canvas (activate current focus). Keep applyKey as the one action table.
export function stagePageInput(page,gym,type,value,clips){
  if(page.dead||page.blurred||(gym?!page.visible:page.hidden||!page.player))return false
  const action=semanticInput(type,value,gym?'gym':'dynamic')
  if(!action||page.handlingInput)return false
  ;({type,value}=action)
  page.handlingInput=true
  try{
    if(type==='back')return typeof page.onBack==='function'&&page.onBack()!==false
    if(type==='tap'){
      if(value?.id!=null)value=value.id
      else if(Number.isFinite(value?.x)&&Number.isFinite(value.y)&&
        value.x>=0&&value.y>=0&&value.x<480&&value.y<352)type='confirm'
      else return false
    }
    if(type==='focus'||type==='tap'||type==='voice'){
      const ids=gym?['sport','model','view','rotate','pause']:clips?.map(c=>c.id)
      const index=Number.isInteger(value)?value:ids?.indexOf(value)
      if(!ids||index<0||index>=ids.length)return false
      if(!gym){
        if(typeof page.player.select!=='function')return false
        page.player.select(index)
        return true
      }
      if(!page.gym)return false
      page.focus=index
      if(type==='focus'){page.hud(page.gym.status());return true}
      type='confirm'
    }
    const code=type==='confirm'?'Enter':type==='swipe'?(value===1?'ArrowDown':'ArrowUp'):value
    if(gym&&!page.gym&&code!=='Enter')return false
    page.applyKey({code,preventDefault(){}})
    return true
  }finally{page.handlingInput=false}
}

// Desktop shortcuts have narrower bindings than their corresponding Ink
// pages. The owner still decides which widget receives the action.
export function browserKey(event,profile,handle){
  if(!event||event.repeat||event.isComposing||event.altKey||event.ctrlKey||event.metaKey)return false
  const code=event.code
  if(!['Space','ArrowLeft','ArrowRight'].includes(code)&&
     !(profile==='gym'&&(code==='ArrowUp'||code==='ArrowDown')))return false
  const action=semanticInput('key',code,profile)
  if(!action||handle(action.type,action.value)===false)return false
  event.preventDefault?.()
  return true
}
