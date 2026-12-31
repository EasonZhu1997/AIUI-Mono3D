import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {buildTimed,turnFor} from './timed-readout.mjs'

test('the generated timed page only patches changed fields and keeps full yaw for keys',async t=>{
  const page=buildTimed()
  t.after(()=>page.dispose())
  const {app,host,writes}=await page.open()
  t.after(()=>app.onUnload())
  const key=code=>app.onKeyUp({code,preventDefault(){}})
  assert.deepEqual(writes,[{name:'挥手'}])
  host.advance(6010)
  assert.deepEqual(writes,[{name:'挥手'},{name:'踏步'}])
  key('ArrowLeft')
  assert.deepEqual(writes.at(-1),{angle:'315°'})
  key('Enter')
  let i=writes.length,angle=app.data.angle,name=app.data.name
  while(host.nowMs<13000){
    host.wake()
    const expected=(Math.round(app.yaw*180/Math.PI)%360+360)%360+'°'
    const patch={}
    if(angle!==expected)patch.angle=angle=expected
    if(name!==app.data.name)patch.name=name=app.data.name
    assert.deepEqual(writes.slice(i),Object.keys(patch).length?[patch]:[])
    assert.equal(app.data.angle,expected)
    i=writes.length
  }
  assert.equal(name,'向前点地')
  key('KeyP')
  const snap=(Math.round(app.yaw*4/Math.PI)+1)*Math.PI/4
  key('ArrowRight')
  assert.equal(app.yaw,snap)
  app.onHide()
  const count=writes.length
  host.advance(20000)
  app.onShow()
  assert.equal(writes.length,count)
  assert.equal(app.loop.stats().errors,0)
})

test('the default readout is unchanged and a coarse step cuts page data writes without changing a pixel',async t=>{
  const base=buildTimed(),coarse=buildTimed('--angle-step=5'),slow=buildTimed('--angle-step=15')
  t.after(()=>{base.dispose();coarse.dispose();slow.dispose()})
  assert(base.bytes<=131072&&coarse.bytes<=131072)
  const seconds=10
  const a=await turnFor(base,seconds),b=await turnFor(coarse,seconds),c=await turnFor(slow,seconds)
  // Same Wasm frames at the same virtual times.
  assert.equal(a.submits,b.submits)
  assert.equal(a.submits,c.submits)
  assert(a.pixels.equals(b.pixels)&&a.pixels.equals(c.pixels))
  // 24 degrees per second: about one write per degree by default.
  assert(a.setData>=200&&a.setData<=260,String(a.setData))
  assert(b.setData<=a.setData/4,a.setData+' '+b.setData)
  assert(c.setData<=a.setData/12,a.setData+' '+c.setData)
  for(const text of b.angles)assert.equal(parseInt(text)%5,0,text)
  for(const text of c.angles)assert.equal(parseInt(text)%15,0,text)
  t.diagnostic(JSON.stringify({submits:a.submits,setData:[a.setData,b.setData,c.setData]}))
})

test('only whole-degree divisors of a turn are accepted and the flag is limited to timed pages',()=>{
  const fail=(...args)=>assert.throws(()=>execFileSync(process.execPath,['tools/misa-360.mjs',...args],
    {stdio:'pipe',cwd:new URL('../',import.meta.url)}))
  fail('--eye-v3',join(tmpdir(),'never-created-a'),'zh','timed','--angle-step=7')
  fail('--eye-v3',join(tmpdir(),'never-created-b'),'zh','timed','--angle-step=0')
  fail('--eye-v3',join(tmpdir(),'never-created-c'),'zh','r2','--angle-step=5')
  fail('--eye-v3',join(tmpdir(),'never-created-d'),'zh','timed','--angle-step=5','--angle-step=5')
  fail(join(tmpdir(),'never-created-e'),'zh','stock','--trace')
})
