import {opaqueInkMaterials} from './ink-renderer.js'
import {misaLight} from './misa-light.js'

// Build-time only. Scene lights cannot recolor emission or unlit fragments.
// Inspect decoded glTF JSON without modifying the source asset or its textures.
function materialIssues(materials,strictGreen){
  const issues=[]
  if(materials===undefined){
    if(strictGreen)issues.push({effect:'strictGreen',reason:'Inspect glTF materials before requesting pure green.'})
    return issues
  }
  if(!Array.isArray(materials))throw TypeError('Expected glTF materials')
  for(const [i,m] of materials.entries()){
    if(!m||typeof m!=='object'||Array.isArray(m))throw TypeError('Invalid material '+i)
    const {emissiveFactor:rgb=[0,0,0],emissiveTexture,extensions={}}=m
    if(!Array.isArray(rgb)||rgb.length!==3||![...rgb].every(x=>Number.isFinite(x)&&x>=0&&x<=1))
      throw RangeError('Invalid emissiveFactor '+i)
    if(!extensions||typeof extensions!=='object'||Array.isArray(extensions))throw TypeError('Invalid extensions '+i)
    if(emissiveTexture!==undefined&&(!Number.isSafeInteger(emissiveTexture?.index)||emissiveTexture.index<0))
      throw RangeError('Invalid emissiveTexture '+i)
    if(rgb[0]||rgb[2]||emissiveTexture)
      issues.push({effect:'emissive',reason:'Material '+i+' may bypass green lights. Bake emission into a lit base color in a copy, remove emission and verify pixels.'})
    if('KHR_materials_unlit' in extensions)
      issues.push({effect:'unlit',reason:'Material '+i+' ignores lights. Convert unlit colors and textures separately.'})
  }
  return issues
}

// Ink 0.22 has one directional slot. Use the lower hemisphere for the
// fill from below. Only a fill without a new key needs to bias
// the stock vector to carry its side (the hemisphere has no horizontal axis).
// Use the legacy kernels for exact shading or requested fallback effects.
// A blocked strict-green request needs material review before rendering.
export function nativeLighting(options={}){
  if(!options||typeof options!=='object'||Array.isArray(options))throw TypeError('Expected lighting options')
  const {scene='eye',light='original',strictGreen=false,materials,direction}=options
  if(!['eye','360','gym','taichi','geometry','model','glb'].includes(scene))throw RangeError('Unknown lighting scene')
  if(typeof strictGreen!=='boolean')throw TypeError('Expected boolean strictGreen')
  const mode=misaLight(light),key=mode&256,fill=mode&512,left=mode&1024
  const issues=materialIssues(materials,strictGreen)
  const alpha=!opaqueInkMaterials(materials)
  const blocked=alpha||strictGreen&&issues.length>0
  const fallback=blocked?issues:[],approximations=blocked?[]:issues
  if(alpha)fallback.push({effect:'alpha',reason:'Ink requires opaque materials. Use an offline compatibility import.'})
  if(!['geometry','model','glb'].includes(scene))
    approximations.push({effect:'shading',reason:'Native PBR replaces the Misa palette, tone-specific gloss and rim. Use the Wasm kernel for pixel fidelity.'})
  if(fill)approximations.push({effect:'fill',reason:'Hemisphere fill approximates a second directional light. Use lit Gym or R2 for independent lobes.'})
  if(mode&255)fallback.push({effect:'outline',reason:'The depth-tested inner edge (palette '+(mode&255)+') requires lit Gym or R2.'})
  if(mode&2048)fallback.push({effect:'contact',reason:'Sole height, pressure and depth masking require lit Gym or R2.'})

  const side=left?-1:1
  const stockX=fill?Number((-.47-side*.76*.32).toFixed(4)):-.47
  let xyz=key?[side*.791,.512,.335]:[stockX,.52,.70]
  if(direction!==undefined){
    if(left||!Array.isArray(direction)||direction.length!==3||![...direction].every(Number.isFinite))
      throw RangeError('Expected three direction components without left')
    const length=Math.hypot(...direction)
    if(!length||!Number.isFinite(length))throw RangeError('Invalid light direction')
    xyz=direction.map(x=>Number((x/length).toFixed(6)))
  }
  const color=strictGreen?'#00ff00':'#ffffff'
  const props={
    'ambient-color':color,'ambient-intensity':key?0.39:0.44,
    'direction':xyz.join(' '),'directional-color':color,'directional-intensity':key?0.91:1.07,
    'sky-color':strictGreen?'#008000':'#808080','ground-color':color,'hemisphere-intensity':fill?0.32:0
  }
  const wxss=':root{'+Object.entries(props).map(([k,v])=>'-ink-scene-light-'+k+':'+v+';').join('')+'}'
  return {wxss,mode,fallback,approximations,blocked}
}
