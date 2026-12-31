// Debug pages only. Keep the production drawing code, native method
// receivers and argument counts. No frame callbacks or presentation claims.
import {change} from './codec.mjs'

function capture(){
  const now=()=>typeof performance!=='undefined'&&performance.now?performance.now():Date.now()
  let window,previous,priorPose,next,gaps
  function reset(){
    window={submits:0,changes:null,drawMs:0,rasterMs:0,copyMs:0,putMs:0,putBytes:0,puts:0,
      flushHookMs:0,flushAvailable:null,layerFps:null,deviceCpu:null}
    gaps=[]
  }
  reset()
  const api={now,
    elapsed(key,start,bytes){
      window[key]+=Math.max(0,now()-start)
      if(bytes!=null){window.puts++;window.putBytes+=bytes}
    },
    bind(available){api.available=available},
    submit(frame,{at,costMs,poseKey}){
      if(previous!=null&&at<previous)api.clear()
      if(previous!=null)gaps.push(at-previous)
      else next=at+5000
      window.startMs??=previous??at
      previous=at
      if(priorPose&&poseKey){
        window.changes??=0
        for(let i=0;i<poseKey.length;i++)if(priorPose[i]!==poseKey[i]){
          window.changes++
          break
        }
      }
      if(poseKey)priorPose=poseKey
      window.submits++
      window.drawMs+=costMs
      if(at<next&&gaps.length<511)return
      gaps.sort((a,b)=>a-b)
      console.log('MONO3D sample '+JSON.stringify({...window,endMs:at,wallMs:Date.now(),
        flushAvailable:api.available,gapCount:gaps.length,p95GapMs:gaps[Math.ceil(.95*gaps.length)-1],
        longestMs:gaps[gaps.length-1]}))
      next=at+5000
      reset()
    },
    clear(){previous=priorPose=null;reset()}}
  return api
}

export function probe(page,name,{trace,uncached,double,full}){
  const gym=name.startsWith('gym-'),record=name==='recording'
  if(uncached)page=change(page,'cycleBytes:16*1024*1024','cycleBytes:0')
  if(double){
    page=change(page,'let image=ctx.createImageData(width,height)',
      'let image=ctx.createImageData(width,height),spare=ctx.createImageData(width,height)')
    page=change(page,'    image.data.set(pixels)',
      '    const old=image;image=spare;spare=old\n    image.data.set(pixels)')
    page=change(page,'active=image=ctx=scene=','spare=active=image=ctx=scene=')
  }
  if(full)page=change(page,'exclusive:true,retained:true','exclusive:true,retained:false')
  if(!trace)return page
  page=change(page,'export default {','const sampleInk=('+capture.toString()+')()\nexport default {')
  page=change(page,'onHide(){','onHide(){sampleInk.clear();')
  function span(key,line,bytes=''){
    const v='ink_'+key
    page=change(page,'\n'+line+'\n','\nconst '+v+'=sampleInk.now()\n'+line+
      '\nsampleInk.elapsed("'+key+'",'+v+(bytes?','+bytes:'')+')\n')
  }
  if(gym){
    page=change(page,'createGym(ctx,{meta:catalog,','createGym(ctx,{onSubmit:sampleInk.submit,meta:catalog,')
    page=change(page,'const display=bindDisplay(ctx,host)','const display=bindDisplay(ctx,host)\n  sampleInk.bind(!!display.capabilities?.flush)')
    span('rasterMs','    const pixels=raster(rack.current,active,pose,frame.row,view,frame)')
    span('copyMs','    image.data.set(pixels)')
    span('putMs','        ctx.putImageData(data,0,0)','pixels.byteLength')
  }else{
    page=change(page,'const caps=binding.capabilities','const caps=binding.capabilities\n  sampleInk.bind(!!caps?.flush)')
    span('copyMs','        dst.set(top||banded?pixels.subarray(1920*top,1920*top+size):pixels)')
    span('putMs','        put.call(ctx,frame,0,top)','size')
    if(record){
      span('flushHookMs','      submit?.()')
      span('rasterMs','        model.draw(t,pathTest||order[stage],yaw);')
      span('rasterMs','        native(t,yaw);')
      page=change(page,'pacer.submit(cost);','pacer.submit(cost);if(valid())sampleInk.submit(null,{at:now+cost,costMs:cost});')
    }else{
      span('rasterMs','            const pixels=draw(heldTime,heldMatrix)')
      page=change(page,'openCube(ctx,bytes,{scene,','openCube(ctx,bytes,{onSubmit:sampleInk.submit,scene,')
    }
  }
  span('flushHookMs','        submit?.()')
  return page
}
