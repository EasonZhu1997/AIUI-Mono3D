import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {samples,summarize} from './rg.mjs'

test('RG sampler uses distinct actual present times and complete one-second windows',()=>{
  const raw='16666666\n1 0 1\n1 9223372036854775807 1\n1 5 7\n3 5 2\n2 3 8'
  assert.deepEqual(samples(raw),{period:16666666,ns:[3n,5n]})
  assert.throws(()=>samples('bad layer'))
  const ns=[0n,16000000n,1000000000n,1016000000n,2000000000n]
  const s=summarize(ns,2)
  assert.deepEqual(s.per,[2,2]);assert.equal(s.over25Ms,1)
  assert.equal(s.frames,4);assert.equal(s.min1,2);assert.equal(s.maxMs,984)
  assert.throws(()=>summarize(ns.slice(0,-1),2),/Incomplete/)
})

// French tables use a decimal comma and narrow no-break spaces before % and
// between thousands. Keep every digit when comparing against the recorded data.
function tableNumbers(text,ext){
  return ext==='fr.md'?text.replace(/(?<=\d),(?=\d)/g,'.')
    .replace(/(?<=\d)\u202f(?=\d{3}\b)/g,',').replaceAll('\u202f%','%'):text
}

test('RG comparisons and all four reports agree with the individual windows',()=>{
  const read=ext=>readFileSync(new URL('../reports/rg-comparison.'+ext,import.meta.url),'utf8')
  const {comparisons,trajectory,materialAudit}=JSON.parse(read('json'))
  const pages=['md','en.md','ja.md','fr.md'].map(ext=>tableNumbers(read(ext),ext))
  const numbers=page=>page.split('\n').filter((s,i,rows)=>s.startsWith('|')&&!rows[i+1]?.startsWith('| ---')).join('\n').match(/\d+(?:,\d{3})*(?:\.\d+)?/g)
  for(const page of pages.slice(1))assert.deepEqual(numbers(page),numbers(pages[0]))
  const format=new Intl.NumberFormat('en',{minimumFractionDigits:2,maximumFractionDigits:2})
  const inTable=v=>assert.ok(numbers(pages[0]).includes(format.format(v)),String(v))
  const sum=values=>values.reduce((a,b)=>a+b,0)
  const reference=comparisons.slice(0,4).flatMap(c=>c.windows)
  assert.equal(reference.length,28)
  assert.equal(sum(reference.map(w=>w.seconds)),304)
  assert.equal(sum(reference.map(w=>w.frames)),14625)
  for(const w of [...comparisons.flatMap(c=>c.windows),...trajectory]){
    assert.equal(w.per.length,w.seconds)
    assert.equal(sum(w.per),w.frames)
    assert.equal(Math.min(...w.per),w.min1)
  }
  for(const c of comparisons)for(const mean of c.means){
    const rows=c.windows.filter(w=>w.mode===mean.mode)
    assert.equal(rows.length,2)
    for(const key of ['fps','medianMs','p95Ms'])if(key in mean){
      assert.ok(Math.abs(mean[key]-sum(rows.map(w=>w[key]))/2)<1e-5)
      inTable(mean[key])
    }
    for(const key of ['frames','over25'])assert.equal(mean[key],sum(rows.map(w=>w[key])))
    assert.equal(mean.min1,Math.min(...rows.map(w=>w.min1)))
    assert.equal(mean.peakMs,Math.max(...rows.map(w=>w.peakMs)))
  }
  for(const sample of trajectory)inTable(sample.fps)
  assert.equal(sum(materialAudit.map(w=>w.drawImage)),7356)
})

test('real-time 3D comparisons use actual presents, equal windows and matched baselines',()=>{
  const read=ext=>readFileSync(new URL('../reports/rg-realtime.'+ext,import.meta.url),'utf8')
  const {runs,fallbackCount,adjacentRepeatedMisaSamples}=JSON.parse(read('json'))
  assert.deepEqual(runs.map(r=>r.subject),['Horse','Jog','Open','Jog','Open','Jog','Open'])
  assert.equal(fallbackCount,0)
  assert.equal(adjacentRepeatedMisaSamples,0)
  const pages=['md','en.md','ja.md','fr.md'].map(ext=>tableNumbers(read(ext),ext).split(/\r?\n/)
    .filter(line=>line.startsWith('| ')&&line.includes('%')).map(line=>line.split(' | ').slice(1).join(' | ')))
  const mean=v=>v.reduce((s,n)=>s+n,0)/v.length
  const formatted=m=>{
    const signed=(v,n)=>(v>=0?'+':'')+v.toFixed(n)
    return [...['native','direct','buffered'].map(k=>m[k].toFixed(2)),
      signed(m.directDelta,2),signed(m.directPct,1)+'%',signed(m.nativePct,1)+'% |'].join(' | ')
  }
  for(const [idx,run] of runs.entries()){
    const {windows,means,order}=run
    const rotated=idx===1||idx===2
    assert.equal(windows.length,rotated?18:6)
    if(rotated){
      const keys=['native','direct','buffered']
      assert.deepEqual(order,[...'012210120021201102'].map(i=>keys[Number(i)]))
      assert.deepEqual([run.blockSeconds,run.startSecond,run.endSecond],[6,.5,5.5])
    }else assert.deepEqual(order,[...order].reverse())
    for(const w of windows){
      assert.equal(w.mode,order[w.block-1])
      assert.equal(w.seconds,run.endSecond-run.startSecond)
      assert.equal(w.per.length,w.seconds)
      assert.equal(w.frames,w.per.reduce((a,b)=>a+b,0))
      assert.equal(w.min1,Math.min(...w.per))
      assert.ok(w.renders>0&&w.frames<=w.fullBlockSubmitted)
      assert.equal(w.fullBlockDrawn-w.fullBlockSubmitted,w.mode==='buffered'?1:0)
      assert.equal(w.fps,+((w.frames-1)*1e9/w.elapsedNs).toFixed(6))
    }
    for(const k of ['native','direct','buffered']){
      const pair=windows.filter(w=>w.mode===k)
      assert.equal(pair.length,rotated?6:2)
      assert.ok(Math.abs(means[k]-mean(pair.map(w=>w.fps)))<.000002)
      if(k==='buffered')continue
      const delta=means.buffered-means[k]
      assert.ok(Math.abs(means[k+'Delta']-delta)<.000002)
      assert.ok(Math.abs(means[k+'Pct']-100*delta/means[k])<.0001)
    }
    for(const page of pages)assert.equal(page[idx<3?idx:idx+6],formatted(means))
    if(rotated){
      assert.equal(run.rounds.length,3)
      for(const [i,round] of run.rounds.entries()){
        for(const k of ['native','direct','buffered']){
          const group=windows.slice(i*6,i*6+6).filter(w=>w.mode===k)
          assert.equal(group.length,2)
          assert.ok(Math.abs(round[k]-mean(group.map(w=>w.fps)))<.000002)
        }
        for(const page of pages)assert.equal(page[idx*3+i],formatted(round))
      }
    }
  }
})
