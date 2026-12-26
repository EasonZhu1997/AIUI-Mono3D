// In the opt-in page, vertical keys select one local action at a time.
// Keep the visible action and its clock while the next one is loading.
export function actionControls(page,wasm,manifest,options,apply,labels,loadBank){
  const count=manifest.clips.length
  // Do not initialize a loader or touch storage on the core's critical path.
  let bank,epoch=0,active=0,target=0,loading=false
  const report=event=>{
    if(options.trace)bank.report(event)
  }
  async function choose(next){
    const token=++epoch
    target=next
    loading=true
    try{
      page.setData({hint:labels.loading})
      if(token!==epoch)return
      if(!bank){
        const {actionBank}=await loadBank()
        if(token!==epoch)return
        bank=actionBank(wasm,manifest,options)
      }
      if(!await bank.select(next,()=>{
        active=next
        apply(next)
      })||token!==epoch)return
      loading=false
      page.setData({hint:labels.hint})
      report('ready')
    }catch(e){
      if(token!==epoch)return
      target=active
      loading=false
      page.setData({hint:labels.error})
      if(bank)report('failed')
    }
  }
  function pressure(){
    epoch++
    target=active
    bank?.pressure().then(()=>report('pressure'),()=>report('release-error'))
    if(loading){
      loading=false
      page?.setData({hint:labels.hint})
    }
  }
  return {
    pressure,
    key(event){
      if(!page)return false
      const code=event.code
      if(code!=='ArrowUp'&&code!=='ArrowDown'&&code!=='KeyR')return false
      event.preventDefault?.()
      choose(code==='KeyR'?0:(target+(code==='ArrowUp'?-1:1)+count)%count)
      return true
    },
    dispose(){
      epoch++
      bank?.dispose().then(()=>report('dispose'),()=>report('release-error'))
      page=wasm=apply=loadBank=null
    }
  }
}
