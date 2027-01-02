import {misaLight} from './misa-light.js'

export const inkModelMinimum='0.22.0-rc.20261226144220'

export function opaqueInkMaterials(materials){
  return materials===undefined||Array.isArray(materials)&&materials.every(m=>
    m&&typeof m==='object'&&(m.alphaMode===undefined||m.alphaMode==='OPAQUE'))
}

// A model is a Page component. The page VM has no reliable GPU or model-load
// probe. Select a candidate from the target contract and application evidence.
// In particular, "native" here never acknowledges a visible frame.
export function selectInkRenderer({scene='eye',renderer='auto',ink,renderingEnabled=true,
    available,assetReady=true,requirements={},compatible=true,layers,materials,items,light='original',exactLight=false}={}){
  if(!['auto','native','wasm'].includes(renderer))throw RangeError('Ink renderer')
  const component=scene==='geometry'&&!layers?'geometry':'model'
  function fallback(reason){
    return {renderer:renderer==='native'||!compatible?'unavailable':'wasm',reason,component:null}
  }
  if(renderingEnabled===false)return {renderer:'unavailable',reason:'rendering-disabled',component:null}
  const mode=misaLight(light)
  if(renderer==='wasm')return fallback('forced-wasm')
  if(!['model','geometry','gym','eye','360','taichi','dynamic'].includes(scene))return fallback('scene')
  if(!opaqueInkMaterials(materials)||items?.some(i=>!opaqueInkMaterials(i?.materials)))return fallback('material')
  if(exactLight||mode&(255|2048))return fallback('exactLighting')
  for(const [key,value] of Object.entries(requirements)){
    // Fail closed on new requirements. Orbit is pointer input, never a yaw setter.
    if(value&&key!=='orbit')return fallback(key)
  }
  if(available===false)return fallback('component-unavailable')
  if(!assetReady)return fallback('asset-unavailable')
  const rc=typeof ink==='string'&&/^0\.22\.0-rc\.\d{14}$/.test(ink)&&ink>=inkModelMinimum
  const version=typeof ink==='string'&&/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\+[\w.-]+)?$/.exec(ink)
  if(!version&&!rc)return fallback('unverified-host')
  if(!rc&&+version[1]===0&&+version[2]<22)return fallback('old-host')
  return {renderer:'native',reason:'ink-'+component,component}
}

// Reuse the build policy at attachment. An app can veto a component based on
// its host integration. Neither navigator.gpu nor a user-agent string grants it.
export function inkHost(options={},nav){
  let ink,renderingEnabled
  try{
    if(nav===undefined)nav=navigator
    renderingEnabled=nav?.renderingEnabled
    ink=nav?.versions?.ink
  }catch{}
  const request={...options,ink}
  if(renderingEnabled===false)request.renderingEnabled=false
  return selectInkRenderer(request)
}

// One entry per exact (asset, clip) pair, in the order chosen by the app.
// setData binds src/animation-name/autoplay in one patch. No Page frame clock,
// repeated uploads, progress guesses or timer-based synthetic load events.
export function createInkPlayback({items,write,paused=false,onEvent},nav){
  if(!Array.isArray(items)||!items.length||typeof write!=='function')throw TypeError('Ink playback')
  const aliases=items.map(i=>i.replay)
  const catalog=items.map(({src,clip,label})=>{
    if(typeof clip!=='string'||typeof src!=='string')throw TypeError('Ink item')
    return {src,clip,label:label??clip}
  })
  // Ink batches setData until the next display pulse. Two immediate
  // swaps would otherwise leave the original name bound and never restart.
  let replayWindow
  function endReplay(){
    const ticket=replayWindow
    replayWindow=null
    if(ticket)try{cancelAnimationFrame(ticket.id)}catch{}
  }
  let alias=false,index=0,visible=false,dead=false,generation=0,failed=false,dirty=true,revision=0
  const status=()=>({...catalog[index],index,generation,visible,paused,dead,failed,
    playing:!dead&&!failed&&visible&&!paused})
  function notify(reason){
    try{onEvent?.(status(),reason)}catch{}
  }
  function publish(reason,newItem=false){
    const ticket=++revision
    const patch={playing:status().playing}
    if(failed)patch.failed=true
    // Keeping the mounted source untouched on pause matters to the host clock.
    if(newItem)Object.assign(patch,catalog[index],{index,failed})
    if(newItem&&alias)patch.clip=aliases[index]
    try{write(patch)}
    catch(error){
      if(!dead&&ticket===revision){failed=true;notify('write-failed')}
      throw error
    }
    if(!dead&&ticket===revision)notify(reason)
    return true
  }
  function hide(){
    if(dead||!visible)return false
    visible=false
    endReplay()
    return publish('hide')
  }
  // Recheck the same host on input and reattachment. Hide stops playback
  // without changing the user's intent or creating a different adapter.
  function blocked(){
    try{if((nav===undefined?navigator:nav)?.renderingEnabled!==false)return false}catch{return false}
    hide()
    return true
  }
  function select(next){
    if(dead||blocked())return false
    if(!Number.isInteger(next)||!catalog[next])throw RangeError('Unknown Ink item')
    if(index===next)return false
    endReplay()
    index=next
    alias=false
    failed=false
    generation++
    if(!visible){dirty=true;return true}
    return publish('select',true)
  }
  return {
    status,select,
    trigger(next){
      if(dead||!visible||blocked())return false
      if(next!==index)return select(next)
      if(failed||!aliases[index]||aliases[index]===catalog[index].clip)return false
      if(replayWindow)return true
      if(typeof requestAnimationFrame==='function'){
        const ticket=replayWindow={}
        try{
          ticket.id=requestAnimationFrame(()=>{if(ticket===replayWindow)replayWindow=null})
        }catch{replayWindow=null}
      }
      alias=!alias
      generation++
      return publish('replay',true)
    },
    step(delta=1){
      if(!Number.isSafeInteger(delta))throw RangeError('Ink step')
      return select((index+delta%catalog.length+catalog.length)%catalog.length)
    },
    show(){
      if(dead||blocked()||visible)return false
      visible=true
      const mount=dirty
      dirty=false
      if(!generation)generation++
      return publish(mount?'mount':'show',mount)
    },
    hide,
    pause(value=true){
      if(dead||blocked()||paused===!!value)return false
      paused=!!value
      return !visible||publish(paused?'pause':'resume')
    },
    // Only call with real external evidence for this exact request, e.g.
    // the application's asset reader failed. Ink itself supplies a child UI.
    reject(token,reason='asset-failed'){
      if(dead||!generation||token!==generation||failed)return false
      failed=true
      if(!visible){dirty=true;notify(reason);return true}
      return publish(reason,true)
    },
    dispose(){
      if(dead)return
      const retire=visible
      dead=true
      endReplay()
      visible=false
      generation++
      const release=write
      write=onEvent=null
      if(retire)release({playing:false,mounted:false})
    }
  }
}

// Defer the compatibility adapter until it is selected. Its owner supplies
// the existing player (e.g. a Gym checkpoint or a timed Eye session). A
// component error after mount is not evidence of a safe clock hand-off.
export function openInkPlayback(options,nav){
  const {wasm,...request}=options
  const decision=inkHost({...request,compatible:request.compatible!==false&&typeof wasm==='function'},nav)
  const player=decision.renderer==='native'?createInkPlayback(options,nav):
    decision.renderer==='wasm'?wasm(decision):null
  return {decision,player}
}
