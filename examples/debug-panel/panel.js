import {PlaybackMetrics} from '../../lib/playback-metrics.js'

const panelFields={
  rate:'宿主提交 · 次/秒',p95:'绘制 P95 · ms',state:'播放状态',hz:'当前 / 目标 · Hz',
  tier:'调度档位',hit:'窗口命中率',requests:'累计缓存请求命中率',queries:'累计查表命中率',
  raster:'光栅缓存 · 当前 / 峰值',
  assets:'资源缓存 · 当前 / 峰值',assembly:'资源组装 · 当前 / 峰值',
  count:'累计提交',window:'采样窗口',error:'最近错误'
}
const panelStates={running:'播放中',paused:'已暂停',hidden:'已隐藏',error:'发生错误',
  idle:'就绪',ended:'已结束',disposed:'已释放'}
const missing='—'
const percent=value=>Number.isFinite(value)?(100*value).toFixed(1)+'%':missing
const decimal=(value,digits=0)=>Number.isFinite(value)?value.toFixed(digits):missing
const frequency=hz=>decimal(hz,2).replace(/\.00$/,'')
const budgets=(used,peak)=>Number.isFinite(used)||Number.isFinite(peak)?
  decimal(used)+' / '+decimal(peak)+' B':missing

// Mount in a dedicated <dl>. No DOM globals, polling, or second draw loop.
// Read only at publication. Player and loader remain owned by the host.
export function createDebugPanel(root,read,{enabled=true}={}){
  if(!root?.ownerDocument||typeof read!=='function')throw TypeError('Expected a panel and a snapshot function')
  let cells,capture,start,last
  function mount(){
    cells={}
    root.replaceChildren()
    const element=tag=>root.ownerDocument.createElement(tag)
    for(const [key,label] of Object.entries(panelFields)){
      const row=element('div'),term=element('dt'),value=element('dd')
      row.dataset.metric=key
      term.textContent=label
      row.append(term,value)
      root.append(row)
      cells[key]=value
    }
  }
  function publish(window,problem){
    let data
    try{data=read()}catch(error){problem=error}
    if(!capture)return
    const {runtime:s,cache,assets,error}=data??{}
    const target=s?.quality?.targetHz??s?.profile?.hz
    const fault=problem??error??s?.lastError??cache?.lastError??assets?.lastError
    const phase=problem?'面板':!error&&s?.lastError?s.lastErrorPhase:null
    const fields={
      rate:window?.spanMs>0?decimal(window.submit.count*1000/window.spanMs,1):missing,
      p95:decimal(window?.p95DrawMs,2),
      state:panelStates[s?.state]??s?.state??missing,
      hz:Number.isFinite(s?.hz)||Number.isFinite(target)?frequency(s?.hz)+' / '+frequency(target):missing,
      tier:s?.lowPower?'低功耗':s?.profile?.adaptive===true?'自适应':s?.profile?.adaptive===false?'固定':missing,
      hit:percent(window?.hitRate),
      requests:percent(cache?.requestHitRate),queries:percent(cache?.queryHitRate),
      raster:budgets(cache?.bytes,cache?.peak),
      assets:budgets(assets?.cacheBytes,assets?.cachePeak),
      assembly:budgets(assets?.bytes,assets?.peak),
      count:decimal(s?.submissions),
      window:window?window.submit.count+' 次 / '+decimal(window.spanMs)+' ms'+(window.overflow?' · 已截断':''):missing,
      error:fault?(phase?phase+' · ':'')+String(fault.message??fault):missing
    }
    for(const [key,value] of Object.entries(fields))
      if(cells[key].textContent!==value)cells[key].textContent=value
  }
  function refresh(){
    if(!capture)return
    start=last=null
    capture.reset()
    publish(null)
  }
  function setEnabled(value){
    if(!root)return
    const hidden=!value
    if(root.hidden!==hidden)root.hidden=hidden
    if(!!capture===!!value)return
    capture=value?new PlaybackMetrics(256):null
    if(capture&&!cells)mount()
    refresh()
  }
  // The first completed submission anchors the open left edge of (start,end].
  // Never feed the display-presentation channel from a host submission.
  function onSubmit(frame,info){
    if(!capture)return
    const at=info?.at
    let report
    try{
      if(last!=null&&at<last)refresh()
      if(!capture)return
      if(last==null){
        capture.input(at)
        start=last=at
        return
      }
      capture.submit(at,info.poseKey,info)
      last=at
      if(at-start<1000)return
      report=capture.report(at)
      capture.reset()
      capture.input(at)
      start=at
    }catch(error){
      capture.reset()
      start=last=null
      return publish(null,error)
    }
    publish(report)
  }
  function dispose(){
    if(!root)return
    setEnabled(false)
    if(cells)root.replaceChildren()
    root=cells=read=null
  }
  setEnabled(enabled)
  return {refresh,onSubmit,setEnabled,dispose}
}
