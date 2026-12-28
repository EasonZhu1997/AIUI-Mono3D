// One foreground page per agent and profile. The only persisted value is a
// short ASCII record: schema, wall time, playlist position, pause and checksum.
// Keep it outside OPFS. An async file close need not run after Ink onHide.
export function createPlaybackCheckpoint(storage,{profile,durationMs,maxAgeMs=1800000,now=Date.now}={}){
  if(typeof profile!=='string'||!/^[-.a-zA-Z0-9_]{1,80}$/.test(profile)||
    !Number.isSafeInteger(durationMs)||durationMs<=0||typeof now!=='function'||
    !Number.isSafeInteger(maxAgeMs)||maxAgeMs<=0)throw RangeError('Invalid playback checkpoint')
  const key='mono3d.progress.'+profile
  let opened=false,hidden=false,exiting=false,saved=null
  function encode(at,ms,paused){
    const body='1|'+at+'|'+ms+'|'+(paused?1:0)
    // Detect truncation, accidental changes and records from other playlists.
    const text=profile+'|'+durationMs+'|'+body
    let sum=2166136261
    for(let i=0;i<text.length;i++)sum=Math.imul(sum^text.charCodeAt(i),16777619)
    return body+'|'+(sum>>>0)
  }
  function erase(){
    try{
      storage.removeStorageSync(key)
      if(storage.getStorageSync(key)===undefined)return true
    }catch{}
    try{storage.setStorageSync(key,0)}catch{} // tombstone if removal is denied
    return false
  }
  function discard(){
    exiting=true
    saved=null
    erase()
  }
  function take(){
    if(opened||exiting)return null
    opened=true
    try{
      const record=storage?.getStorageSync?.(key)
      if(record===undefined||!erase())return null
      if(typeof record!=='string'||record.length>96)return null
      const [,stamp,position,flag]=record.split('|')
      const at=Number(stamp),ms=Number(position),paused=flag==='1',time=now()
      if(!Number.isSafeInteger(time)||!Number.isSafeInteger(at)||at<0||time<at||time-at>maxAgeMs||
        !(ms>=0&&ms<durationMs)||record!==encode(at,ms,paused))return null
      return {elapsedMs:ms,paused}
    }catch{erase();return null}
  }
  function hide(elapsedMs,paused){
    if(!opened||hidden||exiting||!Number.isFinite(elapsedMs)||elapsedMs<0||typeof paused!=='boolean')return false
    hidden=true
    try{
      const time=now()
      if(!Number.isSafeInteger(time)||time<0||typeof storage?.getStorageSync!=='function'||
         typeof storage?.removeStorageSync!=='function'||typeof storage?.setStorageSync!=='function')return false
      saved=encode(time,elapsedMs%durationMs,paused)
      storage.setStorageSync(key,saved)
      if(storage.getStorageSync(key)===saved)return true
    }catch{} // quota, missing capabilities or torn storage are nonfatal
    erase()
    saved=null
    return false
  }
  function show(){
    if(!hidden)return
    hidden=false
    // This same instance is still alive. Its held clock takes precedence.
    try{if(saved&&storage.getStorageSync(key)===saved)erase()}catch{}
    saved=null
  }
  return {take,hide,show,discard,interact(){exiting=false;opened=true}}
}
