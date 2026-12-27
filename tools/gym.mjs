import {writeFileSync} from 'node:fs'
import {checkInlinePage} from './bundle.mjs'
import {gymProject,gymOffline} from '../examples/characters/misa-gym/generate.mjs'
const args=process.argv.slice(2)
const html=args[0]==='--html'
if(html)args.shift()
const retained=!html&&args[0]==='--retained'
if(retained)args.shift()
const [dest,locale,...extra]=args
if(!dest?.trim()||dest.startsWith('--')||extra.length)throw Error('node tools/gym.mjs [--html|--retained] <new path> [zh|en|ja|fr]')
const input=process.env.MONO3D_LOCAL_GYM
if(input)console.warn('Local review only. Do not publish this output.')
if(html){
  const page=gymOffline(locale,input)
  checkInlinePage(dest,page)
  writeFileSync(dest,page,{flag:'wx'})
}
else gymProject(dest,locale,input,undefined,{retained})
