// Opt-in 480 x 352 player for packaged, unmodified Misa kernels.
// The code cache still checks the complete module identity. Each instance
// owns its rows and its embedded masks. No observer receives a Wasm view.
import {qualityKernels} from './quality-eye.js'
import {qualityNow} from './quality-profile.js'
import {createPlayback} from './playback.js'
import {submitContext} from './host-capabilities.js'
import {Misa360} from '../examples/characters/misa-360/misa.js'
import {eyeLayout} from '../examples/characters/misa-360/direct.js'

// Pages from misa-360/compile.mjs. Table bytes are ALREADY counted inside
// linear memory. The kernel alone selects visibility, sector and B miss bits.
const layouts={
  '360:stock':[39,0],
  'eye-v3:stock':[39,0],
  'eye-v3:r2':[43,8192+131072],
  'eye-v3:b':[44,8192+131072+32008]
}

function variant(input){
  if(!input||Object.keys(input).some(k=>!['character','kernel','id','row','yaw','pitch','zoom','turn'].includes(k)))
    throw RangeError('Unsupported variant setting')
  const {character,kernel='stock',id=0,row=0,yaw=0,pitch=0,zoom=.95,turn=0}=input
  const key=character+':'+kernel,count=id===7?300:150
  if(typeof character!=='string'||typeof kernel!=='string'||!layouts[key]||
     !Number.isInteger(id)||id<0||id>7||!Number.isInteger(row)||row<0||row>=count||
     ![yaw,pitch,zoom,turn].every(Number.isFinite)||zoom<=0||zoom>4)
    throw RangeError('Variant or initial sample')
  const [pages,tableBytes]=layouts[key]
  return {character,kernel,id,row,count,yaw,pitch,zoom,turn,key,bytes:pages*65536,tableBytes}
}

// Reuse the same guarded present(false) ABI as DirectMisa. A fixed band
// overwrites its entire previous footprint, including transparent pixels.
// Never keep a per-instance "front" across a switch on the same canvas.
function variantDisplay(ctx,host,surface){
  const bound=host?.bindContext?.(ctx,{imageDataView:false,drawImage:false,createPattern:false,
    setTransform:false,fillRect:false,beginPath:false,desynchronized:false})
  const mask=bound?bound.capabilities:host?.probeContext?.(ctx)
  if(mask?.createImageData===false||mask?.putImageData===false||
     typeof ctx?.createImageData!=='function'||typeof ctx.putImageData!=='function')
    throw TypeError('Variant canvas')
  const bandEnabled=surface?.exclusive===true&&surface.retained===true&&surface.synchronous!==false&&
    mask?.clearRect!==false&&mask?.retained!==false&&mask?.exclusive!==false&&mask?.synchronous!==false
  let submit=mask?.flush===false?null:bound?bound.submit?.bind(bound):()=>submitContext(ctx)
  const {width,height,bandX,bandWidth,packed,rgba}=eyeLayout
  let image=null,epoch=0,narrow=false,bandBlocked=false,bandFailures=0
  let bandPuts=0,fullPuts=0,putBytes=0,clears=0
  function reset(){
    epoch++
    narrow=false
  }
  function clear(){
    reset()
    image=null
  }
  function clearer(){
    try{return ctx.clearRect}catch{return null}
  }
  function draw(actor,row,yaw,pitch,zoom,blocked){
    const {wasm}=actor,token=++epoch,prior=narrow,saved=image
    // A nested call owns a separate upload. Only a successful flush can
    // establish that both margins will still be transparent next time.
    narrow=false
    image=null
    let band=false,offset,source
    if(bandEnabled&&!blocked&&!bandBlocked&&wasm.present&&typeof clearer()==='function'){
      if(token!==epoch)return false
      const ptr=wasm.present(row,Math.cos(yaw),Math.sin(yaw),Math.cos(pitch),Math.sin(pitch),zoom,false)
      if(ptr!==0&&ptr!==packed)throw RangeError('Variant present address')
      band=ptr===packed
      offset=band?packed:rgba
    }else{
      if(token!==epoch)return false
      source=actor.raster(row,yaw,pitch,zoom)
      offset=source.byteOffset
    }
    // Allocation, layout and copy precede a destructive clear. An optional
    // allocation failure can retry once with the same render's full plane.
    for(;;){
      if(token!==epoch)return false
      const w=band?bandWidth:width,bytes=w*height*4
      let picture,data
      try{
        picture=saved?.width===w&&saved.data.byteLength===bytes?saved.picture:ctx.createImageData(w,height)
        if(token!==epoch)return false
        data=picture?.data
        if(!ArrayBuffer.isView(data)||data.BYTES_PER_ELEMENT!==1||data.byteLength!==bytes||
           data.buffer===wasm.memory.buffer||typeof data.set!=='function'||
           (picture.width??picture.w??(band?0:w))!==w||(picture.height??picture.h??(band?0:height))!==height||
           picture.data!==data)throw RangeError('Variant ImageData')
      }catch(error){
        if(token!==epoch)return false
        if(!band)throw error
        bandBlocked=true
        bandFailures++
        if(!(error instanceof RangeError||error?.code==='ENOMEM'||error?.name==='OutOfMemoryError'||
            error?.name==='NotSupportedError'))throw error
        band=false
        offset=rgba
        continue
      }
      if(token!==epoch)return false
      // A host allocation or copy can renew Wasm memory, even with grow(0).
      if(source?.buffer!==wasm.memory.buffer||source.byteOffset!==offset)
        source=new Uint8ClampedArray(wasm.memory.buffer,offset,bytes)
      try{data.set(source)}
      catch(error){
        if(token!==epoch)return false
        if(source.buffer===wasm.memory.buffer||source.byteLength)throw error
        data.set(new Uint8ClampedArray(wasm.memory.buffer,offset,bytes))
      }
      if(token!==epoch)return false
      const erase=band&&clearer()
      if(token!==epoch)return false
      const put=ctx.putImageData
      if(token!==epoch)return false
      if(typeof put!=='function')throw TypeError('Variant canvas upload')
      if(data.byteLength!==bytes||picture.data!==data||band&&typeof erase!=='function'){
        if(!band)throw RangeError('Variant upload storage')
        band=false
        offset=rgba
        continue
      }
      if(token!==epoch)return false
      try{
        if(band&&!prior){
          erase.call(ctx,0,0,width,height)
          clears++
          if(token!==epoch)return false
        }
        put.call(ctx,picture,band?bandX:0,0)
        if(band)bandPuts++
        else fullPuts++
        putBytes+=bytes
        if(token!==epoch)return false
        submit?.()
      }catch(error){
        if(token!==epoch)return false
        if(band){bandBlocked=true;bandFailures++}
        throw error
      }
      if(token!==epoch)return false
      if(data.byteLength===bytes)image=saved?.picture===picture&&saved.data===data?saved:{picture,data,width:w}
      narrow=band
      return true
    }
  }
  return {draw,reset,clear,
    resume(){const was=bandBlocked;bandBlocked=false;return was},
    stats:()=>({imageBytes:image?.data.byteLength??0,bandEnabled,bandBlocked,bandFailures,
      bandPuts,fullPuts,putBytes,clears}),
    dispose(){clear();ctx=submit=null}}
}

export function createVariantStage(ctx,{read,capacity=2,maxBytes=6*1024*1024,maxRows=150,
                                       warmMs=4,firstFrameMs=25,now=qualityNow,
                                       playback={},surface,onError,onSubmit}={}){
  if(!Number.isSafeInteger(maxBytes)||maxBytes<0||
     !Number.isSafeInteger(maxRows)||maxRows<0||maxRows>1350||
     !Number.isFinite(warmMs)||warmMs<0||!Number.isFinite(firstFrameMs)||firstFrameMs<=0||
     typeof now!=='function'||[onSubmit,onError].some(fn=>fn!=null&&typeof fn!=='function'))
    throw RangeError('Variant surface or budget')
  const {host,hz,adaptive,lowPowerHz,phaseMs,sustainedLoad}=playback
  const display=variantDisplay(ctx,host,surface)
  const modules=qualityKernels(read,{capacity}),pool=new Map()
  let retained=0,peak=0,hits=0,misses=0,evictions=0,bypasses=0,rowHits=0,rowMisses=0
  let prepared=0,prepareMs=null,warmStops=0,firstMs=null,firstMisses=0,warmHits=0
  let active=null,revision=0,dead=false,blocked=false,power=false,visible=true
  let committed=false,rateDowns=0,playHits=0,plays=0
  let keys=[new Int16Array(324),new Int16Array(324)],lastKey
  function clear(){
    committed=false
    pool.clear()
    retained=0
    modules.pressure()
    active?.entry.rows.clear()
    display.clear()
  }
  function acquire(spec,token,warm){
    const {key,bytes,tableBytes}=spec
    const retain=!blocked&&bytes<=maxBytes
    if(warm&&!retain){bypasses++;return null}
    let entry=pool.get(key)
    if(entry){
      hits++
      pool.delete(key)
      pool.set(key,entry)
      return entry
    }
    misses++
    const wasm=modules.open(spec,()=>revision===token)
    if(!wasm||revision!==token)return null
    if(wasm.memory.buffer.byteLength!==bytes)throw Error('Variant memory mismatch')
    entry={key,bytes,tableBytes,actor:new Misa360(wasm),rows:new Map(),primed:false}
    if(!retain){
      bypasses++
      modules.pressure()
      return entry
    }
    while(pool.size>=capacity||retained+bytes>maxBytes){
      const [old,item]=pool.entries().next().value
      retained-=item.bytes
      pool.delete(old)
      evictions++
    }
    pool.set(key,entry)
    retained+=bytes
    peak=Math.max(peak,retained)
    return entry
  }
  function pose(entry,k){
    const {rows,actor:{wasm}}=entry
    let row=rows.get(k)
    if(row?.buffer===wasm.memory.buffer){rowHits++;return row}
    rowMisses++
    row=new Int16Array(wasm.memory.buffer,wasm.pose(k),324)
    if(maxRows&&!blocked&&pool.get(entry.key)===entry){
      if(rows.size>=maxRows)rows.delete(rows.keys().next().value)
      rows.set(k,row)
    }
    return row
  }
  // createTimeline retains the preceding key and clip even for a hard cut.
  // A borrowed view or a per-clip closure over the instance would keep an
  // evicted heap alive. Never overwrite the last successful submission.
  function poseKey(i){
    const key=keys[0]===lastKey?keys[1]:keys[0]
    key.set(pose(active.entry,active.spec.id*150+i))
    return key
  }
  function prepare(list){
    if(dead||active||blocked||power||!visible||!warmMs)return 0
    if(!Array.isArray(list)||list.length>1350)throw RangeError('Variant warm list')
    const token=++revision
    let done=0
    try{
      const start=now(),limit=Math.min(warmMs,firstFrameMs)
      for(const input of list){
        const spec=variant(input)
        if(token!==revision)return 0
        if(now()-start>=limit){warmStops++;break}
        if(token!==revision)return 0
        const entry=acquire(spec,token,true)
        if(token!==revision)return 0
        if(!entry)continue
        // Compilation and a Wasm call are indivisible. Recheck after each
        // expensive step so we never begin the next one past the deadline.
        if(now()-start>=limit){warmStops++;break}
        if(token!==revision)return 0
        const k=spec.id*150+spec.row
        pose(entry,k)
        entry.actor.raster(k,spec.yaw,spec.pitch,spec.zoom)
        entry.primed=true
        done++
      }
      const end=now()
      if(token!==revision)return 0
      prepareMs=end-start
      prepared+=done
      return done
    }catch(error){
      if(token===revision){
        clear()
        try{onError?.(error,{phase:'prepare',fatal:false})}catch{}
      }
      return 0
    }
  }
  const loop=createPlayback({host,hz,adaptive,lowPowerHz,phaseMs,sustainedLoad,
    continuous:frame=>frame.clip.turn!==0,
    onReset:display.reset,
    draw(frame){
      const {entry,spec}=active,token=revision
      committed=false
      const {yaw,pitch,turn,zoom,id}=spec
      return display.draw(entry.actor,id*150+frame.row,yaw+frame.elapsedMs*turn/1000,pitch,zoom,blocked)&&
        token===revision
    },
    onSubmit(frame){
      const owner=active,token=revision
      observe(frame.hz)
      lastKey=frame.poseKey
      committed=true
      if(firstMs===null){
        const end=now()
        if(token!==revision)return
        firstMs=end-owner.start
        if(firstMs>firstFrameMs)firstMisses++
      }
      const {id,key}=owner.spec
      onSubmit?.({id,key,row:frame.row,elapsedMs:frame.elapsedMs})
    },
    onError(error,{phase,consecutive,fatal}){onError?.(error,{phase,consecutive,fatal})}
  })
  let rate=loop.hz
  function observe(hz){
    if(hz<rate)rateDowns++
    rate=hz
  }
  // Copy only the last submitted plane, never the mutable heap or a
  // partially rendered frame. Intended for offline comparisons.
  function copyDepth(target){
    if(!committed)return false
    if(!(target instanceof Uint32Array)||target.length!==480*352)throw RangeError('Variant depth size')
    const memory=active.entry.actor.wasm.memory.buffer
    Uint32Array.prototype.set.call(target,new Uint32Array(memory,eyeLayout.depth,target.length))
    return true
  }
  function play(input){
    if(dead||!visible)return false
    display.reset()
    const token=++revision
    const spec=variant(input),start=now()
    if(token!==revision)return false
    const cached=pool.has(spec.key)
    const entry=acquire(spec,token,false)
    if(!entry||token!==revision)return false
    const {id,count,row,turn}=spec
    const owner={spec,entry,start}
    loop.play({id,count,turn,fps:60,poseKey},{offsetMs:row*1000/60},()=>{
      active=owner
      committed=false
      plays++
      if(cached)playHits++
      if(entry.primed){warmHits++;entry.primed=false}
      firstMs=null
    },()=>token===revision)
    return active===owner&&token===revision
  }
  function stats(){
    const s=loop.stats()
    const entries=Array.from(pool.values())
    const extra=active&&!entries.includes(active.entry)?active.entry:null
    if(extra)entries.push(extra)
    return {...s,variants:{
      key:active?.spec.key??null,blocked,capacity,maxBytes,maxRows,warmMs,firstFrameMs,
      instances:pool.size,hits,misses,hitRate:hits+misses?hits/(hits+misses):null,
      plays,playHits,playHitRate:plays?playHits/plays:null,
      rowHits,rowMisses,rowHitRate:rowHits+rowMisses?rowHits/(rowHits+rowMisses):null,
      evictions,bypasses,prepared,prepareMs,warmStops,warmHits,firstMs,firstMisses,rateDowns,
      modules:modules.stats(),retainedBytes:retained,peakBytes:peak,uncachedBytes:extra?.bytes??0,
      ...display.stats(),keyBytes:keys?keys[0].byteLength*keys.length:0,
      resident:entries.map(e=>({key:e.key,bytes:e.bytes,tableBytes:e.tableBytes,rows:e.rows.size}))}}
  }
  return {prepare,play,stats,copyDepth,setPaused:loop.setPaused,
    invalidate(){if(!dead&&visible){revision++;committed=false;display.clear();loop.invalidate({surfaceLost:true})}},
    setLowPower(value){
      if(!dead&&power!==!!value){
        power=!!value
        revision++
        display.reset()
        loop.setLowPower(value)
        observe(loop.hz)
      }
    },
    pressure(){if(!dead){revision++;blocked=true;clear()}},
    resume(){if(dead)return false;const changed=display.resume()||blocked;blocked=false;return changed},
    hide(){if(visible&&!dead){visible=false;revision++;clear();loop.hide()}},
    show(){if(!visible&&!dead){visible=true;revision++;loop.show()}},
    dispose(){
      if(dead)return
      dead=true
      revision++
      clear()
      display.dispose()
      modules.dispose()
      keys=lastKey=active=ctx=onError=onSubmit=null
      loop.dispose()
    }}
}
