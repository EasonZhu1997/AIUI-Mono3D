import {inkModelMinimum,selectInkRenderer} from '../lib/ink-renderer.js'

// A build has a declared host. An attached Page instead reads navigator.
export function targetRenderer({ink='0.22.0',...options}={}){
  const stable=/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
  if(typeof ink!=='string'||!stable.test(ink)&&
     !(/^0\.22\.0-rc\.\d{14}$/.test(ink)&&ink>=inkModelMinimum))
    throw RangeError('Unsupported Ink host target')
  if(ink.startsWith('0.')&&Number(ink.split('.')[1])<20)throw RangeError('Ink 0.20 or later required')
  const result=selectInkRenderer({...options,ink})
  if(result.renderer==='unavailable')throw Error('Ink renderer unavailable: '+result.reason)
  return result
}

// Preserve positional legacy profiles, flags and output contracts. An
// explicit renderer or --preview requests the clip viewer on simple inputs.
export function targetArgs(args){
  const rest=[],values={}
  for(let i=0;i<args.length;i++){
    const match=/^--(host|renderer|no-native|preview|pack)(?:=(.*))?$/.exec(args[i])
    if(!match){rest.push(args[i]);continue}
    const [,name,value]=match
    if(Object.hasOwn(values,name))throw Error('Repeated --'+name)
    if(['host','renderer'].includes(name))values[name]=value??args[++i]??''
    else{
      if(value!==undefined)throw Error('Unexpected value for --'+name)
      values[name]=true
    }
  }
  const {host:ink='0.22.0',renderer='auto',pack=false}=values
  const preview=!!values.preview||(values.renderer!==undefined||values.host!==undefined)&&renderer!=='wasm'
  return {rest,pack,preview,target:{ink,renderer,available:!values['no-native']}}
}
