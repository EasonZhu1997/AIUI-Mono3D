// Offline manifest builder. Input paths and timestamps never enter the manifest.
import {createHash} from 'node:crypto'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {dirname,join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {brotliCompressSync,constants,gzipSync} from 'node:zlib'
import {AssetLoader} from '../lib/assets.js'

// Each source starts a new chunk even when the preceding source ends early.
// A model prefix, shared loop or transition keeps its address in every clip.
export function buildAssets({version,assets,chunkBytes=64*1024}){
  if(!Number.isSafeInteger(chunkBytes)||chunkBytes<1||chunkBytes>512*1024)
    throw RangeError('expected 1..524288 bytes per chunk')
  const chunks=new Map(),manifest={format:1,version,assets:[]}
  for(const [id,sources] of Object.entries(assets)){
    const parts=[],digest=createHash('sha256')
    let bytes=0
    for(const source of Array.isArray(sources)?sources:[sources]){
      if(!(source instanceof Uint8Array)||!source.length)throw TypeError('expected nonempty bytes for '+id)
      digest.update(source)
      bytes+=source.byteLength
      for(let offset=0;offset<source.length;offset+=chunkBytes){
        const chunk=source.subarray(offset,offset+chunkBytes)
        const sha256=createHash('sha256').update(chunk).digest('hex')
        if(!chunks.has(sha256))chunks.set(sha256,Buffer.from(chunk))
        parts.push({sha256,bytes:chunk.byteLength})
      }
    }
    manifest.assets.push({id,bytes,sha256:digest.digest('hex'),chunks:parts})
  }
  // Apply the runtime's validation rules before writing any output.
  new AssetLoader(manifest,{version})
  return {manifest,chunks}
}

export function encodeChunk(data,encoding){
  if(encoding==='identity')return data
  if(encoding==='gzip')return gzipSync(data)
  if(encoding==='br')return brotliCompressSync(data,{params:{[constants.BROTLI_PARAM_QUALITY]:5}})
  throw RangeError('unknown encoding')
}

export function writeAssets(target,{manifest,chunks},{http=false}={}){
  mkdirSync(target)
  const write=(name,data)=>writeFileSync(join(target,name),data,{flag:'wx'})
  for(const [hash,bytes] of chunks){
    write(hash+'.bin',bytes)
    if(http){
      write(hash+'.bin.br',encodeChunk(bytes,'br'))
      write(hash+'.bin.gz',encodeChunk(bytes,'gzip'))
    }
  }
  write('manifest.json',JSON.stringify(manifest,null,2)+'\n')
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [input,target,mode,...rest]=process.argv.slice(2)
  if(!input||!target||rest.length||(mode!==undefined&&mode!=='--http'))
    throw Error('node tools/assets.mjs <spec.json> <new directory> [--http]')
  const {version,assets,chunkBytes}=JSON.parse(readFileSync(input))
  const entries=Object.entries(assets).map(([id,files])=>[id,
    (Array.isArray(files)?files:[files]).map(file=>readFileSync(resolve(dirname(input),file)))])
  const pack=buildAssets({version,assets:Object.fromEntries(entries),chunkBytes})
  writeAssets(target,pack,{http:mode==='--http'})
  console.log(JSON.stringify({version,assets:entries.length,chunks:pack.chunks.size,
    rawBytes:[...pack.chunks.values()].reduce((sum,bytes)=>sum+bytes.length,0)}))
}
