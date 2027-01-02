// Build-time link to the unchanged distribution catalog. Only render choices
// are portable; this does not replace release packaging or player behavior.
import {readFileSync} from 'node:fs'
import {qualityProfile} from '../lib/quality-profile.js'
const releases=JSON.parse(readFileSync(new URL('profiles.json',import.meta.url)))

export function releaseQuality(name,options={}){
  if(!Object.hasOwn(releases,name))throw RangeError('Unknown release')
  const [id,asset]=releases[name]
  if(!['stock','gym','r2','r2-zoom','b','timed'].includes(id))
    throw RangeError('Keep the dedicated '+id+' player')
  const character=id==='stock'?'360':id==='gym'?'gym':'eye-v3'
  const kernel=character==='eye-v3'?(id==='b'?'b':'r2'):'stock'
  if('character' in options||'kernel' in options||'fastR2' in options)throw RangeError('Cannot replace release identity')
  // Only the default R2 release switched to the exact full-row turn kernel.
  const profile=qualityProfile({...options,character,kernel,fastR2:id==='r2'})
  const view=character==='gym'?null:{zoom:['r2-zoom','b','timed'].includes(id)?1.025:.95,
    turn:['stock','r2'].includes(id)?24*Math.PI/180:0}
  return {profile,view,asset:id==='gym'&&profile.scale===2?'misa-gym/gym-hd.wasm':asset}
}
