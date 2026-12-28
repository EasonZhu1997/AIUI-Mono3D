// Deliberately keep a queue of native uploads alive across later paints.
// A comparison inside putImageData alone cannot detect overwriting a queued
// image, leaving the last silhouette on the canvas, or borrowing a dead heap.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Clock,eyeKernel} from './playback-fixtures.mjs'
import {color,depth,transferStage,view} from './raster-transfer-fixtures.mjs'
import {Misa360} from '../examples/characters/misa-360/misa.js'
import {createEyePlayback} from '../examples/characters/misa-eye-v3/playback.js'

for(const name of ['r2','b','misa-eye-v3'])test(name+' draws each turning pose when the host reads seven submissions later',()=>{
  const queue=[],w=eyeKernel(name),host=new Clock(),ctx=transferStage()
  const ref=new Misa360(eyeKernel('misa-eye-v3'))
  const clear=ctx.clearRect,put=ctx.putImageData,flush=ctx.flush
  let count=0,paints=0,reads=0,commands=[]
  ctx.clearRect=(...args)=>commands.push(()=>clear(...args))
  ctx.putImageData=(picture,x,y)=>{
    assert.notEqual(picture.data.buffer,w.memory.buffer)
    // Capture the object, not a private copy. The host has not read it yet.
    commands.push(()=>put(picture,x,y))
    paints++
  }
  ctx.flush=()=>{
    flush()
    queue.push({commands})
    commands=[]
  }
  function read(){
    for(const {commands,expected} of queue.splice(0)){
      for(const draw of commands)draw()
      assert(view(ctx.pixels).equals(expected),'queued canvas at submission '+reads)
      reads++
    }
  }
  const player=createEyePlayback(ctx,w,{host,yaw:Math.PI/2,hz:48,turn:24*Math.PI/180,zoom:.95,
    turnStrips:true,surface:{exclusive:true,retainsUploads:true},onSubmit(frame){
      ref.frame(frame.clip.id,frame.row/60,frame.yaw,frame.pitch,frame.zoom)
      assert(color(w).equals(color(ref.wasm)))
      assert(depth(w).equals(depth(ref.wasm)))
      assert.equal(paints,++count)
      assert.equal(ctx.traffic.flushes,count)
      queue.at(-1).expected=Buffer.from(color(ref.wasm))
    }})
  try{
    player.play(6)
    for(let i=1;i<=42;i++){
      if(i===3||i===29)w.memory.grow(0)
      if(i===12)player.setView({yaw:.237,pitch:.4,zoom:1.63})
      if(i===15)player.setView({yaw:-.58,pitch:0,zoom:.95})
      if(i===22)player.play(2)
      if(i===31){
        player.hide()
        read()
        ctx.pixels.fill(157)
        player.show()
      }
      host.wake(host.timer.at+(i%5)*.31)
      if(queue.length>=7)read()
    }
    assert.equal(player.stats().errors,0)
    assert(count>=43)
  }finally{player.dispose()}
  read()
  assert.equal(reads,count)
  assert.equal(ctx.traffic.puts,count)
  assert(!host.timer&&!host.raf)
})
