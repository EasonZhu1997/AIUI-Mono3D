import test from 'node:test'
import assert from 'node:assert/strict'
import {transform} from '../../lib/matrix.js'
import {inspectMotion,unpackGroups,inspectionCSV} from '../../lib/inspection.js'

const sheet=[[-1,-1,0],[1,-1,0],[0,1,0]]
const blade=[[0,0,-1],[0,0,1],[0,2,-1]]
const part=(name,points,slot=0)=>({name,slot,points,indices:[0,1,2]})
const pair={a:'shell',b:'tip'}
const two=(a,b)=>[part('shell',a),part('tip',b,1)]
const pose=(x=0,y=0,z=0)=>Float32Array.from([...transform(),...transform(x,y,z)])
const scan=(parts,frames=[pose()],options={},clip={})=>inspectMotion(
  {action:'test',fps:24,parts,frames,...clip},{pairs:[pair],...options})

test('strict intersection is view-independent and has a reproducible world-space witness',()=>{
  for(const views of [[0],[90,180,-45]]){
    const hit=scan(two(sheet,blade),[pose()],{views,pairs:[{...pair,allowContact:true}]}).events
    assert.equal(hit.length,1)
    assert.deepEqual({...hit[0],segment:hit[0].segment.slice().sort((a,b)=>a[1]-b[1])},
      {kind:'intersection',frame:0,seconds:0,rule:0,level:'error',
      length:1,segment:[[0,0,0],[0,1,0]],faces:[0,0],parts:['shell','tip'],count:1,view:views[0]})
  }
  const rigid=transform(3,.5,-8,.8,-.2,.4)
  const hit=scan(two(sheet,blade),[[...rigid,...rigid]]).events[0]
  assert.equal(hit.kind,'intersection')
  assert(Math.abs(hit.length-1)<1e-12)
  assert(hit.segment.some(p=>Math.hypot(p[0]-3,p[1]-.5,p[2]+8)<1e-12))
})

test('projected overlap needs real area and compares nearest surfaces in each view',()=>{
  const parts=two(sheet,sheet)
  const views=[0,90,180]
  const events=scan(parts,[pose(0,0,2)],{views}).events
  assert.deepEqual(events.map(e=>[e.kind,e.level,e.view,e.front]),[
    ['occlusion','info',0,'tip'],['occlusion','info',180,'shell']])
  for(const event of events)assert(Math.abs(event.gap-2)<1e-10)
  assert.deepEqual(scan(parts,[pose(0,0,2)],{occlusion:false}).events,[])
  const twoLayers=part('shell',[...sheet,...sheet.map(([x,y])=>[x,y,3])])
  twoLayers.indices.push(3,4,5)
  const hit=scan([twoLayers,parts[1]],[pose(0,0,2)],{views:[0]}).events[0]
  assert.deepEqual([hit.front,hit.faces,hit.gap],['shell',[1,0],1])
  // Triangles occupy opposite corners of overlapping bounding boxes.
  const corners=two([[0,0,0],[2,0,0],[0,2,0]],[[2,2,0],[.5,2,0],[2,.5,0]])
  for(const z of [0,1])assert.deepEqual(scan(corners,[pose(0,0,z)],{views:[0]}).events,[])
})

test('boundary contact, explicit allowance, short cross and coplanar area stay distinct',()=>{
  const tangent=[[0,0,0],[0,1,1],[1,0,1]]
  const edge=[[0,0,0],[0,.5,0],[1,0,1]]
  for(const p of [tangent,edge]){
    const parts=two(sheet,p)
    assert.equal(scan(parts).events[0].kind,'touch')
    const hit=scan(parts,[pose()],{pairs:[{...pair,allowContact:true}]}).events[0]
    assert.deepEqual([hit.kind,hit.level],['allowed','info'])
  }
  const tiny=blade.map(([x,y,z])=>[x,y*1e-5,z])
  const hit=scan(two(sheet,tiny)).events[0]
  assert.deepEqual([hit.kind,hit.reason],['suspect','short'])
  assert.equal(scan(two(sheet,tiny),[pose()],{minLength:1e-6}).events[0].kind,'intersection')
  const coplanar=scan(two(sheet,sheet),[pose(.1,.1,0)],{pairs:[{...pair,allowContact:true}]}).events[0]
  assert.deepEqual([coplanar.kind,coplanar.reason],['suspect','coplanar'])
})

test('topological neighbours do not hide other crossings or folded coplanar faces',()=>{
  const mesh=part('shell',[...sheet,[1,1,0],...blade])
  mesh.indices.push(2,1,3,4,5,6)
  const self={pairs:[{a:'shell',b:'shell'}]}
  const hits=scan([mesh],[pose()],self).events
  assert(hits.some(e=>e.kind==='intersection'&&e.faces[1]===2))
  assert(hits.some(e=>e.kind==='adjacent'&&e.faces[1]===1))
  const seam=[part('shell',sheet),part('tip',[sheet[2],sheet[1],[1,1,0]])]
  assert.equal(scan(seam).events[0].kind,'touch')
  const welded=seam.map(p=>({...p,weld:'surface'}))
  assert.equal(scan(welded).events[0].kind,'adjacent')
  welded[1].points[2]=[0,0,0]
  assert.equal(scan(welded).events[0].kind,'suspect')
})

test('group filtering records the actual part, rejects typos and deduplicates within a rule',()=>{
  const parts=[...two(sheet,blade),part('spare',blade,2)],frames=[[...pose(),...transform(10,0,0)]]
  const options={groups:{hands:['spare','tip','tip']},pairs:[{a:'hands',b:'shell'}]}
  const r=scan(parts,frames,options)
  assert.deepEqual(r.events.map(e=>e.parts),[['tip','shell']])
  assert.throws(()=>scan(parts,frames,{groups:{a:['absent']}}),/group/)
  assert.throws(()=>scan(parts,frames,{pairs:[{a:'shell',b:'hand'}]}),/pair/)
  assert.throws(()=>scan([...parts,parts[0]],frames),/duplicate/)
  assert.throws(()=>scan([{...parts[0],indices:[0,1,3]}],frames),/triangle index/)
  assert.throws(()=>scan([part('bad',[...sheet,[0,NaN,1]])]),/vertex/)
  assert.throws(()=>scan(parts,frames,{views:[NaN]}),/views/)
  assert.throws(()=>scan(parts,frames,{bounds:[[1,0,0],[0,1,1]]}),/bounds/)
  assert.throws(()=>scan(parts,frames,{maxStep:-.5}),/thresholds/)
})

test('invalid matrices stay visible and break continuity, collapsed triangles have no fabricated hits',()=>{
  const bad=pose(),bad2=pose()
  bad[13]=NaN;bad2[17]=Infinity
  const r=scan(two(sheet,blade),[pose(),bad,pose(8),bad2,[],pose(9)])
  assert.deepEqual(r.skipped,[1,3,4])
  assert.equal(r.transitions,0)
  assert.deepEqual(r.events.filter(e=>e.kind==='invalid').map(e=>[e.reason,e.slot,e.element]),
    [['matrix',1,1],['matrix',1,5],['stride',undefined,undefined]])
  assert.equal(r.counts.intersection.events,1)
  const collapsed=scan(two(sheet,blade),[[...transform(),...transform(0,0,0,0,0,0,0)]])
  assert.deepEqual(collapsed.events.map(e=>[e.kind,e.parts]),[['degenerate',['tip']]])
  const partial=two(sheet,blade)
  partial[1].indices.unshift(0,0,0)
  assert.deepEqual(scan(partial).events.map(e=>[e.kind,e.faces]),[['degenerate',[0]],['intersection',[0,1]]])
  const big=scan(two(sheet,blade),[[...transform(),...transform(0,0,0,0,0,0,1e308)]])
  assert.equal(big.events[0].reason,'world')
})

test('sampled displacements detect rotations, repeated poses, bounds and optional wrap',()=>{
  const parts=two(sheet,blade)
  const frames=[pose(),pose(),pose(3)]
  const options={pairs:[],bounds:[[-2,-2,-2],[2,2,2]],maxStep:.5}
  const r=scan(parts,frames,options,{loop:true,start:120})
  assert.deepEqual(r.events.map(e=>[e.frame,e.kind]),[[1,'repeat'],[2,'bounds'],[2,'jump'],[0,'seam']])
  assert.deepEqual([r.transitions,r.seam,r.events[3].from,r.events[2].seconds],[2,3,2,120+2/24])
  assert.deepEqual([r.events[1].parts,r.events[1].axis,r.events[1].value],[['tip'],'x',3])
  assert.equal(scan(parts,frames,options).seam,null)
  const rot=scan(parts,[pose(),[...transform(),...transform(0,0,0,0,0,Math.PI)]],{pairs:[]})
  assert.equal(rot.events[0].kind,'jump')
  assert.equal(rot.events[0].distance,4)
  assert.equal(scan(parts,[pose(),pose(1e-6)],{pairs:[],repeatTolerance:1e-5}).events[0].kind,'repeat')
})

test('packed slot remapping, typed arrays and CSV quoting preserve evidence',()=>{
  const groups=[[2,193,[0,0,0,0,0,0,16000,0,0,0,0,0,0,0,16000,0,0,0],[0,1,2]]]
  const [p]=unpackGroups(groups,{slots:[null,null,1],names:['shell']})
  assert.deepEqual(p,{name:'shell',slot:1,tone:193,points:[[0,0,0],[1,0,0],[0,1,0]],indices:[0,1,2]})
  const r=scan(two(sheet,blade),[pose()],{},{action:'x,"y"',variant:'=cmd'})
  const csv=inspectionCSV(r)
  assert(csv.startsWith('variant,action,frame,seconds,level,kind,view,rule,parts,faces,count,'))
  assert(csv.includes(`"'=cmd","x,""y""",0,0,"error","intersection"`))
  assert(csv.includes('"[""shell"",""tip""]","[0,0]"'))
  assert.equal(inspectionCSV([r,r]).split('\r\n').length,4)
})

// Independent general-position oracle. Solve each segment/triangle system
// by determinants; a transverse line has two interior edge hits in total.
test('1,000 deterministic triangle pairs agree with an independent edge oracle',t=>{
  let state=781,positive=0
  const rand=()=>((state=(1664525*state+1013904223)>>>0)/2**31-1)
  const triangle=()=>Array.from({length:3},()=>[rand(),rand(),rand()])
  const delta=(a,b)=>a.map((x,i)=>x-b[i])
  const det=([a,b,c],[d,e,f],[g,h,i])=>a*(e*i-f*h)-b*(d*i-f*g)+c*(d*h-e*g)
  function edge(p,q,[a,b,c]){
    const x=delta(b,a),y=delta(c,a),z=delta(p,q),w=delta(p,a),den=det(x,y,z)
    const u=det(w,y,z)/den,v=det(x,w,z)/den,s=det(x,y,w)/den
    if(u>0&&v>0&&u+v<1&&s>0&&s<1)return p.map((x,i)=>x+s*(q[i]-x))
  }
  const edges=(x,y)=>x.map((p,j)=>edge(p,x[(j+1)%3],y)).filter(Boolean)
  for(let k=0;k<1000;k++){
    const a=triangle(),b=triangle(),hits=[...edges(a,b),...edges(b,a)]
    const events=scan(two(a,b),[pose()],{occlusion:false,epsilon:1e-11,minLength:1e-10}).events
    assert.equal(events.length,hits.length/2,'pair '+k)
    if(!hits.length)continue
    positive++
    assert.equal(events[0].kind,'intersection')
    for(const v of hits)assert(events[0].segment.some(p=>Math.hypot(...delta(v,p))<1e-8))
  }
  assert(positive>100&&positive<900)
  t.diagnostic(positive+' crossings, '+(1000-positive)+' disjoint')
})
