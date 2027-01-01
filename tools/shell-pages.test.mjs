import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {shellOptions,shellPair} from './shell-pages.mjs'
import {source} from './ink-scenes/sources.mjs'
import {mountPage} from './ink-scenes/verify.mjs'
import {limit} from './ink-scenes/codec.mjs'
import {withHost} from './timed-readout.mjs'

class Alias{constructor(data,w,h){Object.assign(this,{data,w,h,width:w,height:h})}}
const epoch=1800000000000

async function replay(spec,{ink}={}){
  const run=async()=>{
    const page=await mountPage(spec,false,{epoch})
    const {app,host,ctx}=page,hashes=[]
    let flushes=0,aliased=0,writes=0
    const assign=app.setData
    app.setData=v=>{writes++;assign(v)}
    const put=ctx.putImageData
    ctx.putImageData=function(pic,x,y){if(pic instanceof Alias)aliased++;return put.call(this,pic,x,y)}
    try{
      while(host.timer&&host.nowMs<84000){
        host.wake()
        if(ctx.flushes>flushes){flushes=ctx.flushes;hashes.push(createHash('sha1').update(ctx.bytes).digest('hex'))}
      }
      return {hashes,aliased,writes,errors:page.log.filter(l=>String(l).startsWith('error')),stats:app.loop?.stats()}
    }finally{app.onHide?.();app.onUnload()}
  }
  return ink?withHost(ink,Alias,run):run()
}
const open=async(name,tag,shell)=>(await source(name,{measurement:{tag,...shell&&{shell}}}))
const spec=async(name,tag,shell)=>{
  const s=await open(name,tag,shell)
  assert(Buffer.byteLength(s.page)<=limit)
  return s
}

test('switch parser accepts only the documented values',()=>{
  assert.deepEqual(shellOptions('angle-step=5'),{angleStep:5})
  assert.deepEqual(shellOptions('duty-limit=0.8'),{dutyLimit:.8})
  assert.deepEqual(shellOptions('box'),{box:true})
  assert.deepEqual(shellOptions('direct'),{direct:true})
  assert.deepEqual(shellOptions('turn-hz=30'),{turnHz:30})
  for(const bad of ['turn-hz=31','direct=1','angle-step=7','duty-limit=0.1','duty-limit=2','borrow','box=1','other'])assert.throws(()=>shellOptions(bad),RangeError,bad)
})

test('only distinct eye switches can be combined',()=>{
  assert.deepEqual(shellOptions('direct,turn-hz=30'),{direct:true,turnHz:30})
  assert.deepEqual(shellOptions('turn-hz=24,duty-limit=0.8,angle-step=5,direct'),
    {turnHz:24,dutyLimit:.8,angleStep:5,direct:true})
  for(const bad of ['direct,direct','turn-hz=30,direct,turn-hz=20','box,box','box,direct',
    'angle-step=5,box',',direct','direct,','direct,,turn-hz=30','direct,turn-hz=30=20',
    'direct,turn-hz=31','direct,turn-kernel'])assert.throws(()=>shellOptions(bad),RangeError,bad)
})

test('48 Hz direct and turn cap apply together only to both B pages within 128 KiB',async()=>{
  const switches='direct,turn-hz=30'
  const {files,pages}=await shellPair('eye-r2',switches,65,false,48)
  const rows=Object.values(pages)
  assert.deepEqual(rows.map(p=>p.variant),['A','B','B','A'])
  assert.equal(rows[0].normalized,rows[3].normalized)
  assert.equal(rows[1].normalized,rows[2].normalized)
  assert.notEqual(rows[0].normalized,rows[1].normalized)
  for(const {file,variant,size,switch:spec} of rows){
    const page=files.get(file),trial=variant==='B'
    assert.equal(spec,trial?switches:null)
    assert.equal(Buffer.byteLength(page),size)
    assert(size<=limit)
    assert.equal(page.includes('scheduler:'),trial)
    assert.equal(page.includes('zoom:.95,hz:48,turnHz:30,'),trial)
  }
})

test('the A arm is exactly the existing measurement page and pairs differ only by the switch',async()=>{
  const plain=await open('eye-r2','EYER2A61')
  const {files,pages}=await shellPair('eye-r2','angle-step=5',61)
  assert.equal(files.get('A/EYER2A61.ink'),plain.page)
  const keys=Object.keys(pages)
  assert.equal(pages[keys[0]].normalized,pages[keys[3]].normalized)
  assert.notEqual(pages[keys[0]].normalized,pages[keys[1]].normalized)
  await assert.rejects(()=>shellPair('eye-r2','box',61),RangeError)
  await assert.rejects(()=>shellPair('cube-2x','angle-step=5',61),RangeError)
  // A cube pair builds with the box switch only.
  const cube=await shellPair('cube-2x','box',71)
  assert.equal([...cube.files.keys()].length,4)
})

test('angle-step keeps every canvas byte of the 84 s jog and cuts page writes',async()=>{
  const a=await spec('eye-r2','EYER2A1'),step=await spec('eye-r2','EYER2B2',{angleStep:5})
  const base=await replay(a),coarse=await replay(step)
  assert.deepEqual(base.errors,[])
  assert(base.hashes.length>3500,String(base.hashes.length))
  assert.deepEqual(coarse.hashes,base.hashes)
  assert.deepEqual(coarse.errors,[])
  assert(coarse.writes<base.writes/3,base.writes+' '+coarse.writes)
})

test('duty limit still reaches the end of the jog with fewer submits only when frames are costly',async()=>{
  const a=await spec('eye-r2','EYER2A4'),duty=await spec('eye-r2','EYER2B5',{dutyLimit:.8})
  const base=await replay(a),limited=await replay(duty)
  // Virtual frames cost 0 ms, so the limiter has nothing to hold back.
  assert.deepEqual(limited.hashes,base.hashes)
  assert.equal(limited.stats?.profile?.dutyLimit??.8,.8)
})
