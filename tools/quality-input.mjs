import {bundleModules} from './bundle.mjs'

// Build-time opt-in, no second camera, clock or UI. Keep the original handler
// as the single implementation of the page's actions. Fail on template drift.
export function stagePage(page,kind,enabled=process.env.MONO3D_STAGE_INPUT==='1'){
  if(!enabled)return page
  const gym=kind==='gym',header='  onKeyUp(e){'
  if(!['gym','dynamic'].includes(kind)||page.split(header).length!==2||
     page.split('export default {').length!==2||/  (applyKey|dispatch)\(/.test(page))
    throw Error('Unexpected Ink input template')
  const keys=bundleModules(['lib/stage-keys.js'])
  return page.replace('export default {',()=>keys+'\nexport default {')
    .replace(header,`  dispatch(type,value){return stagePageInput(this,${gym},type,value)},
  onKeyUp(e){
    return stageKeyUp((t,v)=>this.dispatch(t,v),e,'${kind}')
  },
  applyKey(e){`)
}
