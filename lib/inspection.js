// Opt-in offline analysis only. No player hooks, I/O or frame scheduling.
import {box,worldParts,preparePart,inspectRule} from './inspect-geometry.js'

const array=x=>Array.isArray(x)||ArrayBuffer.isView(x)&&!(x instanceof DataView)
const named=s=>typeof s==='string'&&s.trim().length>0
const nonnegative=n=>Number.isFinite(n)&&n>=0
function check(ok,why){if(!ok)throw RangeError(why)}

// Interleaved x,nx,y,ny,z,nz groups with local indices and one joint per group.
// A remap is needed only for streams using a different joint palette.
export function unpackGroups(groups,{names,slots}={}){
  return groups.map(([slot,tone,values,indices],i)=>{
    check(array(values)&&values.length%6===0&&values.every(Number.isFinite),'bad packed group '+i)
    const points=[]
    for(let j=0;j<values.length;j+=6)points.push([values[j]/16000,values[j+2]/16000,values[j+4]/16000])
    return {name:names?names[i]:'g'+i,slot:slots?slots[slot]:slot,tone,points,indices}
  })
}

function compile(parts,groups,pairs){
  const ids=new Map()
  parts.forEach(({name,slot,points,indices,weld},i)=>{
    check(named(name)&&!ids.has(name),'missing or duplicate part '+name)
    ids.set(name,[i])
    check(Number.isSafeInteger(slot)&&slot>=0&&(!weld||named(weld)),'bad slot or weld '+name)
    check(Array.isArray(points)&&points.length>=3&&points.every(p=>array(p)&&p.length>=3&&
      [p[0],p[1],p[2]].every(Number.isFinite)),'bad vertex '+name)
    check(array(indices)&&indices.length>0&&indices.length%3===0&&indices.every(j=>
      Number.isSafeInteger(j)&&j>=0&&j<points.length),'bad triangle index '+name)
  })
  for(const [name,members] of Object.entries(groups)){
    check(named(name)&&!ids.has(name)&&Array.isArray(members)&&members.length&&
      members.every(n=>ids.has(n)&&parts[ids.get(n)[0]].name===n),'bad group '+name)
    ids.set(name,[...new Set(members.flatMap(n=>ids.get(n)))])
  }
  const selected=new Set()
  const rules=pairs.map(({a,b,allowContact=false})=>{
    check(ids.has(a)&&ids.has(b)&&typeof allowContact==='boolean','bad pair '+a+' / '+b)
    const seen=new Set(),pairs=[]
    for(const i of ids.get(a))for(const j of ids.get(b)){
      const key=Math.min(i,j)+','+Math.max(i,j)
      if(seen.has(key))continue
      seen.add(key)
      selected.add(i);selected.add(j)
      pairs.push([i,j])
    }
    return {a,b,allowContact,pairs}
  })
  return {rules,selected}
}

function compare(from,to){
  let distance=0,part,vertex
  for(let i=0;i<to.length;i++)for(let j=0;j<to[i].points.length;j++){
    const a=from[i].points[j],b=to[i].points[j]
    const d=(b[0]-a[0])**2+(b[1]-a[1])**2+(b[2]-a[2])**2
    if(d>distance){distance=d;part=i;vertex=j}
  }
  if(part===undefined)return {distance:0}
  return {distance:Math.sqrt(distance),parts:[to[part].name],vertex,
    segment:[from[part].points[vertex],to[part].points[vertex]]}
}
function outside(part,[lo,hi]){
  for(const [i,p] of part.points.entries())for(let k=0;k<3;k++){
    if(p[k]<lo[k]||p[k]>hi[k])return {vertex:i,axis:'xyz'[k],value:p[k],limit:p[k]<lo[k]?lo[k]:hi[k]}
  }
}
const levels={invalid:'error',bounds:'error',intersection:'error',degenerate:'error',
  suspect:'warning',touch:'warning',jump:'warning',seam:'warning',repeat:'warning',
  allowed:'info',adjacent:'info',occlusion:'info'}

// Frame zero is the first sample. Bad poses break continuity; neither bridge
// over a broken frame nor replace it with the previous pose.
export function inspectMotion({action,variant='',parts,frames,fps,loop=false,start=0},{
  pairs=[],groups={},views=[0,45,-45,90],occlusion=true,bounds=null,
  epsilon=1e-8,minLength=.00002,maxStep=.25,maxSeam=maxStep,repeatTolerance=0
}={}){
  check(named(action)&&typeof variant==='string'&&Number.isFinite(fps)&&fps>0&&
    nonnegative(start)&&typeof loop==='boolean','invalid motion')
  check(Array.isArray(parts)&&parts.length&&Array.isArray(frames)&&frames.length,'missing parts or frames')
  check(Array.isArray(views)&&views.length&&views.every(v=>Number.isFinite(v)&&Math.abs(v)<=360)&&
    new Set(views).size===views.length&&typeof occlusion==='boolean','invalid views')
  check([epsilon,minLength,maxStep,maxSeam,repeatTolerance].every(nonnegative)&&epsilon>0&&
    minLength>=epsilon&&repeatTolerance<=maxStep,'invalid thresholds')
  check(bounds===null||Array.isArray(bounds)&&bounds.length===2&&
    bounds.every(p=>array(p)&&p.length===3&&p.every(Number.isFinite))&&
    bounds[0].every((n,k)=>n<=bounds[1][k]),'invalid bounds')
  const {rules,selected}=compile(parts,groups,pairs)
  const required=(Math.max(...parts.map(p=>p.slot))+1)*12
  const options={views,occlusion,epsilon,minLength,maxStep,maxSeam,repeatTolerance,bounds,pairs,groups}
  const events=[],counts={},affected=new Map(),skipped=[]
  function add(frame,hit){
    const {kind}=hit
    events.push({frame,seconds:start+frame/fps,level:levels[kind],view:views[0],...hit})
    if(!affected.has(kind))affected.set(kind,new Set())
    affected.get(kind).add(frame)
    counts[kind]??={events:0,frames:0}
    counts[kind].events++
    counts[kind].frames=affected.get(kind).size
  }
  let first,prev,stride,transitions=0,extent=null
  for(let f=0;f<frames.length;f++){
    const pose=frames[f]
    const reject=detail=>{
      add(f,{kind:'invalid',...detail})
      skipped.push(f)
      prev=null
    }
    if(!array(pose)||pose.length<required||pose.length%12||stride&&pose.length!==stride){
      reject({reason:'stride',value:pose?.length??0,limit:stride||required})
      continue
    }
    stride=pose.length
    const bad=pose.findIndex(x=>!Number.isFinite(x))
    if(bad>=0){
      const slot=Math.floor(bad/12)
      reject({reason:'matrix',slot,element:bad%12,parts:parts.filter(p=>p.slot===slot).map(p=>p.name)})
      continue
    }
    const current=worldParts(parts,pose)
    const invalid=current.find(p=>p.points.some(v=>!v.every(Number.isFinite)))
    if(invalid){reject({reason:'world',parts:[invalid.name]});continue}
    if(f===0)first=current
    for(const [i,p] of current.entries()){
      const collapsed=preparePart(p,selected.has(i))
      if(collapsed.length)add(f,{kind:'degenerate',parts:[p.name],faces:collapsed})
      extent=extent?box([...extent,...p.box]):p.box
      if(bounds){
        const hit=outside(p,bounds)
        if(hit)add(f,{kind:'bounds',parts:[p.name],...hit})
      }
    }
    if(prev){
      transitions++
      const change=compare(prev,current)
      if(change.distance<=repeatTolerance)add(f,{kind:'repeat',from:f-1,distance:change.distance,limit:repeatTolerance})
      else if(change.distance>maxStep)add(f,{kind:'jump',from:f-1,...change,limit:maxStep})
    }
    for(const [index,rule] of rules.entries()){
      for(const hit of inspectRule(rule,current,options))add(f,{rule:index,...hit})
    }
    prev=current
  }
  const seam=loop&&frames.length>1&&first&&prev?compare(prev,first):null
  if(seam&&seam.distance>maxSeam)add(0,{kind:'seam',from:frames.length-1,...seam,limit:maxSeam})
  return {action,variant,fps,start,loop,frames:frames.length,skipped,transitions,seam:seam?.distance??null,
    parts:parts.length,faces:parts.reduce((n,p)=>n+p.indices.length/3,0),
    extent,options,counts,events}
}

const columns=['variant','action','frame','seconds','level','kind','view','rule','parts','faces','count',
  'reason','front','gap','sample','from','distance','length','segment','vertex','axis','value','limit','slot','element']
function cell(value){
  if(value==null)return ''
  if(typeof value==='number')return String(value)
  const s=typeof value==='string'?value:JSON.stringify(value)
  // Avoid spreadsheet formulas in user-supplied names.
  return '"'+(/^\s*[=+@-]/.test(s)?"'":'')+s.replaceAll('"','""')+'"'
}
export function inspectionCSV(reports){
  const rows=[columns.join(',')]
  for(const {action,variant,events} of Array.isArray(reports)?reports:[reports]){
    for(const event of events){
      const row={action,variant,...event}
      rows.push(columns.map(k=>cell(row[k])).join(','))
    }
  }
  return rows.join('\r\n')+'\r\n'
}
