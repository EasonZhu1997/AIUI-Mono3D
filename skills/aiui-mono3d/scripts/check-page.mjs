// Read one local page as text. Do not run its scripts or follow imports.
// This is a literal canvas preflight, not a parser for an app's JS or CSS.
import {readFileSync,statSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

function attributes(tag){
  const attrs=new Map()
  for(const [,name,a,b,c] of tag.matchAll(/([^\s"'=<>/]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+))/g)){
    const key=name.toLowerCase()
    if(attrs.has(key))throw Error('Duplicate canvas attribute: '+key)
    attrs.set(key,a??b??c)
  }
  return attrs
}

export function inspectPage(text,kind,id){
  if(!['ink','html'].includes(kind))throw Error('Expected an .ink or .html page')
  // Consume whole tags, including other elements' quoted attributes. Raw
  // text and examples in a textarea must not become candidate canvases.
  const tags=/<!--[\s\S]*?(?:-->|$)|<([a-z][\w:.-]*)(?=\s|\/?>)(?:[^>"']|"[^"]*"|'[^']*')*>/gi
  const matches=[]
  for(let tag;(tag=tags.exec(text));){
    const name=tag[1]?.toLowerCase()
    if(name==='script'||name==='style'||name==='textarea'||name==='title'){
      if(kind==='ink'&&tag[0].endsWith('/>'))continue
      const close=new RegExp('</'+name+'\\s*>','gi')
      close.lastIndex=tags.lastIndex
      if(!close.exec(text))break
      tags.lastIndex=close.lastIndex
    }
    if(name!=='canvas')continue
    const attrs=attributes(tag[0])
    if(id===undefined||attrs.get('id')===id)matches.push(attrs)
  }
  if(!matches.length)throw Error('No matching literal <canvas>. Check the page, id or dynamic view.')
  if(matches.length>1)throw Error('Ambiguous canvas. Specify a unique canvas id.')
  const canvas=matches[0],target=canvas.get('id')??null
  if(kind==='ink'&&(!target?.trim()||/[{}]/.test(target)))throw Error('Ink needs a literal canvas id for this check')
  const size=name=>{
    const raw=canvas.get(name)
    if(!raw||!/^\d+$/.test(raw))return null
    const n=Number(raw)
    if(!Number.isSafeInteger(n)||n<=0)throw Error('Invalid canvas '+name)
    return n
  }
  const width=size('width'),height=size('height')
  const scale=[1,2].find(n=>width===480*n&&height===352*n)??null
  return {kind,id:target,width,height,scale,
    note:scale===1?'480 × 352':scale===2?'2× backing store. For Gym, check meta.scale and map input to 480 × 352.':
      'Verify the backing size at runtime. Check the viewport before copying a fixed-size template.'}
}

export function checkPage(file,id){
  const kind=file.match(/\.(ink|html)(?:\.in)?$/i)?.[1].toLowerCase()
  if(!kind||!statSync(file).isFile())throw Error('Expected a local .ink or .html file')
  return inspectPage(readFileSync(file,'utf8'),kind,id)
}

// Early Node 22 lacks import.meta.main. argv keeps links that ESM resolves.
const entryURL=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(import.meta.main??(entryURL&&(entryURL===import.meta.url||import.meta.resolve(entryURL)===import.meta.url))){
  const [file,id,...extra]=process.argv.slice(2)
  try{
    if(!file||extra.length)throw Error('node check-page.mjs <file.ink|file.html> [canvas-id]')
    console.log(JSON.stringify(checkPage(file,id),null,2))
  }catch(error){
    console.error(error.message)
    process.exitCode=1
  }
}
