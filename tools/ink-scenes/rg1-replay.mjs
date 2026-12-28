// Deterministic page clocks only. This tests the generated Ink/Wasm, including
// wire values, and does not open a device, attach to a layer or measure CPU.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {workBytes,pixelBytes} from '../../lib/mono3d.js'
import {eyeLayout} from '../../examples/characters/misa-360/direct.js'
import {mountPage} from './verify.mjs'

const epoch=1800000000000
const toUs=t=>Math.round(t*1000)
const view=(memory,offset,n=pixelBytes)=>Buffer.from(memory.buffer,offset,n)

function planes({ctx,w,memory},info){
  const out=[view(ctx.bytes,0)]
  if(info.profile||info.actor)out.push(view(w.memory,eyeLayout.rgba),view(w.memory,eyeLayout.depth))
  else if(info.scale)out.push(view(memory,65536,info.scale===2?workBytes(2):pixelBytes))
  else out.push(view(memory,131072))
  return out
}

function protocol(tag){
  const prefix='M3RG1_'+tag+' ',lines=[],msgs=[]
  function onLog(line,time){
    if(!line.startsWith(prefix))return
    assert(Buffer.byteLength(line)<2048,'Oversized log line')
    lines.push(((epoch+time)/1000).toFixed(3)+' 1 1 I Ink : ink_script::console: '+line)
    msgs.push(JSON.parse(line.slice(prefix.length)))
  }
  return {epoch,onLog,lines,msgs}
}

function checkMessages({msgs},expected,{record,long,trace,actor}){
  const reason=long?'hidden':'complete'
  assert.deepEqual(msgs[0],['ready',record?40:long?14400:actor?84:60,+trace,+actor])
  assert.deepEqual(msgs[1],['start',record?3000:0,epoch+(record?3000:0)])
  assert.deepEqual(msgs.at(-1).slice(0,3),['finish',expected.length,reason])
  assert.equal(msgs.filter(m=>m[0]==='finish').length,1)
  assert(!msgs.some(m=>m[0]==='error'))
  if(long){
    const mins=msgs.filter(m=>m[0]==='min')
    assert.equal(mins.length,1)
    assert.equal(msgs.at(-2)[0],'interrupted')
    const first=expected.filter(([t])=>t<60000000)
    const poses=first.filter(([,p],i)=>i&&p!==first[i-1][1])
    const bins=Array(60).fill(0)
    for(const [t] of poses)bins[Math.floor(t/1000000)]++
    assert.deepEqual(mins[0].slice(1,6),[1,60000,first.length,poses.length,Math.min(...bins)])
    return
  }
  const stages=msgs.filter(m=>m[0]==='seg'),counts=msgs.filter(m=>m[0]==='frames')
  if(record){
    const names=['1536 triangles','96 segments','96 segments','1536 triangles']
    assert.deepEqual(stages,names.map((name,i)=>['seg',i,name,epoch+3000+i*10000]))
    assert.deepEqual(counts,names.map((name,i)=>['frames',i,name,300]))
  }else if(!actor)assert.deepEqual(counts,[['frames',0,'Cube',expected.length]])
  else if(expected[0][2]===900000){
    assert.deepEqual(stages,[['seg',0,'side',epoch],['seg',1,'turn',epoch+expected.find(r=>r[0]>=42000000)[0]/1000]])
  }
  let n=0
  for(const [kind,index,values] of msgs.filter(m=>m[0]==='rows')){
    assert.equal(kind,'rows')
    assert.equal(index,n)
    assert(values.length&&values.length%8===0&&values.length<=80)
    for(let i=0;i<values.length;i+=8){
      const [t,key,yaw]=expected[n++],p=trace?t:null
      assert.deepEqual(values.slice(i,i+7),[t,p,p,t,t,key,yaw],'Wire row '+n)
    }
  }
  assert.equal(n,expected.length)
}

// Exercise the unmarked program and the marked programs side by side.
// Compare every submitted surface, including the native recording commands.
export async function replay(specs,tags,long=false){
  const {info,motion}=specs[0]
  const eye=!!info.profile,actor=!!(eye||info.actor),record=!actor&&!info.scale
  const streams=tags.map(protocol),pages=[]
  const expected=[],digest=createHash('sha256')
  let previous=null,key=null,ticks=0,native=0
  try{
    for(const [i,spec] of specs.entries()){
      assert.deepEqual(spec.info,info)
      pages.push(await mountPage(spec,false,streams[i-1]??{epoch}))
    }
    const [ref,...marked]=pages
    const buffers=pages.map(s=>planes(s,info))
    for(const {app} of pages)if(!record)assert.equal((app.loop??app.gym??app.player).stats().hz,info.hz)
    const duration=record?40000:long?61000:actor?84000:60000
    let count=0
    while(ticks<=8192){
      const at=record?3000+ticks*1000/30:ticks?ref.host.timer.at:0
      const time=record?at-3000:at
      if(ticks&&!record)for(const s of marked)assert.equal(s.host.timer.at,at,'Timer drift')
      if(time>=duration){
        if(!long)for(const s of marked)record?s.host.pulse(at):s.host.wake()
        break
      }
      for(const s of pages){
        if(record)s.host.pulse(at)
        else if(ticks)s.host.wake()
        assert.equal(s.ctx.flushes,ref.ctx.flushes,'Different submissions')
        assert.equal(s.app.yaw,ref.app.yaw)
        if(info.actor)assert.equal(s.app.gym.status().frame,ref.app.gym.status().frame)
      }
      ticks++
      if(ref.ctx.flushes===count)continue
      assert.equal(ref.ctx.flushes,++count)
      for(const [i,s] of marked.entries()){
        for(const [j,b] of buffers[0].entries())assert(b.equals(buffers[i+1][j]),'Plane '+j+' at '+time)
        if(record)assert.deepEqual(s.ctx.ops,ref.ctx.ops)
      }
      if(ref.ctx.ops.length)native++
      for(const s of pages)s.ctx.ops.length=0
      let yaw=null
      if(actor){
        const row=eye?900+Math.floor(time*60/1000+1e-6)%150:ref.app.gym.status().frame
        const pose=eye?view(ref.w.memory,ref.w.pose(row),648):motion.subarray(row*1344,(row+1)*1344)
        if(!previous||!previous.equals(pose)){
          key=row
          previous=Buffer.from(pose)
        }
        if(eye){
          const angle=Math.PI/2+(long?0:Math.max(0,time-42000)*Math.PI*24/180/1000)
          assert(Math.abs(angle-ref.app.yaw)<1e-10,'Yaw drift at '+time)
          yaw=Math.round(ref.app.yaw*1800000/Math.PI)
        }else yaw=0
      }
      expected.push([toUs(time),key,yaw])
      digest.update(JSON.stringify(expected.at(-1)))
    }
    assert(ticks<=8192&&count>0)
    if(record){assert.equal(count,1200);assert.equal(native,600)}
    for(const [i,s] of marked.entries()){
      if(long)s.app.onHide()
      else assert.equal(s.app.data[record?'label':'hint'],'已结束')
      assert(!s.host.raf&&!s.host.timer,'Pending work at finish')
      s.app.onHide()
      s.app.onShow?.()
      assert(!s.host.raf&&!s.host.timer,'Unexpected automatic restart')
      s.app.onUnload()
      assert(!s.log.some(line=>line.startsWith('error ')))
      checkMessages(streams[i],expected,{record,long,trace:tags[i].endsWith('T'),actor})
    }
    return {proof:{ticks,submits:count,native,clockPoseYaw: digest.digest('hex'),checkedMs:duration,
      planes:buffers[0].length,layerFps:null,deviceCpu:null},samples:streams.map(s=>s.lines.join('\n')+'\n')}
  }finally{
    for(const s of pages){s.app.onHide?.();s.app.onUnload();assert(!s.host.raf&&!s.host.timer)}
  }
}

export async function interrupted(spec,tag){
  const stream=protocol(tag)
  const {app,host,ctx}=await mountPage(spec,false,stream)
  host.advance(12000)
  app.onHide()
  app.onUnload()
  assert(!host.timer&&!host.raf)
  assert.deepEqual(stream.msgs.at(-1),['finish',ctx.flushes,'hidden',12000])
  return stream.lines.join('\n')+'\n'
}
