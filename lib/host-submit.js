export function hostProperty(object,name){
  try{return object?.[name]}catch{}
}
export function flush(ctx,valid,t){
  const fn=hostProperty(ctx,'flush')
  if((!valid||valid(t))&&typeof fn==='function')return flush.call.call(fn,ctx)
}

export function bindFrame(ctx,host,{upload=false,view=false,live},valid){
  const requested={putImageData:upload,imageDataView:view,createPattern:false,
    setTransform:false,fillRect:false,drawImage:false,beginPath:false,desynchronized:false}
  const bound=host?.bindContext?.(ctx,requested)
  const mask=bound?bound.capabilities:host?.probeContext?.(ctx,requested)
  const allowed=!upload||mask?.putImageData!==false&&mask?.createImageData!==false
  // Stage permits live replacement.
  const submit=mask?.flush===false?null:!bound?(t=0)=>flush(ctx,valid,t):
    live?()=>bound.submit?.():bound.submit?.bind(bound)
  return {mask,submit:valid&&bound&&submit?()=>submit():submit,allowed}
}
