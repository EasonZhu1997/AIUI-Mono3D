import {semanticInput} from './stage-keys.js'

// ---- Rokid Ring (AIUI 0.22). Optional, opt-in, no effect unless wired. ----
// A normal Page receives gestures through onRingEvent(event). Each gesture
// arrives twice (keydown, keyup) with the same code and parameters. Handle
// keyup only, and call preventDefault() synchronously, in the same call,
// only for a gesture the Page actually consumed. A host older than 0.22
// never calls onRingEvent, so a Page that merely defines the hook is unchanged.
export const RING_GESTURES=Object.freeze(['Swipe','Tap','DoubleTap','Snap','Fist','Pinch','DrawCircle'])
// Swipe moves focus, Tap confirms, Fist goes back. DoubleTap keeps the
// platform default (back / close on the root page) and the rest have none.
export const defaultRingMap=Object.freeze({Swipe:'swipe',Tap:'confirm',Fist:'back'})
const ringActions=['swipe','confirm','back']
const ringDirection={left:-1,counterclockwise:-1,right:1,clockwise:1}

export function checkRingMap(map){
  if(!map||typeof map!=='object'||Array.isArray(map))throw RangeError('Invalid ring map')
  for(const [code,rule] of Object.entries(map)){
    if(!RING_GESTURES.includes(code)||typeof rule!=='function'&&!ringActions.includes(rule))
      throw RangeError('Invalid ring map')
    if(rule==='swipe'&&code!=='Swipe'&&code!=='DrawCircle')throw RangeError('Invalid ring map')
  }
  return map
}

// Pure. Returns {type,value?} for semanticInput/dispatch, or null when the
// event is not a completed, mapped gesture.
export function ringAction(event,map=defaultRingMap){
  if(!event||event.type!=='keyup'||typeof event.code!=='string'||!Object.hasOwn(map,event.code))return null
  const rule=map[event.code]
  if(typeof rule==='function'){
    const action=rule(event),known=action&&semanticInput(action.type,action.value)
    return known?known.value===undefined?{type:known.type}:known:null
  }
  if(rule==='swipe'){
    const value=ringDirection[event.parameters?.direction]
    return value?{type:'swipe',value}:null
  }
  return ringActions.includes(rule)?{type:rule}:null
}

// target: anything with dispatch(type,value)->boolean (GazeController,
// a Stage, a scene player). preventDefault() is called only when the
// target consumed the action, so an unavailable target leaves the platform
// default (scroll, back) alone.
export function createRingInput(target,{map=defaultRingMap}={}){
  if(typeof target?.dispatch!=='function')throw TypeError('Ring input needs a dispatch target')
  checkRingMap(map)
  let busy=false,disposed=false
  return {
    handle(event){
      if(disposed||busy)return false
      const action=ringAction(event,map)
      if(!action)return false
      busy=true
      try{if(target.dispatch(action.type,action.value)!==true)return false}finally{busy=false}
      event.preventDefault?.()
      return true
    },
    dispose(){disposed=true;target=null}
  }
}

// XR session path. A session that was granted 'rokid-ring' delivers the
// controller as an XRInputSource and reports one completed selection as
// 'select' (selectstart/selectend are ignored). It carries no gesture
// code, so the only action is confirm. A source is accepted only while
// it is in session.inputSources, which drops a disconnected controller.
// Returns null when the session has no event interface.
export function ringSelectInput(session,target,{onSource}={}){
  if(typeof session?.addEventListener!=='function'||typeof session.removeEventListener!=='function'||
     typeof target?.dispatch!=='function')return null
  let live=true,busy=false
  const sources=()=>{
    try{return Array.from(session.inputSources??[])}catch{return []}
  }
  const select=event=>{
    const source=event?.inputSource
    if(!live||busy||!source||!sources().includes(source))return
    busy=true
    try{
      if(target.dispatch('confirm')===true)onSource?.(source)
    }finally{busy=false}
  }
  session.addEventListener('select',select)
  return {
    get sources(){return sources()},
    dispose(){
      if(!live)return
      live=false
      try{session.removeEventListener('select',select)}catch{}
      target=null
    }
  }
}
