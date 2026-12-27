// One source of profile selection for distribution and the CLI-free CI run.
import {readFileSync} from 'node:fs'

export function readProfiles(data=JSON.parse(readFileSync(new URL('profiles.json',import.meta.url)))){
  const seen=new Set()
  for(const [stem,entry] of Object.entries(data)){
    if(!/^[A-Za-z0-9-]+$/.test(stem)||!Array.isArray(entry)||entry.length!==2)
      throw Error('Invalid profile entry '+stem)
    const [profile,kernel]=entry
    if(typeof profile!=='string'||!profile||seen.has(profile)||
       typeof kernel!=='string'||!/^[-\w]+\/[-\w]+\.wasm$/.test(kernel))
      throw Error('Duplicate profile or invalid kernel path for '+stem)
    seen.add(profile)
    if(!WebAssembly.validate(readFileSync(new URL('../examples/characters/'+kernel,import.meta.url))))
      throw Error('Invalid kernel '+kernel)
  }
  if(!seen.has('stock'))throw Error('Missing stock profile')
  return data
}

export function projectArgs(stem,profile,directory,language){
  if(profile==='gym'||profile==='taichi')return ['tools/'+profile+'.mjs',directory,language]
  const options=stem.startsWith('Misa-eye')?['--eye-v3']:[]
  return ['tools/misa-360.mjs',...options,directory,language,profile]
}
