// Offline contract from 0.16.1 (d5ecd1c6). Preserve existing names, kinds,
// prototype members and built-in assets while accepting additional exports.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {characterABI,AssetLoader} from 'aiui-mono3d'

const read=file=>JSON.parse(readFileSync(new URL(file,import.meta.url)))
const contract=read('./compatibility-016.json')
const pkg=read('../package.json')

export function verifyModule(key,expected,api){
  for(const [name,kind] of Object.entries(expected)){
    const label=key+' '+name
    assert(Object.hasOwn(api,name),'Missing export '+label)
    const value=api[name]
    assert.equal(typeof value,Array.isArray(kind)?'function':kind,label+' changed kind')
    if(Array.isArray(kind))for(const member of kind)
      assert(value.prototype&&member in value.prototype,'Missing '+label+'.'+member)
  }
}

export function verifyAsset(key,expected,bytes){
  const hash=createHash('sha256').update(bytes).digest('hex')
  assert.equal(hash,expected.sha256,'Asset mismatch '+key)
  if(key.endsWith('.wasm'))assert(WebAssembly.validate(bytes),'Invalid Wasm '+key)
}

export async function verifyCompatibility(){
  assert.equal(characterABI,1)
  // Pin the additional renderer independently of the 0.16.1 asset contract.
  verifyAsset('./mono3d-2x.wasm',{sha256:'1ec0f4e871448292224be18e5c2ea83943c83d27f97b654f5c005292077ad329'},
    readFileSync(fileURLToPath(import.meta.resolve('aiui-mono3d/mono3d-2x.wasm'))))
  const pin={bytes:1,sha256:createHash('sha256').update(Uint8Array.of(1)).digest('hex')}
  const assetsV1=[{id:'a',...pin,chunks:[pin]}]
  const loader=new AssetLoader({version:'v',format:1,assets:assetsV1},{version:'v',read:assert.fail})
  await loader.dispose()
  assert.throws(()=>new AssetLoader({version:'v',format:2,assets:assetsV1},{version:'v',read:assert.fail}),
    /asset manifest version mismatch/)
  let modules=0,assets=0
  for(const [key,expected] of Object.entries(contract)){
    assert(Object.hasOwn(pkg.exports,key),'Missing package path '+key)
    const specifier=pkg.name+key.slice(1)
    if(/^[a-f0-9]{64}$/.test(expected.sha256)){
      verifyAsset(key,expected,readFileSync(fileURLToPath(import.meta.resolve(specifier))))
      assets++
    }else{
      verifyModule(key,expected,await import(specifier))
      modules++
    }
  }
  return {baseline:'0.16.1',version:pkg.version,modules,assets,characterABI,format:1}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify(await verifyCompatibility()))
