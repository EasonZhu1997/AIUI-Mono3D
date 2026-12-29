import test from 'node:test'
import assert from 'node:assert/strict'
import {createMono3DPlayer} from 'aiui-mono3d/scene'
import {Clock} from './playback-fixtures.mjs'

for(const kind of ['return','throw','reject'])test('scene teardown closes actor and input before a reentrant unsubscribe: '+kind,async()=>{
  const calls=[],sensors=[],host=new Clock()
  let visible,focus,player,camera
  const fail=Error('actor cleanup')
  const scene={layers:[{asset:'demo',clip:'play'}],camera:{mode:'head'}}
  const sensor=()=>{
    const listeners=new Map()
    const device={listeners,starts:0,stops:0,start(){this.starts++},stop(){this.stops++},
      addEventListener:(key,fn)=>listeners.set(key,fn),removeEventListener:key=>listeners.delete(key)}
    sensors.push(device)
    return device
  }
  const events={
    onVisibilityChange(fn){
      visible=fn
      return ()=>{
        calls.push('off')
        // All listeners must be inert before the first off hook. Native
        // unsubscription may also synchronously call the public player.
        visible(true);focus(false);focus(true)
        player.show();player.pressure();player.setPaused(false);player.recenter()
        player.setLowPower(true);player.dispatch('back');player.dispose()
        if(kind==='throw')throw Error('unsubscribe')
        if(kind==='reject')return Promise.reject(Error('unsubscribe'))
      }
    },
    onFocusChange(fn){focus=fn;return ()=>calls.push('offFocus')}
  }
  player=createMono3DPlayer({},{
    scene,host,sensor,events,onBack:()=>calls.push('back'),
    mount(_ctx,options){
      camera=options.camera
      return {
        show(){calls.push('show');camera.show()},
        hide(){calls.push('hide');camera.hide()},
        pressure(){calls.push('pressure')},pause(){calls.push('pause')},
        recenter(){calls.push('recenter');camera.recenter()},
        setLowPower(){calls.push('power')},
        dispose(){
          calls.push('dispose')
          player.show()
          if(kind==='throw')throw fail
          if(kind==='reject')return Promise.reject(fail)
          return 'closed'
        }
      }
    }
  })
  player.show();visible(false);visible(true)
  const expected=['show','hide','show']
  if(kind!=='throw'){player.hide();expected.push('hide')}
  assert.equal(sensors.length,2)
  if(kind==='throw')assert.throws(()=>player.dispose(),e=>e===fail)
  else if(kind==='reject')await assert.rejects(player.dispose(),e=>e===fail)
  else assert.equal(player.dispose(),'closed')
  player.dispose();player.show();visible(true);focus(true)
  assert.deepEqual(calls,[...expected,'off','offFocus','dispose'])
  assert.equal(sensors.length,2)
  assert(sensors.every(s=>s.starts===1&&s.stops===1&&!s.listeners.size))
  assert(camera.disposed&&!camera.visible)
})
