import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {Script} from 'node:vm'
import {inspectionCSV} from '../../lib/inspection.js'
import {analyzeReview,reviewHTML} from './review.mjs'
import {sampleSession} from './sample.mjs'
import {misaSession} from './misa.mjs'

const read=f=>readFileSync(new URL(f,import.meta.url))
const run=fileURLToPath(new URL('run.mjs',import.meta.url))
const payload=html=>JSON.parse(html.match(/<script id="data" type="application\/json">(.*?)<\/script>/s)[1])

test('synthetic comparison keeps projected overlap separate from transverse intersections',()=>{
  const session=sampleSession(),[a,b]=analyzeReview(session)
  assert.deepEqual([a.frames,b.frames],[72,72])
  // Row 7 differed by one ULP on arm64 and x64 before fixture rounding.
  for(const track of session.clips[0].tracks)assert.equal(track[7][13],-.684282914753)
  assert.equal(a.counts.intersection.frames,18)
  assert(!b.counts.intersection)
  assert(a.events.some(e=>e.frame===18&&e.kind==='intersection'&&e.length>0))
  assert(b.events.some(e=>e.frame===18&&e.kind==='occlusion'&&e.front==='probe'))
  assert(b.events.every(e=>e.level==='info'))
  session.clips[0].tracks[1].pop()
  assert.throws(()=>analyzeReview(session),/unaligned/)
})

test('two rigs can share a source track, a single model also works',()=>{
  const session=sampleSession()
  session.clips[0].tracks=[session.clips[0].tracks[0].slice(15,23)]
  const [a,b]=analyzeReview(session)
  assert.deepEqual(a.events,b.events)
  session.models.pop()
  assert.deepEqual(analyzeReview(session),[a])
  session.clips.push(session.clips[0])
  assert.throws(()=>analyzeReview(session),/clips/)
})

test('standalone page escapes input, embeds all languages and uses the same report',()=>{
  const session=sampleSession()
  session.models[0].name='</script><script>throw 12</script>'
  session.clips[0].tracks=session.clips[0].tracks.map(track=>[Float32Array.from(track[18])])
  const reports=analyzeReview(session),html=reviewHTML(session,reports)
  assert(!html.includes(session.models[0].name))
  assert(!/<script[^>]+src=|<link |fetch\(|XMLHttpRequest/.test(html))
  assert(html.includes(read('../../LICENSE').toString()))
  const data=payload(html)
  assert.deepEqual(data.reports,reports)
  // JSON serializes signed zeros identically.
  assert.deepEqual(data.session.clips[0].tracks[0][0],Array.from(session.clips[0].tracks[0][0],x=>x+0))
  assert.deepEqual(Object.keys(data.labels),['zh','en','ja','fr'])
  for(const [lang,dict] of Object.entries(data.labels)){
    assert.deepEqual(Object.keys(dict).sort(),Object.keys(data.labels.en).sort())
    assert(Object.values(dict).every(s=>s.trim()))
    if(lang==='fr'||lang==='en')assert(!/\p{Script=Han}/u.test(JSON.stringify(dict)))
    for(const [,key] of html.matchAll(/data-text="([^"]+)"/g))assert(dict[key],key)
  }
  new Script(html.match(/<script type="module">([\s\S]*?)<\/script>/)[1])
})

test('CLI accepts explicit JSON, exports the same data, never overwrites a directory',t=>{
  const tmp=mkdtempSync(join(tmpdir(),'motion-inspect-'))
  t.after(()=>rmSync(tmp,{recursive:true,force:true}))
  const out=join(tmp,'output'),input=join(tmp,'input.json')
  const session=sampleSession()
  session.clips[0].tracks=session.clips[0].tracks.map(track=>track.slice(16,19))
  writeFileSync(input,JSON.stringify(session))
  const build=()=>execFileSync(process.execPath,[run,out,input],{cwd:tmp,stdio:'pipe'})
  build()
  const html=readFileSync(join(out,'index.html'),'utf8')
  const reports=JSON.parse(readFileSync(join(out,'report.json')))
  assert.deepEqual(payload(html).reports,reports)
  assert.equal(readFileSync(join(out,'report.csv'),'utf8'),inspectionCSV(reports))
  assert.deepEqual(readFileSync(join(out,'LICENSE')),read('../../LICENSE'))
  assert.throws(build,/EEXIST/)
  assert.equal(readFileSync(join(out,'index.html'),'utf8'),html)
})

test('both Misa rigs cover all 1,350 actual Wasm poses with independent thumb slots',t=>{
  const session=misaSession(),reports=analyzeReview(session)
  assert.equal(session.clips.length,8)
  for(const [i,filename] of ['misa-360/misa360','misa-eye-v3/misa-eye-v3'].entries()){
    const wasm=read('../../examples/characters/'+filename+'.wasm')
    const engine=new WebAssembly.Instance(new WebAssembly.Module(wasm),{}).exports
    engine.init()
    const table=Buffer.from(engine.memory.buffer,1664000,1350*648)
    const rows=reports.filter(r=>r.variant===session.models[i].name)
    assert.deepEqual(rows.map(r=>r.frames),[150,150,150,150,150,150,150,300])
    assert(rows.every(r=>!r.skipped.length&&r.faces===1000&&r.transitions===r.frames-1&&r.seam!==null))
    const packed=Buffer.alloc(table.length)
    let at=0
    for(const clip of session.clips)for(const frame of clip.tracks[i]){
      for(const [k,v] of frame.entries()){
        packed.writeInt16LE(Math.round(v*(k%4===3?10000:30000)),at)
        at+=2
      }
    }
    assert(packed.equals(table),'pose bytes differ')
    const events=rows.flatMap(r=>r.events)
    assert(events.some(e=>e.kind==='occlusion'))
    assert.deepEqual(events.filter(e=>e.level!=='info').map(e=>[e.kind,e.frame]),[['repeat',113]])
    t.diagnostic(rows[0].variant+' • '+at+' pose bytes, '+events.length+' records')
  }
})

test('a linked checkout runs the Misa inspection and validates measurement arguments',t=>{
  const cwd=mkdtempSync(join(tmpdir(),'measurement # '))
  t.after(()=>rmSync(cwd,{recursive:true,force:true}))
  const link=join(cwd,'source')
  symlinkSync(fileURLToPath(new URL('../../',import.meta.url)),link,'junction')
  // No child tools or real inputs are needed for argument validation.
  const run=(...args)=>spawnSync(process.execPath,args,{cwd,encoding:'utf8',env:{...process.env,PATH:''}})
  const files=['examples/characters/misa-360/inspect.mjs','tools/rg.mjs','tools/video.mjs']
  const [model,...measurements]=files.map(file=>join(link,file))
  const inspection=run(model)
  assert.equal(inspection.status,0,inspection.stderr)
  assert.match(inspection.stdout,/frames: 21600,/)
  assert.match(inspection.stdout,/clipped: 0,/)
  assert.match(inspection.stdout,/gaps: 0,/)
  for(const [i,file] of measurements.entries()){
    const invalid=run(file)
    assert.equal(invalid.status,1,invalid.stderr)
    assert.ok(invalid.stderr.includes('node '+files[i+1]+' '),invalid.stderr)
    assert.equal(invalid.stdout,'')
  }
  const urls=files.map(file=>pathToFileURL(join(link,file)).href)
  const load=run('--input-type=module','-e','for(const url of '+JSON.stringify(urls)+')await import(url)')
  assert.equal(load.status,0,load.stderr)
  assert.equal(load.stdout,'')
  assert.equal(load.stderr,'')
})
