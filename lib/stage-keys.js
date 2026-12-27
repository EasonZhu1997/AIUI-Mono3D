// Page onKeyUp. Never infer Enter from touch or swallow an unhandled Backspace.
export function stageKeyUp(dispatch,event,page){
  if(!event||event.repeat||!page&&!['Enter','ArrowUp','ArrowDown','Backspace'].includes(event.code))return false
  if(!dispatch('key',event.code))return false
  if(page!=='dynamic')event.preventDefault?.()
  return true
}

// Optional Ink pages keep their own focus, menu, camera and player. Use
// Stage's event vocabulary for physical keys AND app-supplied commands.
export function stagePageInput(page,gym,type,value){
  if(page.dead||(gym?!page.visible:page.hidden||!page.player))return false
  if(type==='key'){
    if(value==='Enter'||!gym&&(value==='NumpadEnter'||value==='Space'))type='confirm'
    else if(value==='ArrowUp'||value==='ArrowDown'||!gym&&(value==='ArrowLeft'||value==='ArrowRight')){
      type='swipe'
      value=value==='ArrowUp'||value==='ArrowLeft'?-1:1
    }else if(!gym||!['ArrowLeft','ArrowRight','Space','KeyR','KeyP'].includes(value))return false
  }
  if(type==='gesture'&&value==='nod')type='confirm'
  if(type==='confirm')value='Enter'
  else if(type==='swipe'&&(value===1||value===-1))value=value===1?'ArrowDown':'ArrowUp'
  else if(type!=='key')return false
  if(gym&&!page.gym&&value!=='Enter')return false
  page.applyKey({code:value,preventDefault(){}})
  return true
}
