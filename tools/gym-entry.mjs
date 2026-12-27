// Classic scripts run synchronously in one global scope on file://. Keep
// the original page, including its styles, CSP and license, byte-reversible.
import {lstatSync,readFileSync} from 'node:fs'
import {checkOfflineScript} from './bundle.mjs'

const scripts=['gym-engine.js','gym-data.js','gym-assets.js','gym-legacy.js','gym-viewer.js']
const tags=scripts.map(name=>'<script src="'+name+'"></script>').join('')
const mapURL='//# sourceMappingURL=gym-engine.js.map\n'

export function developmentEntry(home,inline,engine,sourceMap){
  const code=inline[1],start=code.indexOf(engine),data=start+engine.length+1
  const view=code.indexOf('\n',data)+1
  if(start<0||code[data-1]!=='\n'||!code.startsWith('const catalog=',data)||
     !code.startsWith('const $=id=>',view))
    throw Error('Unexpected gym script boundaries')
  // Extract complete declarators by syntax position. Editing a label or the
  // controls should never rewrite the multi-megabyte Wasm/legacy literals.
  const line=code.slice(data,view)
  const {body}=checkOfflineScript(line,'gym-data.js','script')
  const vars=body[0]?.declarations
  if(body.length!==1||vars?.map(v=>v.id.name).join()!=='catalog,labels,files,legacy'||
     line[vars[2].start-1]!==','||line[vars[3].start-1]!==',')
    throw Error('Unexpected gym data declarations')
  const parts=[code.slice(0,data),line.slice(0,vars[2].start-1)+'\n',
    'const '+line.slice(vars[2].start,vars[3].start-1)+'\n','const '+line.slice(vars[3].start),code.slice(view)]
  const files={'index.html':home.replace(inline[0],()=>tags)}
  for(const [i,file] of scripts.entries()){
    checkOfflineScript(parts[i],file,'script')
    files[file]=parts[i]
  }
  files[scripts[0]]+=mapURL
  files['gym-engine.js.map']=sourceMap(scripts[0],code.slice(0,start).split('\n').length-1)
  return files
}

// Test the shipped bytes in either layout. Never resolve arbitrary HTML
// URLs or silently fall back to rebuilding a missing script from source.
export function readGymPage(root=new URL('../',import.meta.url)){
  function read(file){
    const url=new URL(file,root)
    if(!lstatSync(url).isFile())throw Error('Expected regular file: '+file)
    return readFileSync(url,'utf8')
  }
  const page=read('index.html')
  if(!page.includes(tags))return page
  const [engine,data,assets,legacy,viewer]=scripts.map(read)
  if(!engine.endsWith(mapURL))throw Error('Missing gym source map reference')
  if(!assets.startsWith('const files=')||!legacy.startsWith('const legacy=')||
     !data.endsWith('\n')||!assets.endsWith('\n'))throw Error('Invalid gym data scripts')
  const line=data.slice(0,-1)+','+assets.slice(6,-1)+','+legacy.slice(6)
  return page.replace(tags,()=>'<script>'+engine.slice(0,-mapURL.length)+line+viewer+'</script>')
}
