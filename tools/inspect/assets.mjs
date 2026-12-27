// Read-only check of a generated, trusted local manifest and its sidecars.
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {brotliDecompressSync,gunzipSync} from 'node:zlib'
import {verifyAssets} from '../assets.mjs'

export function inspectAssets(directory,version,{http=false}={}){
  const manifest=JSON.parse(readFileSync(join(directory,'manifest.json')))
  let brBytes=0,gzipBytes=0
  const report=verifyAssets(manifest,version,(hash,bytes,first)=>{
    const path=join(directory,hash+'.bin')
    const raw=readFileSync(path)
    if(http&&first){
      function verify(suffix,expand){
        const file=readFileSync(path+suffix)
        if(!raw.equals(expand(file,{maxOutputLength:bytes})))throw Error('Invalid sidecar '+hash+suffix)
        return file.length
      }
      brBytes+=verify('.br',brotliDecompressSync)
      gzipBytes+=verify('.gz',gunzipSync)
    }
    return raw
  })
  return http?{...report,brBytes,gzipBytes}:report
}

const entryURL=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(import.meta.main??(entryURL&&(entryURL===import.meta.url||import.meta.resolve(entryURL)===import.meta.url))){
  const [dir,version,option,...extra]=process.argv.slice(2)
  if(!dir||!version||extra.length||option&&option!=='--http')
    throw Error('node tools/inspect/assets.mjs <pack directory> <expected version> [--http]')
  console.log(JSON.stringify(inspectAssets(dir,version,{http:!!option})))
}
