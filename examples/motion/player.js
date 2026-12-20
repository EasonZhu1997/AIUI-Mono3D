// Same foreground loop on glasses and in the offline browser demo.
import { MotionTransition, MotionWarmup } from '../../lib/transition.js'
import { createRowDecoder } from '../../lib/rows.js'

export async function motionPlayer({ctx, clips, palette, kernel, bytes, clock, request, cancel, update}){
  const gate=new MotionTransition()
  const warm=new MotionWarmup({maxBytes:4*1024*1024,frames:12,estimateMs:5})
  const decode=await createRowDecoder(kernel,new Uint8Array(palette))
  let action=0,active=null,prepared=[],surface=null,loop=null,epoch=0,elapsed=0,prev=0
  let shown=-1,slot=-1,paused=false,enabled=true,hidden=true,dead=false,error=false
  let start=0,draws=0,rate=0,lastUpdate=0,hit=0
  const allocate=c=>ctx.createImageData(c.width,c.height)
  const load=async id=>{
    const c=clips[id],buf=await bytes(id)
    if(buf.byteLength!==c.offset+c.bytes)throw Error('invalid clip length')
    const idx=new Uint32Array(buf,c.offset,c.count+1),base=idx.byteLength
    if(idx[0]!==base||idx[c.count]!==c.bytes)throw Error('invalid clip index')
    return {...c,offsets:Array.from(idx,x=>x-base),data:new Uint8Array(buf,c.offset+base)}
  }
  const prepare=id=>({
    id,bytes:clips[id].width*clips[id].height*4,count:clips[id].count,
    load:()=>load(id),
    paint:(clip,index)=>{
      const pic=allocate(clip)
      decode(clip,index,pic.data)
      return pic
    }
  })
  function notify(){
    update({action,paused,enabled,loading:!active,error,hz:enabled?gate.hz:60,
            rate,hit,ready:warm.queue.reduce((sum,item)=>sum+item.images.length,0)})
  }
  function stop(){
    if(loop!=null)cancel(loop)
    loop=null
  }
  function clear(){
    stop();epoch++;active=null;prepared=[];surface=null;hit=0
    warm.reset();gate.reset()
  }
  function fail(){
    clear();error=true;notify()
  }
  function tick(){
    loop=null
    if(dead||hidden||!active)return
    try{
      const now=clock()
      elapsed+=Math.max(0,now-prev);prev=now
      const natural=Math.floor(elapsed*60/1000)
      const full=!enabled||gate.hz===60
      // Limit callback jitter to a single source tick. A longer pause seeks.
      const target=full&&slot>=0&&Math.abs(natural-slot-1)<2?slot+1:natural
      const i=target%active.count
      const due=!enabled||gate.ready(now,active.quiet[i]==='1')
      if((due||paused)&&i!==shown){
        const pic=prepared[i]||surface
        if(!prepared[i])decode(active,i,pic.data)
        if(shown===-1)ctx.clearRect(0,0,480,352)
        ctx.putImageData(pic,active.x,active.y)
        if(ctx.flush)ctx.flush()
        slot=target;shown=i;draws++
        if(prepared.length&&slot>=prepared.length)prepared=[]
      }
      if(paused)return
      if(enabled){
        const end=clock()
        if(gate.hz>=50&&end-now<=5)warm.idle(gate.budget(end))
        gate.submitted(clock()-now)
      }
      if(now-start>=1000){
        rate=Math.round(draws*10000/(now-start))/10
        start=now;draws=0
      }
      if(now-lastUpdate>105){notify();lastUpdate=now}
      loop=request(tick)
    }catch(e){fail()}
  }
  function play(keep){
    stop()
    prev=start=clock();draws=rate=0
    gate.begin(prev,keep);notify();tick()
  }
  async function select(id,position=0){
    if(dead||hidden)return
    if(!Number.isInteger(id)||id<0||id>=clips.length)throw new RangeError('clip')
    const task=++epoch,cache=enabled?warm.take(id):null
    stop();action=id;active=null;surface=null;prepared=[]
    hit=0;elapsed=position;slot=shown=-1;error=false;rate=0
    try{
      const clip=cache?cache.data:await load(id)
      if(task!==epoch||hidden||dead)return
      active=clip;prepared=cache?cache.images:[];hit=prepared.length
      surface=allocate(clip)
      if(enabled)warm.plan([prepare((id+1)%clips.length),prepare((id+clips.length-1)%clips.length)])
      play(hit>0)
    }catch(e){if(task===epoch)fail()}
  }
  return {
    select,
    move(delta){return select((action+delta+clips.length)%clips.length)},
    switchMode(){
      if(dead||hidden)return
      enabled=!enabled
      warm.reset();gate.reset()
      return select(action,elapsed)
    },
    toggle(){
      if(dead||hidden||!active)return
      paused=!paused
      if(paused){stop();rate=0;notify()}else play(true)
    },
    show(id=action){
      if(!hidden||dead)return
      hidden=false;return select(id,elapsed)
    },
    hide(){hidden=true;clear()},
    dispose(){dead=true;clear()}
  }
}
