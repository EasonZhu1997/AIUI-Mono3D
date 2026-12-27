// Optional power policy. A frame's elapsed synchronous work is a local
// scheduling signal, not a process CPU counter or a temperature reading.
function loadSettings(value,entry,exit){
  const config=value===true?{}:value
  if(!config||typeof config!=='object'||Array.isArray(config))throw RangeError('Invalid sustained load')
  const {afterMs=entry,recoveryMs=exit,busyRatio=.8,recoveryRatio=.55}=config
  if(![afterMs,recoveryMs].every(n=>Number.isFinite(n)&&n>=1000)||
     ![busyRatio,recoveryRatio].every(Number.isFinite)||
     recoveryRatio<0||recoveryRatio>=busyRatio||busyRatio>1)throw RangeError('Invalid load window')
  return Object.freeze({afterMs,recoveryMs,busyRatio,recoveryRatio})
}

export function sustainedLoadProfile(value){
  return value===false?false:loadSettings(value,120000,60000)
}

export function createLoadBudget(value,hz){
  if(value===false)return null
  const settings=sustainedLoadProfile(value)
  const {afterMs,recoveryMs,busyRatio,recoveryRatio}=settings
  const phase=()=>({activeMs:0,workMs:0,samples:0,submissions:0})
  const normal=phase(),limited=phase(),hint=phase()
  let hold=false,highMs=0,coolMs=0,windows=0,entries=0,exits=0
  let last=null,span=0,work=0,ticks=0,duty=null,projected=null
  function interrupt(){
    // A hidden interval is neither sustained load nor proof of recovery.
    last=null
    highMs=coolMs=span=work=ticks=0
  }
  function sample(start,end,submitted,external){
    // Explicit replacement may clear the scheduler's last callback time.
    if(last!=null&&start-last>=600)interrupt()
    const elapsed=end-(last??start),cost=end-start
    const part=external?hint:hold?limited:normal
    part.activeMs+=elapsed
    part.workMs+=cost
    part.samples++
    if(submitted)part.submissions++
    last=end
    if(external)return false
    span+=elapsed
    work+=cost
    ticks++
    if(span<1000)return false
    windows++
    duty=work/span
    // Testing only the capped duty cycle would oscillate under steady load.
    // Require headroom for the configured foreground rate before releasing.
    projected=work*hz/(ticks*1000)
    highMs=!hold&&duty>=busyRatio?highMs+span:0
    coolMs=hold&&Math.max(duty,projected)<=recoveryRatio?coolMs+span:0
    span=work=ticks=0
    if(highMs<afterMs&&coolMs<recoveryMs)return false
    hold=!hold
    if(hold)entries++
    else exits++
    highMs=coolMs=0
    return true
  }
  return {settings,sample,interrupt,get limited(){return hold},
    stats:()=>({limited:hold,entries,exits,windows,highMs,coolMs,duty,projected,
      phases:{normal:{...normal},limited:{...limited},hint:{...hint}}})}
}

// Short, consecutive foreground windows. A cap survives cuts but a pause,
// failed frame or external hold is never evidence for changing that cap.
export function performanceProfile(value=true){
  if(value===false)return false
  const settings=loadSettings(value,2000,4000)
  if(Object.keys(value).some(key=>!Object.prototype.hasOwnProperty.call(settings,key)))
    throw RangeError('Unknown performance option')
  return settings
}

export function createPerformanceBudget(value,hz,lowPowerHz){
  if(value===false)return null
  const settings=performanceProfile(value)
  const {afterMs,recoveryMs,busyRatio,recoveryRatio}=settings
  const rates=[hz,...[40,30,20,15,10].filter(n=>n<hz&&n>lowPowerHz)]
  if(lowPowerHz<hz)rates.push(lowPowerHz)
  Object.freeze(rates)
  let level=0,last=null,span=0,work=0,peak=0,ticks=0,highMs=0,coolMs=0
  let windows=0,downs=0,ups=0,duty=null,projected=null,activeMs=0,workMs=0,samples=0
  function interrupt(){
    last=null
    span=work=peak=ticks=highMs=coolMs=0
  }
  function sample(start,end,rate){
    if(last!=null&&start-last>=600)interrupt()
    const elapsed=end-(last??start),cost=end-start
    last=end
    activeMs+=elapsed
    workMs+=cost
    samples++
    span+=elapsed
    work+=cost
    peak=Math.max(peak,cost)
    ticks++
    // A single blocking call cannot establish a trend. A source hold
    // between callbacks is time, not work. Never infer load from fps alone.
    if(span<1000||ticks<3)return false
    windows++
    duty=work/span
    projected=work*(rates[level-1]??hz)/(ticks*1000)
    highMs=duty>=busyRatio&&work>=2*peak?highMs+span:0
    coolMs=level&&Math.max(duty,projected)<=recoveryRatio?coolMs+span:0
    span=work=peak=ticks=0
    if(highMs>=afterMs){
      // The legacy adaptive pacer may already be slower. A new load
      // ceiling must be strictly below the rate actually being serviced.
      const next=rates.findIndex(n=>n<rate)
      if(next<0){highMs=0;return false}
      level=next
      downs++
    }else if(coolMs>=recoveryMs){
      level--
      ups++
    }else return false
    highMs=coolMs=0
    return true
  }
  return {settings,sample,interrupt,get hz(){return rates[level]},
    stats:()=>({rates,level,capHz:rates[level],downs,ups,windows,highMs,coolMs,duty,projected,
      samples,activeMs,workMs})}
}

// Host events are supplied explicitly. Partial recovery and unknown readings
// leave the last thermal decision intact. Never interpret raw temperatures.
function thermalLimit(input){
  let value=input
  if(value&&typeof value==='object'){
    try{value=value.androidStatus??value.state??value.status}catch{return}
  }
  if(Number.isInteger(value)&&value>=0&&value<=6)
    return value===2?undefined:value>=3
  if(typeof value!=='string')return
  switch(value.toLowerCase()){
    case 'critical':case 'serious':case 'severe':case 'hot':case 'emergency':case 'shutdown':return true
    case 'normal':case 'nominal':case 'fair':case 'light':case 'none':return false
  }
}

// Legacy actors need only setLowPower(boolean). The three owners cannot
// release one another's holds. Nothing subscribes until the adapter mounts.
export function createPowerHints(apply){
  const flags={manual:false,host:false,thermal:false}
  let limited=false
  function set(key,value){
    if(typeof value!=='boolean'||flags[key]===value)return
    flags[key]=value
    const active=flags.manual||flags.host||flags.thermal
    if(limited!==active){
      limited=active
      apply(active)
    }
  }
  return {setLowPower:value=>set('manual',!!value),
    onLowPower:value=>set('host',value),
    onThermal:value=>set('thermal',thermalLimit(value)),
    stats:()=>({...flags})}
}

// Optional onLowPower adapter for Ink/Web BatteryManager. No polling,
// global navigator access or implicit battery policy on an ordinary mount.
export function batteryPower(source,{enter=.15,exit=.25,onError}={}){
  if(!Number.isFinite(enter)||!Number.isFinite(exit)||enter<0||enter>=exit||exit>1||
     (onError!=null&&typeof onError!=='function'))throw RangeError('Invalid battery policy')
  return listener=>{
    let battery,held=false
    function changed(){
      if(!battery||!listener)return
      let level,charging
      try{level=battery.level;charging=battery.charging}catch(e){failed(e);return}
      if(!Number.isFinite(level)||level<0||level>1||typeof charging!=='boolean')return
      const next=!charging&&(held?level<exit:level<=enter)
      if(next===held)return
      held=next
      listener(held)
    }
    function detach(){
      listener=null
      for(const key of ['levelchange','chargingchange'])
        try{battery?.removeEventListener(key,changed)}catch{}
      battery=null
    }
    function failed(error){
      if(!listener)return
      detach()
      try{onError?.(error)}catch{}
    }
    try{
      Promise.resolve(source.getBattery()).then(manager=>{
        if(!listener)return
        if(typeof manager?.removeEventListener!=='function')throw TypeError('Battery events unavailable')
        battery=manager
        manager.addEventListener('levelchange',changed)
        manager.addEventListener('chargingchange',changed)
        changed()
      }).catch(failed)
    }catch(e){failed(e)}
    return detach
  }
}
