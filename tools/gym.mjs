import {writeFileSync} from 'node:fs'
import {checkInlinePage} from './bundle.mjs'
import {gymProject,gymOffline} from '../examples/characters/misa-gym/generate.mjs'
const demoArgs=process.argv.slice(2)
if(demoArgs[0]!=='--html'&&await (await import('./demo-route.mjs')).routeDemo('gym',demoArgs))process.exit(0)
const args=demoArgs
const html=args[0]==='--html'
if(html)args.shift()
const retained=!html&&args[0]==='--retained'
if(retained)args.shift()
const lightFlag=args.findIndex(arg=>arg.startsWith('--light='))
const setting=lightFlag<0?'original':args.splice(lightFlag,1)[0].slice(8)
const [dest,locale,...extra]=args
if(!dest?.trim()||dest.startsWith('--')||extra.length)throw Error('node tools/gym.mjs [--html|--retained] <new path> [zh|en|ja|fr] [--light=enhanced|original|LIST]')
let packActor
if(setting!=='original'){
  const {misaLight}=await import('../lib/misa-light.js')
  const {createLitPacker}=await import('./character.mjs')
  packActor=await createLitPacker(misaLight(setting),html?2:1)
}
const input=process.env.MONO3D_LOCAL_GYM
if(input)console.warn('Local review only. Do not publish this output.')
if(html){
  const page=gymOffline(locale,input,packActor)
  checkInlinePage(dest,page)
  writeFileSync(dest,page,{flag:'wx'})
}
else gymProject(dest,locale,input,packActor,{retained})
