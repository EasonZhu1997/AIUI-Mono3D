// A synchronous observer never receives a canvas, clock, mutable pose or
// internal actor. This is an API boundary for trusted code, not a JS sandbox.
function readOnlyStage(value){
  if(value&&typeof value==='object'&&!Object.isFrozen(value)){
    for(const child of Object.values(value))readOnlyStage(child)
    Object.freeze(value)
  }
  return value
}

export function stagePlugins(plugins,{scene,stats,metrics,version,onError}){
  const entries=Array.from(new Set(plugins))
  let busy=false
  function close(i){
    const plugin=entries[i]
    entries[i]=null
    if(plugin)invoke(plugin,i,'dispose')
  }
  function invoke(plugin,i,method,value){
    try{
      const result=plugin[method]?.(value)
      if(result?.then){
        Promise.resolve(result).catch(()=>{})
        throw TypeError('Stage plugins must be synchronous')
      }
    }catch(error){
      if(method!=='dispose')close(i)
      try{onError?.(error,{phase:'plugin.'+method,index:i,fatal:false})}catch{}
    }
  }
  function send(method,value){
    if(busy)return
    const token=version()
    busy=true
    try{
      readOnlyStage(value)
      for(let i=0;i<entries.length&&version()===token;i++)
        if(entries[i])invoke(entries[i],i,method,value)
    }finally{busy=false}
  }
  send('install',{scene,stats(){
    const state=stats()
    // Never freeze or return a host's exception object.
    state.lastError=typeof state.lastError?.message==='string'?state.lastError.message:null
    return readOnlyStage(state)
  },metrics:()=>readOnlyStage(metrics())})
  return {
    get busy(){return busy},
    frame:frame=>send('onFrame',frame),
    event:event=>send('onEvent',event),
    dispose(){
      for(let i=entries.length-1;i>=0;i--)close(i)
      entries.length=0
    }
  }
}
