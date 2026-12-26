// Invoked in a fresh Node process per round. Only the temporary chunk
// directory survives. The "online" reader is entirely in memory.
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {AssetLoader,AssetSlot} from '../../lib/assets.js'
import {buildAssets} from '../assets.mjs'

const [dir,mode]=process.argv.slice(2)
if(!dir||!['cold','offline','repair'].includes(mode))throw Error('expected directory and cache round')
const version='synthetic'
const demo=Uint8Array.from({length:84},(_,i)=>i)
const {manifest,chunks}=buildAssets({version,assets:{demo},chunkBytes:1})
const store={
  get(hash){
    try{return readFileSync(join(dir,hash))}
    catch(e){if(e.code!=='ENOENT')throw e}
  },
  put(hash,bytes){writeFileSync(join(dir,hash),bytes)}
}
const loader=new AssetLoader(manifest,{version,store,read:({sha256})=>chunks.get(sha256)})
const slot=new AssetSlot(null)
let rejected=false
try{await slot.select(loader,'demo',{offline:mode==='offline'})}
catch(error){
  if(!error.message.startsWith('offline cache miss '))throw error
  rejected=true
}
const {hits,requests,invalid}=loader.stats
console.log(JSON.stringify({rejected,hits,requests,invalid,bytes:slot.current&&[...slot.current]}))
