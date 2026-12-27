import {readdirSync,realpathSync} from 'node:fs'
import {basename,dirname,isAbsolute,join,relative,resolve,sep} from 'node:path'

// Only for the three untouched starters. A matching pack/readback alone
// cannot tell whether the input already contained a build tool or report.
export function checkStarterFiles(dir,kind,modules){
  const expected=new Set(['.aix/agent-id','agent.json','app.json','LICENSE',
    'assets/icon.png','pages/index/index.ink'])
  if(kind==='gym'){
    expected.add('AGENTS.md')
    expected.add('assets/word.png')
  }
  for(const key of Object.keys(modules))expected.add('assets/'+key+'.wasm')
  for(const item of readdirSync(dir,{recursive:true,withFileTypes:true})){
    if(item.isDirectory())continue
    const file=relative(dir,join(item.parentPath,item.name)).split(sep).join('/')
    if(!item.isFile())throw Error('Unsupported project entry: '+kind+'/'+file)
    if(!expected.delete(file))throw Error('Unexpected starter file: '+kind+'/'+file)
  }
  if(expected.size)throw Error('Missing starter file: '+kind+'/'+expected.values().next().value)
}

export function packDestination(root,pack){
  const out=resolve(pack)
  const inside=path=>!isAbsolute(path)&&path!=='..'&&!path.startsWith('..'+sep)
  // Only the last component is new. A linked parent can point back into
  // an already checked project and introduce output files before packing.
  if(inside(relative(root,out))||
     inside(relative(realpathSync(root),join(realpathSync(dirname(out)),basename(out)))))
    throw Error('Choose a readback directory outside projects')
  return out
}
