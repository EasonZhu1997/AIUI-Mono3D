// Separate R2 experiment. Measure only completed paints, excluding cadence,
// labels and the host flush. The regular DirectMisa bundle is unchanged.
import {DirectMisa} from '../misa-360/direct.js'
import {probeTiming} from '../../../lib/host-capabilities.js'

export class HalfTurnMisa extends DirectMisa {
  constructor(wasm,threshold=26,now=probeTiming(globalThis,false).now){
    if(!Number.isFinite(threshold)||threshold<=0||typeof wasm.turn!=='function')
      throw RangeError('Invalid half-row experiment')
    super(wasm)
    this.threshold=threshold
    this.now=now
    // The original Wasm exports are immutable. Keep the live dispatch
    // private to this actor, and never substitute a cache admission.
    this.wasm={...wasm,present:(row,a,b,c,d,z,save)=>
      this.half&&this.liveOnly&&!save?wasm.turn(row,a,b,c,d,z):wasm.present(row,a,b,c,d,z,save)}
  }
  invalidate(){
    super.invalidate()
    this.half=false
    this.slow=0
    this.costs=[]
  }
  paintTurn(ctx,index,seconds,yaw,zoom,moving){
    const live=!!moving&&typeof ctx.clearRect==='function'
    if(live!==!!this.liveOnly){
      this.invalidate()
      this.liveOnly=live
    }
    if(!live||this.half)return this.paint(ctx,index,seconds,yaw,0,zoom)
    const start=this.now()
    const painted=this.paint(ctx,index,seconds,yaw,0,zoom)
    if(!painted)return painted
    const cost=this.now()-start
    if(!Number.isFinite(cost)||cost<0){
      this.slow=this.costs.length=0
      return painted
    }
    const samples=this.costs
    samples.push(cost)
    if(samples.length===5){
      const median=samples.slice().sort((a,b)=>a-b)[2]
      samples.shift()
      this.slow=median>this.threshold?this.slow+1:0
      if(this.slow===3)this.half=true
    }
    return painted
  }
}
