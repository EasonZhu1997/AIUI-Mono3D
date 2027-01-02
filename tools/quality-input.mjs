import {bundleModules} from './bundle.mjs'

// Build both hosts with the shared adapter by default. A single build-time
// switch restores the complete legacy page, including its native defaults.
export function browserInput(onModule){
  return process.env.MONO3D_STAGE_INPUT==='0'?'':'\n'+bundleModules(['lib/stage-keys.js'],[],{onModule})
}

// No second camera, clock or UI. Keep the original handler
// as the single implementation of the page's actions. Fail on template drift.
export function stagePage(page,kind,enabled=process.env.MONO3D_STAGE_INPUT!=='0'){
  if(!enabled)return page
  const gym=kind==='gym'
  // Gym snapshots native keys within one visible visit before dispatch.
  const header=gym&&page.includes('this.routeKey(')?'  routeKey(e){':'  onKeyUp(e){'
  if(!['gym','dynamic'].includes(kind)||page.split(header).length!==2||
     page.split('export default {').length!==2||/  (applyKey|dispatch)\(/.test(page))
    throw Error('Unexpected Ink input template')
  const keys=bundleModules(['lib/stage-keys.js'])
  // Normal pages share existing keys only. Receive a resolved host gesture
  // automatically only when the application has requested that input.
  const gesture=process.env.MONO3D_STAGE_INPUT==='1'
    ?"\n  onHeadGesture(e){return this.dispatch('gesture',e?.gesture)},":''
  return page.replace('export default {',()=>keys+'\nexport default {')
    .replace(header,`  dispatch(type,value){return !inkBlocked(this)&&stagePageInput(this,${gym},type,value${gym?'':',scene.clips'})},${gesture}
${header}
    return stageKeyUp((t,v)=>this.dispatch(t,v),e,'${kind}')
  },
  applyKey(e){`)
}
