// Concatenate the repository's explicit module lists for standalone Ink and
// offline HTML. Only one-line, unaliased named imports are supported. Fail
// at build time instead of dropping an unresolved name from the script.
import {readFileSync} from 'node:fs'
import {posix} from 'node:path'
import {Script} from 'node:vm'

const declaration=/^export (?:async )?(?:class|function|const) (\w+)/gm
export function bundleModules(files,optional=[]){
  const modules=new Map()
  for(const file of files){
    const source=readFileSync(new URL('../'+file,import.meta.url),'utf8').replaceAll('\r\n','\n')
    const names=new Set(Array.from(source.matchAll(declaration),m=>m[1]))
    modules.set(file,{source,names})
  }
  const output=files.map(file=>{
    const {source}=modules.get(file)
    return source.replace(/^import .*$/gm,line=>{
      const match=/^import \{([^}]+)\} from ['"](\.{1,2}\/[^'"]+)['"];?$/.exec(line)
      if(!match)throw new SyntaxError(file+' unsupported import: '+line)
      const dependency=posix.join(posix.dirname(file),match[2])
      for(const name of match[1].split(',').map(s=>s.trim())){
        if(!modules.get(dependency)?.names.has(name)&&!optional.includes(dependency+'#'+name))
          throw new SyntaxError(file+' unresolved import: '+name+' from '+dependency)
      }
      return ''
    }).replace(/^export (?=(?:async )?(?:class|function|const) )/gm,'')
  }).join('\n')
  new Script(output,{filename:files.join(', ')}) // Parse only, including declaration collisions.
  return output
}
