import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {jogInputs,jogWindow,measureJog} from './bench-jog.mjs'

test('Jog replays the preceding cache history before selecting actual submission times',t=>{
  const dir=mkdtempSync(join(tmpdir(),'jog-clock-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const file=join(dir,'sample.json')
  // Six different poses, then revisit the last one after a full cycle.
  const rows=[0,20000,40000,60000,80000,100000,2600000].map((us,i)=>{
    const start=i?us+1000:0
    return [start,start+1,start+990,start+1000,us,900+Math.floor(us*60/1e6)%150,900000,+(i===6)]
  })
  const load=values=>{
    writeFileSync(file,JSON.stringify(values))
    return jogInputs(file)
  }
  const input=load(rows)
  assert.deepEqual(jogWindow(input,'22:42'),[1,2])
  assert.deepEqual(jogWindow(input,'2602:2603'),[6,7])
  for(const range of ['42:42','10:11','-1:2','0:84001','4:'])
    assert.throws(()=>jogWindow(input,range))
  const result=measureJog(file,'2602:2603')
  assert.equal(result.history,6)
  assert.equal(result.selected,1)
  assert.equal(result.rows[0].hits,1)
  assert.equal(result.layerFps,null)
  assert.equal(result.deviceCpu,null)
  // The selected hit is valid, but a false hit in the warm history must fail.
  const wrongHistory=rows.map(row=>row.slice())
  wrongHistory[1][7]=1
  load(wrongHistory)
  assert.throws(()=>measureJog(file,'2602:2603'),/cache history drift at row 1/)
  rows[6][7]=0
  load(rows)
  assert.throws(()=>measureJog(file),/cache history/)
  for(const [column,value] of [[0,998],[1,22222],[2,20000],[3,2000],[4,22222],[5,989],[6,123],[7,2]]){
    const bad=rows.map(r=>r.slice())
    bad[1][column]=value
    assert.throws(()=>load(bad))
  }
  const triples=rows.map(r=>r.slice(4,7))
  assert.throws(()=>load([rows[0],triples[1]]))
  assert.throws(()=>jogWindow(load(triples),'22:42'))
  assert.deepEqual(load(triples),input.map(r=>r.slice(0,3)))
  assert.equal(jogInputs(null).length,4032)
})
