// Render cadence and motion time are independent. Feed a monotonic clock (ms).
// Use one instance per foreground scene. No dependency on wx or a browser.
export class FramePacer {
  constructor({rates=[40,30,20,15,10], recoveryMs=4500}={}) {
    if (!Array.isArray(rates)||!rates.length||rates.some((h,i)=>
        !Number.isFinite(h)||h<1||h>240||(i&&rates[i-1]<=h)) ||
        !Number.isFinite(recoveryMs)||recoveryMs<1500)
      throw new RangeError('rates must descend and recovery must be >= 1500 ms');
    this.rates=rates.slice();
    this.recoveryMs=recoveryMs;
    this.reset();
  }
  get hz(){return this.rates[this.level]}
  reset(){
    this.level=0;
    this.due=this.last=this.stable=this.now=null;
    this.skips=0;this.accepted=false;
    this.clearWindow();
  }
  clearWindow(){
    this.n=this.span=this.work=this.late=this.stalls=this.excess=this.repeated=this.spare=0;
    this.pose=this.segment=undefined;
  }
  // Call once per display opportunity. Keep phase through small jitter,
  // never submit a catch-up burst after suspension.
  ready(now){
    if(!Number.isFinite(now))throw new RangeError('time');
    if(this.now!=null&&now<this.now)this.reset();
    this.now=now;this.accepted=false;
    const period=1000/this.hz;
    if(this.due!=null&&now<this.due-Math.min(7,period*.22)){
      this.skips++;
      return false;
    }
    if(this.due==null||now-this.due>period*.55)this.due=now;
    this.due+=period;this.accepted=true;
    return true;
  }
  // A bounded preparation budget, usable after either a draw or a skip.
  idleMs(now,limit=6,reserve=6){
    if(![now,limit,reserve].every(Number.isFinite)||limit<0||reserve<0)
      throw new RangeError('invalid budget');
    return this.due==null?0:Math.max(0,Math.min(limit,this.due-now-reserve));
  }
  // Call exactly once after a successful ready(). Only pass a pose ID
  // when the actor is supposed to move. A held pose is not a dropped frame.
  submit(cost,pose,warm=true){
    if(!Number.isFinite(cost)||cost<0)throw new RangeError('cost');
    if(!this.accepted||this.last===this.now)throw new Error('call ready before submit');
    this.accepted=false;
    return this.advance(cost,pose,warm,false)
  }
  // For an owner that already schedules deadlines. Do not call ready()
  // on this path. There are no rejected display pulses to count as spare.
  // A source position identifies a cell, independent of visual equality.
  // Repeating a cell is expected while displaying a slower source.
  sample(now,cost,position,sourceHz=this.hz,warm=true,segment){
    if(!Number.isFinite(now)||!Number.isFinite(cost)||cost<0||
       !Number.isFinite(sourceHz)||sourceHz<=0)throw new RangeError('sample')
    if(now===this.now)return this.hz
    if(this.now!=null&&now<this.now)this.reset()
    this.now=now
    return this.advance(cost,sourceHz<this.hz?undefined:position,warm,true,segment)
  }
  advance(cost,pose,warm,timed,segment){
    const now=this.now,previous=this.last;
    this.last=now;
    // A cut may reuse a row number. Compare both fields without building a key.
    const repeats=pose!=null&&pose===this.pose&&segment===this.segment;
    this.pose=pose;
    this.segment=segment;
    if(previous==null)return this.hz;
    const gap=now-previous,period=1000/this.hz,n=++this.n;
    this.span+=gap;
    this.work+=Math.min(2*period,cost);
    if(!timed){this.spare+=this.skips;this.skips=0}
    if(repeats)this.repeated++;
    if(gap>period*1.36)this.late++;
    if(gap>=Math.max(90,period*1.8)){this.stalls++;this.excess=gap-period}
    // One delayed wake should not throttle a whole sequence. Count it at
    // its normal budget. Two or more stalls restore the original span.
    const elapsed=this.span-(this.stalls===1?this.excess:0);
    const urgent=gap>=600||this.stalls>=3||(n>=5&&this.repeated===n);
    const countHolds=!timed||this.hz>15
    const workLimit=timed ? .78 : .72
    const lateLimit=timed ? .32 : .25
    const recoveryLate=timed ? .15 : .10
    const busy=(countHolds&&n>=5&&(!timed||elapsed>=250)&&this.repeated>=n*.6)||(elapsed>=650&&(
      elapsed>period*n*1.28||this.work>n*period*workLimit||
      (this.late>=3&&this.late>n*lateLimit&&elapsed>period*n*(timed?1.15:1.1))||
      (countHolds&&this.repeated>n*(elapsed<1200?.30:.15))));
    const before=this.level;
    if(urgent||busy){
      this.level=Math.min(this.rates.length-1,urgent?this.rates.length-1:this.level+1);
      this.stable=null;
    }else{
      if(!warm)this.stable=null;
      // Keep collecting this window until recovery can be evaluated.
      // Busy/urgent windows above can always step down earlier.
      if(this.span<1500)return this.hz;
      const higher=this.rates[this.level-1];
      if(higher&&warm&&this.stalls===0&&this.late<=n*recoveryLate&&
         this.work<n*710/higher&&(timed||this.spare>=n*.4)&&this.repeated<=1){
        if(this.stable==null)this.stable=now-this.span;
        if(now-this.stable>=this.recoveryMs){this.level--;this.stable=null}
      }else this.stable=null;
    }
    if(this.level!==before)this.due=now+1000/this.hz;
    this.clearWindow();
    return this.hz;
  }
}
