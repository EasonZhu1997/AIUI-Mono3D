import test from 'node:test'
import assert from 'node:assert/strict'
import {pageLabel,checkBrowserReport} from './browser-report.mjs'

const healthy='running · 44 Hz · 12 submits · 1.20 ms · —/s · p95 2.60 ms · fixed · hit — · cache — · 0 errors'

test('the CI report round-trips logical labels without host paths, including renamed split pages',()=>{
  const pages=['/tmp/scratch/index.html','C:\\scratch\\index.html#mono3d-stats','./recording.html',
    'demo.html','/tmp/scratch/developer/renamed.html'].map((file,i)=>({
    path:pageLabel(file,i===4,i),uploads:12,paused:true,resumed:true,clockRecovered:true,
    monitor:i===1?healthy:null}))
  const text=JSON.stringify({offline:true,pages})
  assert.doesNotMatch(text,/scratch|tmp|renamed|[a-z]:\\/i)
  checkBrowserReport(JSON.parse(text))
  assert.equal(pageLabel('/tmp/scratch/private.html',false,6),'page-7.html')
  assert.equal(pageLabel('index.html#mono3d-stats',true,1),'split/index.html#mono3d-stats')
  assert.equal(pageLabel('/tmp/scratch/index.html#mono3d-performance',false,2),'index.html#mono3d-performance')
})

test('absolute paths and failed checks cannot pass report validation',()=>{
  const pages=['index.html','index.html#mono3d-stats','recording.html','demo.html','split/index.html']
    .map(path=>({path,uploads:12,paused:true,resumed:true,clockRecovered:true,monitor:healthy}))
  const run=()=>checkBrowserReport({offline:true,pages})
  run()
  pages[4].path='/tmp/dev/index.html'
  assert.throws(run,/split\/index.html/)
  pages[4].path='split/index.html'
  pages[0].clockRecovered=false
  assert.throws(run,/index.html/)
})

test('only a single terminal zero count can pass the Gym monitor check',()=>{
  const pages=['index.html','index.html#mono3d-stats','recording.html','demo.html','split/index.html']
    .map(path=>({path,uploads:12,paused:true,resumed:true,clockRecovered:true}))
  const check=monitor=>{
    pages[1].monitor=monitor
    checkBrowserReport({offline:true,pages})
  }
  check(healthy)
  for(const suffix of ['10 errors','1 error','20 errors','100 errors','1 errors','00 errors',
    '0 errors · 1 error','0 errors · 0 errors','10 errors · 0 errors','errors','0 errors\n','']){
    const line=healthy.replace('0 errors',suffix)
    assert.throws(()=>check(line),/monitor/,suffix)
  }
  for(const value of [null,undefined,healthy.split(' · 0 errors')[0]])assert.throws(()=>check(value))
  assert.throws(()=>check(healthy.replace('fixed','1 error')))
})
