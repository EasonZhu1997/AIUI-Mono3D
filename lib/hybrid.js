import {SequencePlayer} from './sequence.js';

const clock=()=>typeof performance!=='undefined'&&performance.now?performance.now():Date.now();

// One timeline, two render paths. Passing a camera (even the identity
// matrix) explicitly enters observation. No sensors, timers or canvas writes.
export class HybridPlayer {
  constructor(player,live,{now=clock,maxPreloadBytes=4*1024*1024}={}){
    if(!(player instanceof SequencePlayer)||typeof live!=='function'||typeof now!=='function')
      throw new TypeError('expected a sequence, renderer and clock');
    if(!Number.isSafeInteger(maxPreloadBytes)||maxPreloadBytes<1)throw new RangeError('preload limit');
    this.player=player;this.live=live;this.now=now;this.limit=maxPreloadBytes;
    this.mode='replay';this.next=null;
  }
  frame(elapsedMs,camera=null){
    if(!Number.isFinite(elapsedMs)||elapsedMs<0)throw new RangeError('elapsed time');
    const p=this.player;
    // Wrap in frame units, snapping only roundoff at exact boundaries.
    // For unusually large inputs reduce by fps complete loops first.
    const ms=elapsedMs<=Number.MAX_SAFE_INTEGER/p.fps?elapsedMs:elapsedMs%(1000*p.count);
    const frames=ms*p.fps/1000;
    const nearest=Math.round(frames);
    const phase=(Math.abs(frames-nearest)<=2*Number.EPSILON*frames?nearest:frames)%p.count;
    if(camera==null){
      this.mode='replay';
      return p.seek(Math.min(p.count-1,Math.floor(phase)));
    }
    this.mode='live';
    return this.live(phase/p.fps,camera);
  }
  // The supplied async loader may poll cancelled() between reads. A new
  // request invalidates an older one even if the host cannot cancel I/O.
  preload(id,load,live=this.live){
    if(this.next&&this.next.id===id)return this.next.loading;
    if(typeof load!=='function'||typeof live!=='function')throw new TypeError('loader and renderer required');
    const job=this.next={id,live,ready:false};
    const cancelled=()=>this.next!==job;
    job.loading=Promise.resolve().then(()=>cancelled()?null:load(cancelled)).then(bytes=>{
      if(cancelled())return false;
      if(!(bytes instanceof Uint8Array)||bytes.buffer.byteLength>this.limit)
        throw new RangeError('preload byte limit');
      // Parse only in idle(), never in the completion callback.
      job.bytes=bytes;
      return true;
    }).catch(error=>{
      if(cancelled())return false;
      this.cancel();
      throw error;
    });
    return job.loading;
  }
  // Give it FramePacer.idleMs(). Operations are bounded even on coarse clocks.
  idle(ms){
    if(!Number.isFinite(ms)||ms<0)throw new RangeError('idle budget');
    const job=this.next;
    if(!job||job.ready||(!job.player&&!job.bytes)||ms===0)return !!job?.ready;
    const deadline=this.now()+ms;
    try{
      if(!job.player){
        job.player=new SequencePlayer(job.bytes);
        job.bytes=null; // The decoder may have needed an aligned copy.
      }
      for(let i=0;i<32&&this.now()<deadline;i++){
        if(job.player.prime(512)){job.ready=true;break;}
      }
      return job.ready;
    }catch(error){
      this.cancel();
      throw error;
    }
  }
  // Host resets the action clock only after a successful hand-off.
  activate(id){
    const job=this.next;
    if(!job||job.id!==id||!job.ready)return false;
    this.player=job.player;this.live=job.live;this.next=null;
    return true;
  }
  cancel(){this.next=null;}
}
