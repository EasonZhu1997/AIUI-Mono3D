// Loopback only. Serve a finite set of in-memory objects, never a filesystem.
import {createServer} from 'node:http'
import {encodeChunk} from '../../tools/assets.mjs'

export async function serve(pack,{html='',port=0,respond}={}){
  const objects=new Map(),requests=[]
  for(const [hash,data] of pack.chunks){
    for(const [extension,encoding] of [['','identity'],['.gz','gzip'],['.br','br']]){
      const body=encodeChunk(data,encoding)
      objects.set('/chunks/'+hash+'.bin'+extension,{hash,body,encoding})
    }
  }
  const server=createServer((req,res)=>{
    if(req.url==='/'){
      res.writeHead(200,{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store'})
      return res.end(html)
    }
    const object=objects.get(req.url)
    if(!object){res.writeHead(404);return res.end()}
    const reply=respond?.({...object},req)??object
    const {encoding,body,status=200}=reply
    requests.push({hash:object.hash,encoding,bytes:body.length,status})
    res.writeHead(status,{'Content-Type':'application/octet-stream','Cache-Control':'no-store',
      'Content-Length':body.length,...encoding!=='identity'&&{'Content-Encoding':encoding}})
    res.end(body)
  })
  await new Promise((resolve,reject)=>{
    server.once('error',reject)
    server.listen(port,'127.0.0.1',resolve)
  })
  return {url:'http://127.0.0.1:'+server.address().port,requests,close:()=>new Promise(resolve=>{
    server.close(resolve)
    server.closeAllConnections()
  })}
}
