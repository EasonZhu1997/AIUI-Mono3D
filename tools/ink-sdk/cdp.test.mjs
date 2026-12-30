import test from 'node:test'
import assert from 'node:assert/strict'
import {syntheticOrientation} from './cdp.mjs'

for(const exit of ['dispose','error','unhandledrejection','pagehide']){
  test('the desktop sensor releases both timers on '+exit+' and rejects late events',()=>{
    const timers=new Map(),events=[]
    const save=id=>fn=>{timers.set(id,fn);return id}
    const target=new EventTarget()
    for(const type of ['activate','reading'])
      target.addEventListener('absoluteOrientation.'+type,e=>events.push(e.detail))
    const host=Object.assign(new EventTarget(),{
      view:{hostCapabilitiesTarget:target},performance:{now:()=>123},
      setTimeout:save(0),setInterval:save(1),clearTimeout:id=>timers.delete(id),clearInterval:id=>timers.delete(id)
    })
    const stats={starts:0,stops:0,readings:0,hostStops:0}
    const {capability,dispose}=syntheticOrientation(host,'still',stats)
    capability.start({sessionId:1})
    const old=[...timers.values()]
    capability.stop()
    assert.equal(timers.size,0)
    capability.start({sessionId:2})
    const next=[...timers.values()]
    for(const fn of [...old,...next])fn()
    assert.deepEqual(events.map(e=>e.sessionId),[2,2])
    if(exit==='dispose')dispose()
    else host.dispatchEvent(new Event(exit))
    dispose()
    for(const fn of next)fn()
    capability.start({sessionId:3})
    assert.equal(timers.size,0)
    assert.equal(events.length,2)
    assert.deepEqual(stats,{starts:2,stops:1,readings:1,hostStops:1})
  })
}
