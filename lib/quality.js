import {createStage} from './stage.js'
import {qualityMeter,qualityProfile} from './quality-profile.js'

export {qualityProfile}

// Gym ABI 1 produces only transparent zero or opaque pixels. Composite all
// layers at native resolution first, then average coverage once. ImageData
// stores straight RGB, including at silhouettes on a transparent canvas.
function resolve2x(src,dst,width){
  const stride=width*8
  for(let out=0,i=0;out<dst.length;i+=stride){
    const end=i+stride
    for(;i<end;i+=8,out+=4){
      const j=i+stride
      const a=(src[i+3]+src[i+7]+src[j+3]+src[j+7])/255
      if(!a){dst[out]=dst[out+1]=dst[out+2]=dst[out+3]=0;continue}
      for(let c=0;c<3;c++)dst[out+c]=(src[i+c]+src[i+4+c]+src[j+c]+src[j+4+c])/a
      dst[out+3]=a*255/4
    }
  }
}

function stageMemory(profile,surface,job){
  const pixels=new Set(),poses=new Set()
  for(const p of surface?.plans??[]){
    if(p.bytes)pixels.add(p.bytes.buffer)
    if(p.pose)poses.add(p.pose.buffer)
  }
  const bytes=set=>[...set].reduce((n,b)=>n+b.byteLength,0)
  return {actorBytes:bytes(pixels),poseBuffers:bytes(poses),surfaceBytes:surface?.bytes??0,
    reservedActorBytes:(job?.actors.size??0)*(profile.scale===2?88:25)*65536}
}

export function createQualityStage(ctx,{profile:input,now,playback,...options}={}){
  const profile=qualityProfile(input)
  if(playback||profile.character!=='gym')throw RangeError('Use a Gym quality profile')
  if(options.meta?.cast?.length>3||options.meta?.tracks?.length>4)
    throw RangeError('Quality Stage supports the three-model, four-track Gym catalog')
  const meter=qualityMeter(profile,now)
  const quality={...meter,resolve:profile.scale===2?resolve2x:null,
    prime(job,data,start){
      // The rack, decoder and track reader are private to this stage. No
      // speculative raster or canvas write. Only warm declared source rows.
      for(const layer of data.layers){
        if(meter.now()-start>=Math.min(profile.firstFrameMs,profile.warmMs))break
        const track=job.tracks.get(layer.clip)
        if(track.cold)continue
        const {sample}=track,first=sample(0)
        track.cold=sample
        track.sample=row=>row===0?first:sample(row)
      }
    },
    resourceStats(surface,job,disposed){
      const memory=stageMemory(profile,surface,job)
      // The output is a view of the same fixed-size ABI 1 reservation.
      // Count it once, even before a prepared actor draws its first frame.
      const bytes=memory.reservedActorBytes+memory.poseBuffers+memory.surfaceBytes
      return {...memory,bytes,disposed}
    },
    stats(s,surface,job){
      const memory=stageMemory(profile,surface,job)
      return {...meter.report(s,memory),ready:!!job?.ready,
        warmRows:job?[...job.tracks.values()].filter(t=>t.cold).length:0}
    }
  }
  return createStage(ctx,{...options,quality,playback:{profile}})
}
