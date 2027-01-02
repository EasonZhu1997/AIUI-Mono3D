// One source of profile selection for distribution and the CLI-free CI run.
import {lstatSync,readFileSync} from 'node:fs'

// Public package names bind to CLI behavior as well as bytes. In particular
// zoom and timed use the same kernel and must not be interchangeable.
const variants={
  stock:['Misa-360','misa-360/misa360.wasm'],
  buffered:['Misa-360-buffered','misa-360/speed.wasm'],
  r2:['Misa-eye-v3-R2','misa-eye-v3/r2-turn.wasm'],
  'r2-zoom':['Misa-eye-v3-R2-zoom','misa-eye-v3/r2.wasm'],
  b:['Misa-eye-v3-B','misa-eye-v3/b.wasm'],
  timed:['Misa-eye-v3-timed','misa-eye-v3/r2.wasm'],
  taichi:['Misa-TaiChi','misa-taichi/taichi.wasm'],
  gym:['Misa-Gym','misa-gym/gym.wasm']
}
export const languages=Object.freeze(['zh','en','ja','fr'])
function read(file){
  const url=new URL(file,import.meta.url)
  if(!lstatSync(url).isFile())throw Error('Expected regular file: '+file)
  return readFileSync(url)
}
export function readProfiles(data=JSON.parse(read('profiles.json'))){
  const seen=new Set()
  for(const [stem,entry] of Object.entries(data)){
    if(!/^[A-Za-z0-9-]+$/.test(stem)||!Array.isArray(entry)||entry.length!==2)
      throw Error('Invalid profile entry '+stem)
    const [profile,kernel]=entry
    if(typeof profile!=='string'||!profile||seen.has(profile)||
       typeof kernel!=='string'||!/^[-\w]+\/[-\w]+\.wasm$/.test(kernel))
      throw Error('Duplicate profile or invalid kernel path for '+stem)
    seen.add(profile)
  }
  const kernels=new Set()
  for(const [profile,[stem,kernel]] of Object.entries(variants)){
    if(!seen.has(profile))throw Error('Missing '+profile+' profile')
    if(data[stem]?.[0]!==profile||data[stem][1]!==kernel)
      throw Error('Mismatched release profile or kernel: '+stem)
    kernels.add(kernel)
  }
  if(seen.size!==Object.keys(variants).length)throw Error('Unexpected release profile')
  for(const kernel of kernels)if(!WebAssembly.validate(read('../examples/characters/'+kernel)))
    throw Error('Invalid kernel '+kernel)
  return data
}

export function projectArgs(stem,profile,directory,language){
  if(!Object.hasOwn(variants,profile)||variants[profile][0]!==stem||!languages.includes(language))
    throw Error('Invalid release target '+stem+' '+profile+' '+language)
  if(profile==='gym'||profile==='taichi')return ['tools/'+profile+'.mjs',directory,language]
  const options=stem.startsWith('Misa-eye')?['--eye-v3']:[]
  return ['tools/misa-360.mjs',...options,directory,language,profile]
}
