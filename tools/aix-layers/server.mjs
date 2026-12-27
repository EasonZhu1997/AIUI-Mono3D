// Local transport fixture. No public listen address and no forwarding.
import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {suffixes} from './catalog.mjs'

export function coding(header,raw=false){
  if(!header)return 'identity'
  const quality=new Map()
  for(const field of header.toLowerCase().split(',')){
    const [token,...params]=field.trim().split(/\s*;\s*/)
    if(!token)continue
    const weight=params.length===0?1:params.length===1&&/^q=(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/.test(params[0])
      ?Number(params[0].slice(2)):0
    quality.set(token,weight)
  }
  const wildcard=quality.get('*')
  let best=null,weight=0
  for(const name of raw?['identity']:['br','gzip','identity']){
    const q=quality.get(name)??(name==='identity'?(wildcard===0?0:1):wildcard??0)
    if(q>weight){weight=q;best=name}
  }
  return best
}

export function actionServer(directory,record=()=>{}){
  return createServer((req,res)=>{
    const match=/^\/actions\/(identity\/)?([0-9a-f]{64})\.bin$/.exec(req.url)
    const origin=req.headers.origin
    if(origin&&/^http:\/\/127\.0\.0\.1:\d+$/.test(origin))res.setHeader('Access-Control-Allow-Origin',origin)
    res.setHeader('Vary','Accept-Encoding, Origin')
    res.setHeader('Cache-Control','no-store')
    function fail(code){res.writeHead(code);res.end()}
    if(!match||req.method!=='GET')return fail(404)
    const accept=req.headers['accept-encoding'],encoding=coding(accept,!!match[1])
    if(!encoding)return fail(406)
    let body
    try{body=readFileSync(join(directory,match[2]+'.bin'+suffixes[encoding]))}
    catch{return fail(404)}
    if(encoding!=='identity')res.setHeader('Content-Encoding',encoding)
    res.setHeader('Content-Length',body.length)
    res.setHeader('Content-Type','application/octet-stream')
    record({url:req.url,accept,encoding,wireBytes:body.length})
    res.end(body)
  })
}

const entryURL=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(import.meta.main??(entryURL&&(entryURL===import.meta.url||import.meta.resolve(entryURL)===import.meta.url))){
  const [dir,port,...extra]=process.argv.slice(2)
  if(!dir||!Number.isInteger(+port)||+port<1||+port>65535||extra.length)
    throw Error('node tools/aix-layers/server.mjs <build/actions> <loopback port>')
  actionServer(dir,event=>console.log(JSON.stringify(event)))
    .listen(+port,'127.0.0.1',()=>console.log(JSON.stringify({ready:true,port:+port})))
}
