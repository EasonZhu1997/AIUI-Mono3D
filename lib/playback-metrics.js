// A pose key is a stable scalar or an immutable view of the actual pose.
// Never include camera, time, clip name, cache slot or submission number.
export function samePose(a,b){
  if(a==null||b==null)return false
  if(a===b)return true
  if(!ArrayBuffer.isView(a)||!ArrayBuffer.isView(b)||a.constructor!==b.constructor||
     a.length==null||a.length!==b.length)return false
  for(let i=0;i<a.length;i++)if(a[i]!==b[i])return false
  return true
}

// A borrowed Wasm row can lose its backing store at the next flush, even
// on memory.grow(0). Keep independent first and previous comparison slots.
// TypedArray.slice copies even when a subclass overrides slice to alias.
export function rememberPose(key,slot){
  if(!ArrayBuffer.isView(key)||key.length==null)return key
  if(slot?.constructor===key.constructor&&slot.length===key.length&&slot.buffer!==key.buffer){
    slot.set(key)
    return slot
  }
  return Uint8Array.prototype.slice.call(key)
}

function p95(values){
  if(!values.length)return null
  values.sort((a,b)=>a-b)
  return values[Math.ceil(.95*values.length)-1]
}

// Exact minimum over every (t, t+1000] wholly inside the observation.
// Counts can only fall when the left edge passes an observed event.
function series(times,start,end){
  let worst1s=null,worstAtMs=null,longestMs=0,last=start,right=0
  const gaps=[]
  for(let i=-1;i<times.length;i++){
    const at=i<0?start:times[i]
    if(i>0)gaps.push(at-last)
    longestMs=Math.max(longestMs,at-last)
    last=at
    if(at+1000>end||(i>=0&&at===(i?times[i-1]:start)))continue
    while(right<times.length&&times[right]<=at+1000)right++
    let left=i+1
    while(left<times.length&&times[left]===at)left++
    if(worst1s==null||right-left<worst1s){
      worst1s=right-left
      worstAtMs=at-start
    }
  }
  return {count:times.length,worst1s,worstAtMs,p95GapMs:p95(gaps),
    longestMs:Math.max(longestMs,end-last)}
}

function time(at,min){
  if(!Number.isFinite(at)||at<min)throw RangeError('Expected monotonic milliseconds')
}

// Optional, bounded capture. Start a fresh capture per measured foreground
// interval. No logging, sorting, or per-event history growth during a run.
export class PlaybackMetrics {
  constructor(capacity=4096){
    if(!Number.isSafeInteger(capacity)||capacity<1)throw RangeError('Invalid capacity')
    this.capacity=capacity
    this.submissions=new Float64Array(capacity)
    this.changes=new Float64Array(capacity)
    this.layers=new Float64Array(capacity)
    this.costs=new Float64Array(capacity)
    this.reset()
  }
  reset(){
    this.start=this.request=this.first=this.different=this.last=this.lastLayer=null
    this.prev=this.initial=null
    this.n=this.changed=this.presented=this.hits=this.lookups=this.measured=0
    this.overflow=this.unknown=false
  }
  // A new request can finish asynchronously while the old clip keeps playing.
  input(at){
    time(at,-Infinity)
    this.start=this.start==null?at:Math.min(this.start,at)
    this.request=at
    this.first=this.different=this.initial=null
  }
  submit(at,key,{hit,costMs}={}){
    time(at,Math.max(this.last??-Infinity,this.request??-Infinity))
    if(costMs!=null)time(costMs,0)
    if(this.request==null)this.input(at)
    if(this.first==null){this.first=at;this.initial=rememberPose(key)}
    else if(this.different==null&&this.initial!=null&&key!=null&&!samePose(key,this.initial))
      this.different=at
    if(key==null)this.unknown=true
    // The first submitted pose seeds the comparison. It isn't a change.
    // Stop writing each full series independently. Counts, hit rate and
    // first-response times stay exact for the entire capture.
    if(this.prev!=null&&key!=null&&!samePose(key,this.prev)){
      if(this.changed<this.capacity)this.changes[this.changed]=at
      else this.overflow=true
      this.changed++
    }
    this.prev=rememberPose(key,this.prev)
    this.last=at
    if(this.n<this.capacity)this.submissions[this.n]=at
    else this.overflow=true
    this.n++
    if(typeof hit==='boolean'){this.lookups++;if(hit)this.hits++}
    if(costMs!=null){
      if(this.measured<this.capacity)this.costs[this.measured]=costMs
      else this.overflow=true
      this.measured++
    }
  }
  // Only independent actual-present timestamps belong here. Never call
  // this from draw(), flush(), a display pulse or a submission callback.
  present(at){
    time(at,this.lastLayer??this.start??-Infinity)
    if(at===this.lastLayer)return
    if(this.start==null)this.start=at
    this.lastLayer=at
    if(this.presented<this.capacity)this.layers[this.presented]=at
    else this.overflow=true
    this.presented++
  }
  // Optional player statistics are a lifetime snapshot. They do not reset
  // with this bounded capture and never stand in for actual layer presents.
  report(end,runtime){
    time(end,Math.max(this.last??-Infinity,this.lastLayer??-Infinity,this.request??-Infinity))
    const first=this.first,change=this.different,cache=runtime?.cache
    const summary=(a,n)=>n>a.length?{count:n,truncated:true,worst1s:null,worstAtMs:null,
      p95GapMs:null,longestMs:null}:series(a.subarray(0,n),this.start??end,end)
    return {
      ...(runtime?.load&&{load:runtime.load}),
      ...(runtime?.performance&&{performance:runtime.performance}),
      ...(runtime?.powerHints&&{powerHints:runtime.powerHints}),
      ...(Number.isSafeInteger(cache?.queries)&&{raster:{
        requests:cache.hits+cache.misses,queries:cache.queries,
        requestHitRate:cache.requestHitRate??null,queryHitRate:cache.queryHitRate??null}}),
      capacity:this.capacity,overflow:this.overflow,hitRateScope:'all',
      spanMs:end-(this.start??end),
      inputToFirstMs:first==null?null:first-this.request,
      inputToChangeMs:change==null?null:change-this.request,
      firstToChangeMs:change==null?null:change-first,
      submit:summary(this.submissions,this.n),
      pose:this.unknown?null:summary(this.changes,this.changed),
      layer:this.presented?summary(this.layers,this.presented):null,
      p95DrawMs:this.measured>this.costs.length?null:p95(Array.from(this.costs.subarray(0,this.measured))),
      hits:this.hits,lookups:this.lookups,hitRate:this.lookups?this.hits/this.lookups:null
    }
  }
}
