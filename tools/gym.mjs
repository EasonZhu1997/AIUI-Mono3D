import {writeFileSync} from 'node:fs'
import {gymProject,gymOffline} from '../examples/characters/misa-gym/generate.mjs'
const args=process.argv.slice(2)
const html=args[0]==='--html'
if(html)args.shift()
const [dest,locale,...extra]=args
if(!dest?.trim()||extra.length)throw Error('node tools/gym.mjs [--html] <new path> [zh|en|ja|fr]')
const input=process.env.MONO3D_LOCAL_GYM
if(input)console.warn('Local review only. Do not publish this output.')
if(html)writeFileSync(dest,gymOffline(locale,input),{flag:'wx'})
else gymProject(dest,locale,input)
