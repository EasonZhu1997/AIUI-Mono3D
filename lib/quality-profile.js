import {performanceProfile,sustainedLoadProfile} from './playback-power.js'

// The opt-in adapters consume the same immutable profile. No changes to
// existing presets or to the unprofiled playback path.
const fields=['character','kernel','fastR2','width','height','scale','hz','adaptive','lowPowerHz',
  'cacheBytes','warm','warmMs','firstFrameMs','adaptiveCache','performance','sustainedLoad','onDemand','holdStill']

export function qualityProfile(input={}){
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!fields.includes(k)))
    throw RangeError('Unknown quality field')
  const {character='gym',kernel='stock',fastR2=false,width=480,height=352,scale=1,adaptive=false,hz=adaptive?40:44,
    performance:policy=false,sustainedLoad=false,onDemand=false,holdStill=false,adaptiveCache=false,
    lowPowerHz=Math.min(15,hz),cacheBytes=0,warm=false,warmMs=warm?4:0,firstFrameMs=1000/hz}=input
  if(width!==480||height!==352||![1,2].includes(scale)||scale===2&&character!=='gym'||
     !['gym','360','eye-v3'].includes(character)||!['stock','r2','b'].includes(kernel)||
     kernel!=='stock'&&character!=='eye-v3'||typeof fastR2!=='boolean'||fastR2&&kernel!=='r2')
    throw RangeError('Unsupported character, kernel or scale')
  if(!Number.isFinite(hz)||hz<1||hz>60||typeof adaptive!=='boolean'||adaptive&&![30,40].includes(hz)||
     !Number.isFinite(lowPowerHz)||lowPowerHz<1||lowPowerHz>hz||
     !Number.isSafeInteger(cacheBytes)||cacheBytes<0||cacheBytes>16*1024*1024||cacheBytes&&kernel==='stock'||
     typeof holdStill!=='boolean'||holdStill&&character!=='gym'||
     typeof onDemand!=='boolean'||typeof adaptiveCache!=='boolean'||adaptiveCache&&!cacheBytes||
     typeof warm!=='boolean'||!Number.isFinite(warmMs)||warmMs<0||!warm&&warmMs!==0||
     !Number.isFinite(firstFrameMs)||firstFrameMs<=0)throw RangeError('Unsupported quality budget')
  return Object.freeze({character,kernel,...(fastR2&&{fastR2}),width,height,scale,hz,adaptive,lowPowerHz,
    cacheBytes,warm,warmMs,firstFrameMs,...(adaptiveCache&&{adaptiveCache}),...(onDemand&&{onDemand}),...(holdStill&&{holdStill}),
    ...(policy!==false&&{performance:performanceProfile(policy)}),
    ...(sustainedLoad!==false&&{sustainedLoad:sustainedLoadProfile(sustainedLoad)})})
}

export const qualityNow=()=>globalThis.performance?.now?.()??Date.now()

// Deadlines and frame costs are measured separately. Even during deterministic
// clock replay, preparation and first-frame latency use the local CPU wall clock.
export function qualityMeter(profile,now=qualityNow){
  let start,attempt=0,firstMs=null,prepareMs=null,budgetMisses=0,prepared=0,reuses=0
  let rate=profile.hz,downs=0,powerDowns=0,lowPower=false
  function observe(hz){
    if(hz<rate){downs++;if(lowPower)powerDowns++}
    rate=hz
  }
  return {
    profile,now,
    prepared(t,end=now()){prepareMs=end-t;prepared++},
    start(reused,at=now()){
      attempt++
      start=at
      firstMs=null
      if(reused)reuses++
    },
    power(value){
      lowPower=!!value
      observe(lowPower?profile.lowPowerHz:profile.hz)
    },
    submitted(frame){
      observe(frame.hz)
      if(firstMs===null&&start!=null){
        const token=attempt,end=now()
        // A synchronous clock may publish a newer first frame.
        if(token!==attempt||firstMs!==null)return
        firstMs=end-start
        if(firstMs>profile.firstFrameMs)budgetMisses++
      }
    },
    report(s,memory){
      // Count actual submissions over running source time. Exclude the
      // initial frame. Manual repaints count; this is not display refresh.
      const actualHz=s.runtimeMs>0?Math.max(0,s.submissions-1)*1000/s.runtimeMs:null
      const cache=s.cache,requests=(cache?.hits??0)+(cache?.misses??0)
      const requestHitRate=requests?cache.hits/requests:null
      return {profile,targetHz:profile.hz,currentHz:s.hz,actualHz,
        downs:s.quality?.downs??downs,powerDowns:s.quality?.powerDowns??powerDowns,
        firstMs,budgetMisses,prepareMs,prepared,reuses,warmAttempts:s.warms,
        warmed:cache?.warmed??0,warmHits:cache?.warmHits??0,
        hitRate:requestHitRate,requestHitRate,queryHitRate:cache?.queryHitRate??null,memory}
    }
  }
}
