// The desktop host serves a snapshot. Requests can only select entries
// already loaded from the supplied SDK and project, never a filesystem path.
import {readFileSync,readdirSync} from 'node:fs'
import {join,extname} from 'node:path'

const mime={'.js':'text/javascript','.mjs':'text/javascript','.wasm':'application/wasm',
  '.json':'application/json','.html':'text/html'}

function files(root){
  const result=new Map()
  function walk(dir,prefix){
    for(const entry of readdirSync(dir,{withFileTypes:true})){
      if(entry.name.startsWith('.'))continue
      const name=prefix+entry.name,path=join(dir,entry.name)
      if(entry.isDirectory())walk(path,name+'/')
      else if(entry.isFile())result.set(name,readFileSync(path))
    }
  }
  walk(root,'')
  return result
}

export function desktopFiles(sdk){
  const runtime=files(sdk)
  let project=new Map()
  return {
    setBundle(dir){project=files(dir)},
    serve(path,res){
      const missing=()=>{res.statusCode=404;res.end()}
      if(path==='/bundle/list.json'){
        res.setHeader('content-type','application/json')
        return res.end(JSON.stringify([...project.keys()]))
      }
      const match=/^\/(bundle|sdk)\/(.+)$/.exec(path)
      if(!match)return missing()
      let name
      try{name=decodeURIComponent(match[2])}catch{return missing()}
      const data=(match[1]==='sdk'?runtime:project).get(name)
      if(!data)return missing()
      res.setHeader('content-type',mime[extname(name)]??'application/octet-stream')
      res.end(data)
    }
  }
}
