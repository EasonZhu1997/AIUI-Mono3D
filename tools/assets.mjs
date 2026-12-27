// Offline manifest builder. Input paths and timestamps never enter the manifest.
import {createHash} from 'node:crypto'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {dirname,join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {parseArgs} from 'node:util'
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

// Validate chunk pins, ordered whole-asset hashes and the expected version
// before publishing. A short chunk may be a legitimate source boundary.
export function verifyAssets(manifest,version,read){
  new AssetLoader(manifest,{version})
  let rawBytes=0
  const seen=new Set()
  for(const asset of manifest.assets){
    const digest=createHash('sha256')
    for(const part of asset.chunks){
      const data=read(part.sha256,part.bytes,!seen.has(part.sha256))
      if(!(data instanceof Uint8Array)||data.length!==part.bytes||
          createHash('sha256').update(data).digest('hex')!==part.sha256)
        throw Error(asset.id+': chunk length or SHA-256 mismatch '+part.sha256)
      if(!seen.has(part.sha256))rawBytes+=data.length
      seen.add(part.sha256)
      digest.update(data)
    }
    if(digest.digest('hex')!==asset.sha256)throw Error(asset.id+': ordered asset SHA-256 mismatch')
  }
  return {version,assets:manifest.assets.length,chunks:seen.size,rawBytes}
}

function quality({brQuality=5,gzipLevel=6}){
  if(!Number.isInteger(brQuality)||brQuality<0||brQuality>11||
     !Number.isInteger(gzipLevel)||gzipLevel<0||gzipLevel>9)
    throw RangeError('Expected Brotli quality 0..11 and gzip level 0..9')
  return {brQuality,gzipLevel}
}
export function encodeChunk(data,encoding,options={}){
  if(encoding==='identity')return data
  const {brQuality,gzipLevel}=quality(options)
  if(encoding==='gzip')return gzipSync(data,{level:gzipLevel})
  if(encoding==='br')return brotliCompressSync(data,{params:{[constants.BROTLI_PARAM_QUALITY]:brQuality}})
  throw RangeError('unknown encoding')
}

export function writeAssets(target,{manifest,chunks},options={}){
  const {http=false}=options,levels=quality(options)
  const report=verifyAssets(manifest,manifest.version,hash=>chunks.get(hash))
  if(chunks.size!==report.chunks)throw Error('Unreferenced chunks')
  const json=JSON.stringify(manifest,null,2)+'\n'
  if(http)report.compression={...levels,brBytes:0,gzipBytes:0}
  mkdirSync(target)
  const write=(name,data)=>writeFileSync(join(target,name),data,{flag:'wx'})
  for(const [hash,bytes] of chunks){
    write(hash+'.bin',bytes)
    if(http){
      const br=encodeChunk(bytes,'br',levels),gz=encodeChunk(bytes,'gzip',levels)
      write(hash+'.bin.br',br)
      write(hash+'.bin.gz',gz)
      report.compression.brBytes+=br.length
      report.compression.gzipBytes+=gz.length
    }
  }
  write('manifest.json',json)
  return report
}

// Early Node 22 resolves the module URL but may keep a symlink in argv.
const entryURL=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(import.meta.main??(entryURL&&(entryURL===import.meta.url||import.meta.resolve(entryURL)===import.meta.url))){
  const {positionals:[input,target,...rest],values}=parseArgs({allowPositionals:true,options:{
    http:{type:'boolean'},report:{type:'boolean'},'br-quality':{type:'string'},'gzip-level':{type:'string'}}})
  const level=name=>values[name]===undefined?undefined:/^\d+$/.test(values[name])?Number(values[name]):NaN
  const brQuality=level('br-quality'),gzipLevel=level('gzip-level')
  if(!input||!target||rest.length||(!values.http&&(brQuality!==undefined||gzipLevel!==undefined)))
    throw Error('node tools/assets.mjs <spec.json> <new directory> [--http [--br-quality N] [--gzip-level N]] [--report]')
  const {version,assets,chunkBytes}=JSON.parse(readFileSync(input))
  const entries=Object.entries(assets).map(([id,files])=>[id,
    (Array.isArray(files)?files:[files]).map(file=>readFileSync(resolve(dirname(input),file)))])
  const pack=buildAssets({version,assets:Object.fromEntries(entries),chunkBytes})
  const report=writeAssets(target,pack,{http:values.http,brQuality,gzipLevel})
  if(!values.report)delete report.compression
  console.log(JSON.stringify(report))
}
