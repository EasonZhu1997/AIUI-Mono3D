// Run with Node. Only the clock, off-screen display and sensor are synthetic.
// Use the public menu, its actual clips and the same focus / key entry points.
import assert from 'node:assert/strict'
import {Clock,plane} from '../../tools/playback-fixtures.mjs'
import {gymAssets} from '../characters/misa-gym/source.mjs'
import {SequencePlayer} from '../../lib/sequence.js'
import {menuSequence} from './build.mjs'
import {menuClips,openMenu,previewBox} from './menu.js'

const host=new Clock(),screen=plane(),handlers=new Map(),cuts=[],errors=[]
const assets=gymAssets(),files={}
for(const clip of menuClips)files[clip]=await menuSequence(assets,clip)
let starts=0,stops=0
const sensor={
  start(){starts++},stop(){stops++},
  addEventListener(k,fn){handlers.set(k,fn)},
  removeEventListener(k,fn){if(handlers.get(k)===fn)handlers.delete(k)}
}
const menu=openMenu(screen,{host,read:id=>files[id],mode:'head',sensor:()=>sensor,
  onEvent(e){if(e.type==='select')cuts.push([host.now(),e.source,e.clip])},
  onError:e=>errors.push(e)})

function yaw(ms,degrees,stamp=ms){
  host.nowMs=ms
  const a=degrees*Math.PI/360
  handlers.get('reading')({timestamp:stamp,quaternion:[0,Math.sin(a),0,Math.cos(a)]})
  host.pulse(ms)
}
function checkFirstFrame(clip){
  // A select event is only a request. Verify the actual player and pixels.
  assert.equal(menuClips[menu.stats().current],clip)
  const {x,y,width,height}=previewBox,frame=new SequencePlayer(files[clip]).seek(0)
  for(let j=0;j<height;j++){
    const start=4*((y+j)*480+x)
    assert(Buffer.from(screen.bytes.buffer,start,width*4).equals(frame.subarray(j*width*4,(j+1)*width*4)))
  }
}
try{
  menu.show()
  for(let ms=0;ms<=300;ms+=50)yaw(ms,-179)
  assert.equal(menu.stats().view,'tracking')
  // -179° to +178° is three degrees to the right across the seam.
  for(let ms=350;ms<800;ms+=50)yaw(ms,178)
  assert.equal(menu.focus,'box')
  assert.equal(cuts.length,0)
  yaw(800,178)
  checkFirstFrame('boxing')

  const old=handlers.get('reading')
  host.pulse(1520)
  assert.equal(menu.stats().view,'unavailable')
  assert(!menu.onKeyUp({code:'Enter'}))
  assert(menu.dispatch('focus','run'))
  assert(menu.onKeyUp({code:'Enter'}))
  checkFirstFrame('jog')
  assert.deepEqual(cuts,[[800,'dwell','boxing'],[1520,'confirm','jog']])

  // Recenter at a different absolute heading and restart the sensor clock.
  menu.setPointing(true)
  menu.recenter()
  old({timestamp:9000,quaternion:[0,0,0,1]})
  for(let ms=1600;ms<=1900;ms+=50)yaw(ms,60,ms-1600)
  assert.equal(menu.stats().view,'tracking')
  assert.equal(menu.focus,null)
  assert.equal(cuts.length,2)
}finally{menu.dispose()}
assert.deepEqual(errors,[])
assert.deepEqual([starts,stops,handlers.size,host.timer,host.raf],[2,2,0,null,null])
console.log(JSON.stringify({synthetic:true,wearTested:false,cuts,firstFramesChecked:2,starts,stops}))
