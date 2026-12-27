import {createResourceLifecycle} from './host-capabilities.js'

// Stop producers before discarding their destinations. Within a class the
// caller's registration order is stable. No probes, timers or per-frame work.
const resourceOrder=['slot','loader','io','spatial','cache','store']

function resourceEntries(list){
  if(!Array.isArray(list))throw TypeError('expected resource descriptors')
  const byIdentity=new Map()
  function add({resource,kind,name,owned=true},parent){
    if(!resource||typeof resource!=='object'&&typeof resource!=='function'||
        !resourceOrder.includes(kind)||typeof owned!=='boolean'||
        name!=null&&(typeof name!=='string'||!name.trim()))throw TypeError('invalid resource descriptor')
    const prior=byIdentity.get(resource)
    if(prior){
      if(prior.kind!==kind||!parent&&prior.owned!==owned)throw Error('conflicting resource registration')
      if(!parent||!owned)return
      // A private store is already cancelled and released by its loader,
      // including when a caller also lists the very same store explicitly.
      if(prior.parent&&prior.parent!==parent)throw Error('multiple resource owners')
      prior.parent=parent
      prior.owned=parent.owned
      return
    }
    byIdentity.set(resource,{resource,kind,name:name??(parent?parent.name+'.'+kind:kind),
      owned:parent?owned&&parent.owned:owned,parent:owned?parent:null})
  }
  for(const item of list)add(item)
  for(const entry of [...byIdentity.values()]){
    if(entry.kind==='loader')for(const link of entry.resource.resourceLinks?.()??[])add(link,entry)
  }
  return [...byIdentity.values()].sort((a,b)=>resourceOrder.indexOf(a.kind)-resourceOrder.indexOf(b.kind))
}

function resourceMessage(error){
  try{return String(error?.message??error)}catch{return 'resource error'}
}

function resourceSnapshot({name,kind,owned,parent,resource}){
  const row={name,kind,owned,managedBy:parent?.name??null}
  try{
    const probe=resource.resourceStats??resource.stats
    const state=typeof probe==='function'?probe.call(resource):null
    if(!Number.isSafeInteger(state?.bytes)||state.bytes<0)throw Error('resource bytes unavailable')
    // Keep only scalar diagnostics. Neither errors nor native handles should
    // keep an entire disposed scene reachable from a telemetry sample.
    for(const key of ['bytes','peak','limit','active','queued','pending','loads','jobs',
        'entries','wasmBytes','cacheBytes','cacheKnown','ownsStore','prefetchBytes','snapshotBytes','persistentBytes',
        'persistentLimit','indexed','disposed','blocked']){
      const value=state[key]
      if(value===null||typeof value==='boolean'||Number.isSafeInteger(value)&&value>=0)row[key]=value
    }
    row.lastError=state.lastError==null?null:resourceMessage(state.lastError)
  }catch(error){
    row.bytes=null
    row.lastError=resourceMessage(error)
  }
  return row
}

// limitBytes is a sampled, reclaimable RAM target. Local allocation limits
// remain authoritative. Pressure is an immediate broadcast, enforce is an
// explicit checkpoint that waits and re-measures before each further eviction.
export function createResourceBudget(list,{limitBytes=Number.MAX_SAFE_INTEGER,events,
  onError,onLowPower,onThermal}={}){
  if(!Number.isSafeInteger(limitBytes)||limitBytes<0)throw RangeError('invalid resource budget')
  let entries=resourceEntries(list),peak=0,epoch=0,checking=null,fault=null
  list=null
  function adapter(entry){
    const {resource}=entry
    const port={resourceStats:()=>resourceSnapshot(entry)}
    if(!entry.owned||entry.parent)return port
    // Resolve native getters inside the lifecycle's intent checks. In
    // particular, use guarded lookups for both hide and resume fallbacks.
    for(const action of ['show','hide','pressure','resume','resumeCache','dispose']){
      Object.defineProperty(port,action,{get(){
        epoch++
        const fn=resource[action]
        return fn==null?null:()=>Reflect.apply(fn,resource,[])
      }})
    }
    return port
  }
  const life=createResourceLifecycle(entries.map(adapter),{events,onError,onLowPower,onThermal,resumeCache:true})
  function stats(){
    const {resources,disposed,pending,lastError}=life.stats()
    let bytes=0,borrowedBytes=0,persistentBytes=0,persistentKnown=true,incomplete=false,blocked=disposed
    for(const row of resources){
      if(!row.owned){borrowedBytes+=row.bytes??0;continue}
      if(row.bytes===null)incomplete=true
      bytes+=row.bytes??0
      if(row.persistentBytes===null)persistentKnown=false
      persistentBytes+=row.persistentBytes??0
      if(row.blocked)blocked=true
    }
    if(![bytes,borrowedBytes,persistentBytes].every(Number.isSafeInteger))throw RangeError('resource total overflow')
    peak=Math.max(peak,bytes)
    const overBytes=Math.max(0,bytes-limitBytes)
    return {bytes,peak,limitBytes,overBytes,borrowedBytes,persistentBytes,persistentKnown,
      incomplete,blocked:blocked||incomplete||overBytes>0,disposed,pending:pending+Number(!!checking),
      lastError:lastError??fault,resources}
  }
  async function trim(token,ticket){
    let failure
    try{
      for(let i=0;i<entries.length&&token===epoch;i++){
        const entry=entries[i]
        if(!entry.owned||entry.parent)continue
        const sample=stats()
        if(token!==epoch||!sample.overBytes||sample.disposed)break
        const row=sample.resources[i]
        // Empty loaders can still own a private cache. A pending slot can
        // be preparing an actor after the last transport has completed.
        if(row.disposed||row.bytes===0&&!row.pending&&!(row.kind==='loader'&&row.ownsStore&&row.cacheBytes))continue
        try{
          const pressure=entry.resource.pressure
          if(token!==epoch)break
          const result=pressure==null?undefined:Reflect.apply(pressure,entry.resource,[])
          if(result!==ticket&&result?.then)await result
        }catch(error){
          failure??=error||Error('resource pressure failed')
          fault=resourceMessage(failure)
          try{
            const notice=onError?.(error,'enforce')
            if(notice?.then)Promise.resolve(notice).catch(()=>{})
          }catch{}
        }
      }
    }finally{checking=null}
    if(failure)throw failure
    return stats()
  }
  function enforce(){
    if(checking)return checking
    let finish
    const ticket=new Promise(resolve=>{finish=resolve})
    checking=ticket
    finish(trim(++epoch,ticket))
    return ticket
  }
  return {
    stats,enforce,show:life.show,hide:life.hide,pressure:life.pressure,resume:life.resume,
    dispose(){
      epoch++
      const done=life.dispose()
      entries=[]
      return done
    }
  }
}
