// Synthetic, byte-addressed storage. Each getFile() freezes a fresh snapshot.
// No page, device, clock or business assets are required.
import {buildAssets} from './assets.mjs'

export function assetFixture(size=32){
  const part=seed=>Uint8Array.from({length:size},(_,i)=>(i*73+seed)&255)
  const shared=part(1),a=part(2),b=part(3)
  const version='fixture'
  const pack=buildAssets({version,chunkBytes:size,assets:{
    first:[shared,a],next:[shared,b],reverse:[b,shared],only:shared,other:b,series:[shared,a,b]
  }})
  const [key,old,other]=pack.chunks.keys()
  const read=p=>Uint8Array.from(pack.chunks.get(p.sha256))
  const join=(...parts)=>new Uint8Array(Buffer.concat(parts))
  return {...pack,read,version,size,shared,key,old,other,
    first:join(shared,a),next:join(shared,b),series:join(shared,a,b)}
}

export function assetVolume(){
  const files=new Map(),counters={snapshots:0,reads:0,writes:0,commits:0,opens:0}
  const disk={files,counters}
  const dir={
    keys:()=>files.keys(),
    removeEntry(name){files.delete(name)},
    getFileHandle(name,{create}){
      if(!create&&!files.has(name))throw Object.assign(Error('missing'),{name:'NotFoundError'})
      if(!files.has(name))files.set(name,new Uint8Array())
      return {
        getFile(){
          counters.snapshots++
          const copy=Uint8Array.from(files.get(name))
          return {size:copy.length,arrayBuffer(){
            counters.reads++
            return disk.onRead?.(name,copy)??copy.buffer
          }}
        },
        createWritable(){
          let pending
          return {
            write(data){counters.writes++;pending=Uint8Array.from(data)},
            async close(){
              await disk.onClose?.(name,pending)
              files.set(name,pending)
              counters.commits++
            },
            abort(){}
          }
        }
      }
    }
  }
  const top={getDirectoryHandle:()=>dir}
  disk.top=top
  disk.dir=dir
  disk.storage={getDirectory(){counters.opens++;return disk.onOpen?.()??top}}
  return disk
}
