import test from 'node:test'
import assert from 'node:assert/strict'
import {createEyePlayback} from '../examples/characters/misa-eye-v3/playback.js'
import {Clock,eyeKernel} from './playback-fixtures.mjs'
import {transferStage,color,view} from './raster-transfer-fixtures.mjs'

const short={id:6,loop:false,durationMs:120}

for(const action of ['end','pause','hide','dispose','cut','throw']){
  test('deferred view from the last onSubmit yields to '+action+' and does not recurse',()=>{
    const host=new Clock(),ctx=transferStage(false),frames=[]
    let depth=0,maxDepth=0,ends=0
    const p=createEyePlayback(ctx,eyeKernel(),{host,hz:40,zoom:1.025,
      onSubmit(f){
        maxDepth=Math.max(maxDepth,++depth)
        frames.push([host.nowMs,f.row,f.yaw,f.ended])
        if(frames.length<12&&(f.ended||action==='pause'&&p.stats().paused)){
          if(f.yaw===0)p.setView({yaw:.5},{defer:true})
          // Pages may publish their desired angle on every callback.
          p.setView({yaw:.9},{defer:true})
          if(action==='throw'&&!f.yaw){depth--;throw Error('after defer')}
        }
        depth--
      },
      onEnd(){
        ends++
        if(action==='hide'||action==='dispose')p[action]()
        if(action==='cut')p.play(1)
      }
    })
    p.play(short)
    if(action==='pause'){host.advance(101);p.setPaused(true)}
    host.advance(500)
    const s=p.stats()
    assert.equal(maxDepth,1)
    assert.equal(ends,action==='pause'?0:1)
    assert.equal(s.errors,action==='throw'?1:0)
    if(action==='cut'){
      assert.equal(s.state,'running')
      assert.equal(frames.filter(f=>f[3]).length,1)
      assert(host.timer)
    }else{
      assert(!host.timer&&!host.raf)
      if(action==='hide'||action==='dispose'){
        assert.equal(s.state,action==='hide'?'hidden':'disposed')
        assert.equal(frames.at(-1)[2],0)
      }else{
        const paused=action==='pause',row=paused?6:7
        assert.equal(s.state,paused?'paused':'ended')
        assert.equal(s.elapsedMs,paused?101:120)
        assert.deepEqual(frames.at(-1),[paused?126:145,row,.9,!paused])
        assert.equal(frames.filter(f=>f[2]===.9).length,1)
        const ref=eyeKernel()
        ref.init()
        ref.render(900+row,Math.cos(.9),Math.sin(.9),1,0,1.025,480,352)
        assert(view(ctx.pixels).equals(color(ref)))
      }
    }
    p.dispose()
  })
}

test('hide cancels a pending final repaint, show restores the last request without repeating onEnd',()=>{
  const host=new Clock(),seen=[]
  let ends=0
  const p=createEyePlayback(transferStage(false),eyeKernel(),{host,hz:40,
    onSubmit(f){
      seen.push(f.yaw)
      if(f.ended&&!f.yaw)p.setView({yaw:.9},{defer:true})
    },onEnd(){ends++}})
  p.play(short)
  host.advance(121)
  assert(host.timer)
  const wake=host.timer.fn
  p.hide();wake();host.advance(300)
  assert(!host.timer&&!host.raf)
  assert.equal(seen.at(-1),0)
  p.show()
  assert.equal(seen.at(-1),.9)
  assert.equal(ends,1)
  p.dispose()
})
