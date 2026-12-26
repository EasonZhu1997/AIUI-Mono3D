import {AssetLoader,AssetSlot} from '../../lib/assets.js'
import {poseWriter} from './poses.js'
import {actionSource,traceAction} from './source.js'

// Clips and their SHA-256 pins are compiled from assets/manifest.json.
// Only the locally installed script chooses a motion layout and destination.
export function actionBank(wasm,manifest,options={}){
  const {version,kind,clips}=manifest
  const source=actionSource(options)
  let writer=poseWriter(wasm,kind,clips)
  const slot=new AssetSlot(null)
  const loader=new AssetLoader(manifest,{version,store:source.assets.store,digest:options.digest,
    read:source.assets.readChunk,retries:0,maxBytes:512*1024,concurrency:2})
  let epoch=0,closed=false,disposal,pending
  // The slot owns one private assembly. A repeated choice of that same
  // in-flight table replaces only the waiter, never decoding the table twice.
  function load(index){
    return new Promise((resolve,reject)=>{
      if(pending?.index===index){
        pending.reject(Object.assign(Error('asset load cancelled'),{name:'AbortError'}))
        pending.resolve=resolve
        pending.reject=reject
        return
      }
      const job=pending={index,resolve,reject}
      function finish(fn,value){
        if(pending===job)pending=null
        fn(value)
      }
      try{
        slot.select(loader,clips[index].id,{offline:source.assets.offline})
          .then(bytes=>finish(job.resolve,bytes),error=>finish(job.reject,error))
      }catch(error){finish(job.reject,error)}
    })
  }
  async function close(){
    let result
    try{
      slot.dispose()
      writer.clear()
    }finally{
      writer=wasm=null
      result=await Promise.all([loader.dispose(),source.dispose(disposal)])
    }
    return result
  }
  return {
    stats:()=>({...loader.stats,...loader.resourceStats(),...source.stats(),slot:slot.resourceStats(),
      current:writer?.current??null,activeBytes:writer?.activeBytes??0}),
    usage:source.usage,
    report(event){traceAction(event,this.stats(),source.usage)},
    async select(index,publish){
      if(closed)throw Error('Action bank closed')
      if(!Number.isInteger(index)||index<0||index>=clips.length)throw RangeError('Motion index')
      const token=++epoch
      if(!index||writer.current===index){
        pending=null
        slot.reset()
        if(token!==epoch)return false
        if(!index)writer.clear()
        publish?.(index)
        return true
      }
      try{
        const bytes=await load(index)
        if(token!==epoch)return false
        writer.install(index,bytes)
        publish?.(index)
        return true
      }finally{
        // The selected table now lives in the fixed Wasm allocation.
        if(token===epoch)slot.reset()
      }
    },
    pressure(){
      if(closed)return disposal
      const token=++epoch
      pending=null
      // Retire old cache work before abort handlers can start new reads.
      // A replacement selected inside abort owns the slot and loader now.
      let cache
      try{cache=source.pressure()}catch(error){cache=Promise.reject(error)}
      if(token===epoch)slot.reset()
      return Promise.all([token===epoch&&loader.pressure(),cache])
    },
    dispose(){
      if(!closed){
        closed=true
        epoch++
        pending=null
        // Publish the shared close before an abort listener can re-enter.
        let finish
        disposal=new Promise(resolve=>{finish=resolve})
        finish(close())
      }
      return disposal
    }
  }
}
