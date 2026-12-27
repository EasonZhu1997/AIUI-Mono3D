import assert from 'node:assert/strict'
import test from 'node:test'
import {createPlayback} from '../lib/playback.js'
import {Clock} from './playback-fixtures.mjs'

const item=id=>({id,count:60,fps:60})
for(const at of ['initial clock','final clock','signal','options','build','cancel']){
  test('pending prepare loses ownership during '+at,async t=>{
    const host=new Clock(),log=[]
    const p=createPlayback({host,hz:40,draw:f=>{log.push(f.clip.id)}})
    t.after(()=>p.dispose())
    p.play(item(0))
    let replaced=false
    function replace(){
      if(!replaced){replaced=true;p.play(item(6))}
    }
    function clock(){
      host.now=function(){delete host.now;replace();return this.nowMs}
    }
    if(at==='initial clock')clock()
    const options={}
    if(at==='options')Object.defineProperty(options,'blendMs',{enumerable:true,get(){replace();return 0}})
    if(at==='cancel'){
      host.clearTimeout=function(id){delete host.clearTimeout;this.clearTimeout(id);replace()}
    }
    const accepted=await p.prepare(()=>{
      if(at==='final clock')clock()
      if(at==='signal')options.signal={get aborted(){replace();return false}}
      if(at==='build')return {...item(2),get count(){replace();return 60}}
      return item(2)
    },options)
    host.wake()
    assert.deepEqual(log,[0,6,6])
    assert(!accepted)
    assert(host.timer&&host.raf)
  })
}
