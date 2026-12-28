// Measurement-only generator. No import from an application module, CLI
// transport, permission request, storage access, or production activation.
import {change} from './codec.mjs'

// All columns are relative. Preserve the host epoch only at the start
// boundary required by the independent collector. Never log a pose.
export function shortBuffer(send){
  const rows=new Float64Array(8192*8)
  let used=0
  return {
    submit(t,a,b,c,ms,key,yaw,hit){
      if(used===rows.length)return false
      rows[used++]=Math.round(t*1000)
      rows[used++]=Math.round(a*1000)
      rows[used++]=Math.round(b*1000)
      rows[used++]=Math.round(c*1000)
      rows[used++]=Math.round(ms*1000)
      rows[used++]=key
      rows[used++]=Math.round(yaw*1800000/Math.PI)
      rows[used++]=hit==null?NaN:+hit
      return true
    },
    finish(){
      // Drain after the last measurement, never on the measured frame path.
      // NaN becomes JSON null, including the non-character pose column.
      for(let i=0;i<used;i+=80)
        send(['rows',i/8,Array.from(rows.subarray(i,Math.min(used,i+80)))])
    }
  }
}

// Fixed bins and the 10 ms sweep deliberately have separate fields.
// Only a completed minute is emitted. A delayed wake closes every elapsed
// interval, including empty seconds, without borrowing the next event.
export function minuteBuffer(send,cache,trace){
  const times=new Float64Array(8192),gaps=new Float64Array(8192),fixed=new Uint16Array(60)
  let begin=0,n=0,k=0,last=null,max=0,late=0,submits=0,hits=0,measured=0,cost=0,slow=[]
  function advance(to){
    while(to-begin>=60000){
      let lo=0,hi=0,worst=Infinity
      for(let edge=0;edge<=59000;edge+=10){
        while(lo<n&&times[lo]<edge)lo++
        while(hi<n&&times[hi]<edge+1000)hi++
        worst=Math.min(worst,hi-lo)
      }
      gaps.subarray(0,k).sort()
      begin+=60000
      send(['min',begin/60000,begin,submits,n,Math.min(...fixed),
        k?gaps[Math.ceil(k*.95)-1]:null,k?max:null,late,measured?hits:null,
        submits?cost/submits:null,cache(),worst])
      for(let i=0;i<slow.length;i+=10)send(['gaps',begin/60000,i,slow.slice(i,i+10)])
      n=k=max=late=submits=hits=measured=cost=0
      fixed.fill(0)
      slow.length=0
    }
  }
  return {
    submit(t,a,b,c,ms,key,yaw,hit,changed){
      advance(c)
      submits++
      cost+=c-t
      if(hit!=null){measured++;if(hit)hits++}
      if(!changed)return true
      if(n===times.length)return false
      if(last!=null){
        const gap=c-last
        gaps[k++]=gap
        max=Math.max(max,gap)
        if(gap>50)late++
        if(trace&&gap>100)slow.push([last,c,t,a,b])
      }
      last=c
      times[n++]=c-begin
      fixed[Math.floor((c-begin)/1000)]++
      return true
    },
    finish:advance
  }
}

export function session(tag,seconds,character,offset,trace,buffer,stop,stopHidden=false){
  const now=()=>typeof performance!=='undefined'&&performance.now?performance.now():Date.now()
  const send=values=>console.log(tag+JSON.stringify(values))
  let page,start=null,prev=null,key=NaN,closed=false,rows=0,prior=-Infinity
  const segments=[]
  let turn=false
  let samples=buffer(send,()=>page?.loop?.cacheBytes??null,trace)
  function finish(reason,at=now(),caller){
    if(closed||caller&&page&&caller!==page)return
    closed=true
    const ms=start==null?0:at-start
    try{
      if(reason!=='complete')send(['interrupted',rows,ms])
      if(!character){
        if(!segments.length&&seconds===60)send(['frames',0,'Cube',rows])
        for(const [i,name] of segments.entries())if(name)send(['frames',i,name[0],name[1]])
      }
      samples.finish(Math.min(seconds*1000,Math.max(0,ms)))
    }finally{
      // The registry and cancelled host jobs can outlive a closed meter.
      // Detach even if the sink failed. Never emit a success on failure.
      const owner=page
      samples=prev=page=null
      if(reason==='complete'||reason==='invalid'||stopHidden&&owner)stop(owner,reason)
    }
    send(['finish',rows,reason,ms])
  }
  return {
    get done(){return closed},
    owns(owner){return !closed&&page===owner},
    ready(owner){
      if(closed||page&&page!==owner)return false
      if(!page){page=owner;send(['ready',seconds,trace?1:0,character?1:0])}
      return !closed
    },
    start(time){
      if(start!=null||closed)return
      start=time
      send(['start',time,Date.now()])
    },
    segment(i,name){
      send(['seg',i,name,Date.now()])
      if(!character)segments[i]=[name,0]
    },
    due(time){
      if(closed)return true
      if(!Number.isFinite(time)||start!=null&&time<start){finish('invalid');return true}
      if(start==null){
        this.start(time)
        if(offset&&seconds===84)this.segment(0,'side')
      }
      if(offset&&seconds===84&&!turn&&time-start>=42000&&time-start<84000){
        turn=true
        this.segment(1,'turn')
      }
      if(time-start>=seconds*1000)finish('complete',time)
      return closed
    },
    enter(){this.p0=now()},
    painted(){this.p1=now()},
    submit(t,end,ms,row,pose,yaw,hit){
      if(closed)return
      this.start(t)
      if(!Number.isFinite(end)||!Number.isFinite(t)||end<t||end<prior||t<start||!Number.isFinite(end-start)){
        send(['error','clock']);finish('invalid');return
      }
      if(end-start>=seconds*1000){finish('complete',end);return}
      prior=end
      let changed=false
      if(character){
        if(!pose?.length||prev&&prev.length!==pose.length){
          send(['error','pose']);finish('invalid');return
        }
        if(prev)for(let i=0;i<pose.length;i++)if(prev[i]!==pose[i]){changed=true;break}
        if(!prev||changed){
          key=offset+row
          if(!prev)prev=new pose.constructor(pose)
          else prev.set(pose)
        }
      }
      if(!samples.submit(t-start,this.p0-start,this.p1-start,end-start,ms,key,yaw,hit,changed)){
        send(['error','capacity']);finish('invalid');return
      }
      if(segments.length)segments[segments.length-1][1]++
      rows++
    },
    finish
  }
}

export function mark(page,name,{tag,trace=false,long=false,reference48=false,control=false}){
  if(!/^[A-Z][A-Z0-9]{1,15}$/.test(tag))throw Error('Invalid measurement tag')
  const eye=name.startsWith('eye-'),gym=name.startsWith('gym-'),record=name==='recording'
  if(long&&name!=='eye-r2'||reference48&&!eye)throw Error('Invalid measurement mode')
  const duration=record?40:long?14400:eye||gym?84:60
  const stop=record?'()=>{}':eye?`(p,reason)=>{
    const loop=p.loop
    p.loop=null
    loop?.dispose()
    if(reason!=="hidden"&&!p.dead){p.visible=false;p.setData({hint:"已结束"})}
  }`:
    gym?'p=>{p.gym.hide();p.setData({hint:"已结束"})}':'p=>{p.player.hide();p.setData({hint:"已结束"})}'
  const init='const meter=('+session.toString()+')("M3RG1_'+tag+' ",'+duration+','+!!(eye||gym)+','+
    (eye?900:0)+','+!!trace+', '+(long?minuteBuffer:shortBuffer).toString()+','+stop+','+eye+')\n'
  const edit=(key,value)=>{page=change(page,key,value)}
  if(eye&&!long){
    edit('const angle=ms=>yaw+ms*turn/1000',
      'const angle=ms=>yaw+Math.max(0,ms-42000)*(Math.PI*24/180)/1000')
    edit('const moving=f=>turn!==0&&f.clip.yaw==null',
      'const moving=f=>f.elapsedMs>=42000&&f.clip.yaw==null')
  }
  if(eye&&reference48)edit('zoom:1.025,hz:44,','zoom:.95,hz:48,')
  if(control)return page
  edit('export default {',init+'export default {')
  edit('onReady(){','onReady(){if(!meter.ready(this))return;')
  // The 150 ms fallback is not a host ready event. Let a late onReady
  // open its own page, but never start a measurement on its behalf.
  if(eye)edit('async open(){','async open(){if(!meter.owns(this))return;')
  if(page.includes('onShow(){'))edit('onShow(){','onShow(){if(meter.done)return;')
  for(const key of ['onHide(){','onUnload(){'])
    edit(key,key+(eye?'meter.finish("hidden",undefined,this);':'meter.finish("hidden");'))
  if(record){
    edit('if(start==null)start=now;','if(start==null){start=now;meter.start(now)}')
    const stage='onStage(stage,workload(order[stage]));'
    edit(stage,'meter.segment(stage,workload(order[stage]));'+stage)
    if(trace){
      edit('const t=(elapsed%10000)*.001;','meter.enter();const t=(elapsed%10000)*.001;')
      for(const key of ['native(t,yaw);','model.draw(t,pathTest||order[stage],yaw);'])
        edit(key,'{'+key+'meter.painted()}')
    }
    edit('pacer.submit(cost);','pacer.submit(cost);meter.submit(now,now+cost,elapsed,null,null,NaN);')
    edit('if(result){','if(result){meter.finish("complete",t);')
    return page
  }
  edit('frame=timeline.sample(elapsed(now))','if(meter.due(now))return;frame=timeline.sample(elapsed(now))')
  if(trace)edit('result=draw(frame)','meter.enter();result=draw(frame);meter.painted()')
  const yaw=eye?'frame.yaw':gym?'0':'NaN'
  edit("phase='metrics.submit'",'meter.submit(now,end,frame.elapsedMs,frame.row,previous,'+yaw+
    ',result?.hit);phase="metrics.submit"')
  return page
}
