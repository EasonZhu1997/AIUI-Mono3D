// Explicit offline 1x export. No changes to the stock project or HD build.
import {createClippedPacker} from '../character.mjs'
import {gymProject} from '../../examples/characters/misa-gym/generate.mjs'

const [dest,locale,...extra]=process.argv.slice(2)
if(!dest?.trim()||dest.startsWith('--')||extra.length)
  throw Error('node tools/gym-present/segments.mjs <new path> [zh|en|ja|fr]')
const input=process.env.MONO3D_LOCAL_GYM
if(input)console.warn('Local review only. Do not publish this output.')
gymProject(dest,locale,input,await createClippedPacker())
