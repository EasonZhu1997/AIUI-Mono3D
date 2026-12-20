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

test('RG comparisons and all three reports agree with the individual windows',()=>{
  const read=ext=>readFileSync(new URL('../reports/rg-comparison.'+ext,import.meta.url),'utf8')
  const {comparisons,trajectory,materialAudit}=JSON.parse(read('json'))
  const pages=['md','en.md','ja.md'].map(read)
  const numbers=page=>page.split('\n').filter((s,i,rows)=>s.startsWith('|')&&!rows[i+1]?.startsWith('| ---')).join('\n').match(/\d+(?:\.\d+)?/g)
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
