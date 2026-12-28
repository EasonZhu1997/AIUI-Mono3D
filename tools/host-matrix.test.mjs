import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const read=file=>readFileSync(new URL(file,import.meta.url),'utf8')
const matrix=read('../docs/HOST-COMPATIBILITY.md')
// Keep a stable test identity even if its line moves. Never infer hardware
// support from one of these local contracts.
const coverage={
  'API-PROBE':['host-capabilities','context capabilities probe once without writes, including optional ImageData view support'],
  'RG-SENSOR':['head-direction','blur releases the sensor and blocks implicit and explicit input until a fresh calibration'],
  'RG-INK':['host-scene-adapters','a masked screen flush is never invoked while running, paused or invalidated'],
  'RG-UPLOAD':['eye-live-upload','a veto, retained consumer, copied or rejected view keeps native full frames independent of Wasm'],
  'RG-UNKNOWN':['host-mount','unknown upload lifetime never requests an alias probe during playback'],
  'RG-CLOCK':['host-window','direct deadlines fall back to a paired timer on the native performance clock and reject stale wakes'],
  'RG-RAF':['host-window','an uncancellable animation request cannot cross a timed direct mount'],
  'RG-TRACE':['host-window','a trace measures only an approved upload and never turns a denied hook into a submission'],
  'RG-OPFS':['resource-boundaries','OPFS cleans failed open, write, close and silent corruption without losing verified neighbours'],
  'RG-AIX':['host-templates','offline Ink starters contain only the expected imports within the page budget'],
  'INK-WEB':['host-resource-lifecycle','Ink Page lexical timers and Canvas work without leaking into a restricted scope'],
  'INK-PARK':['host-resource-lifecycle','no usable scheduler paints one frame per invalidation and no hidden frames'],
  'WV-READ':['host-window','no-reader fallback validates decoded bytes and fails closed before a required stream'],
  'WV-CANVAS':['host-scene-adapters','spatial capabilities record missing pattern, rejected options and soft snapshot failures'],
  'WV-MASK':['host-window','a masked WebView blits from the real first spare without reading pattern or passing options'],
  'CHROME':['resource-boundaries','showcase works without flush from the first show through pause, invalidate, resume and dispose'],
  'SAFARI':['host-resource-lifecycle','an advertised but denied OPFS namespace uses a bounded session-only fallback'],
  'FIREFOX':['host-capabilities','DOM visibility fallback cancels work, drops owned cache and retains the last actor until disposal']
}

function check(text,source=read){
  const sections=text.split(/<!-- host-matrix:(?:start|end) -->/)
  assert.equal(sections.length,3)
  const lines=sections[1].trim().split('\n').slice(2)
  const remaining=new Set(Object.keys(coverage))
  for(const row of lines){
    const cells=row.split('|').map(s=>s.trim())
    assert.equal(cells.length,8,row)
    const [,id,host,probe,fallback,status,link]=cells
    assert(remaining.delete(id),'unexpected or repeated '+id)
    const type=id==='RG-AIX'?'源码静态检查':'模拟'
    assert(host&&probe&&fallback&&status.startsWith(type+'，待实测'),id)
    const [file,title]=coverage[id]
    const match=link.match(/^\[([\w-]+):([1-9]\d*)\]\(\.\.\/tools\/\1\.test\.mjs#L\2\)$/)
    assert.equal(match?.[1],file,id)
    const line=source('./'+file+'.test.mjs').split('\n')[Number(match[2])-1]
    assert(line?.startsWith("test('"+title+"',"),id+' requires '+title)
  }
  assert.deepEqual([...remaining],[],'missing host cases')
}

test('each compatibility row names a specific current offline contract',()=>check(matrix))
test('missing, repeated, renamed, skipped or mislabelled evidence cannot validate the matrix',()=>{
  const row=matrix.split('\n').find(line=>line.startsWith('| RG-SENSOR |'))
  for(const replacement of ['',row+'\n'+row,row.replace('模拟，待实测','实测'),
    row.replace(/#L[0-9]+/,'#L0'),row.replace('RG-SENSOR','RG-INK')])
    assert.throws(()=>check(matrix.replace(row,replacement)))
  for(const replacement of ["test('removed',","test.skip('blur releases"])
    assert.throws(()=>check(matrix,file=>read(file).replace("test('blur releases",replacement)))
})
