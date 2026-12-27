// Same camera sweep and foreground-only acceptance limits for the private
// stock-control fixture and the separately packaged ABI 1 character path.
import assert from 'node:assert/strict'
import {selectLod} from '../lib/lod-selection.js'
import {planeBytes,view} from './raster-transfer-fixtures.mjs'

function near(image,i){
  const pixel=i/4,x=pixel%480,y=(pixel-x)/480
  for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)
    if(x+dx>=0&&x+dx<480&&y+dy>=0&&y+dy<352&&image[i+(dy*480+dx)*4+3])return true
  return false
}
function diff(a,b){
  let area=0,union=0,edges=0,changed=0,green=0,distant=0,signed=0
  for(let i=0;i<planeBytes;i+=4){
    if(a[i+3])area++
    if(!a[i+3]&&!b[i+3])continue
    union++
    if(a[i+3]!==b[i+3]){
      edges++
      if(!near(a[i+3]?b:a,i))distant++
    }
    if(a[i]!==b[i]||a[i+1]!==b[i+1]||a[i+2]!==b[i+2]||a[i+3]!==b[i+3])changed++
    green+=Math.abs(a[i+1]-b[i+1])
    signed+=a[i+1]-b[i+1]
  }
  assert(union>0)
  return {area,union,edges,distant,changed,edgeRatio:edges/union,mae:green/union,green,exposure:signed/union}
}

export function verifyLodSweep(levels,sample){
  const faces=levels.map(x=>x.faces),switches=[],counts=levels.map(()=>0)
  assert.equal(faces[0],1000)
  assert(faces[0]>faces[1]&&faces[1]>faces[2])
  const previous=new Uint8ClampedArray(planeBytes)
  let maxMae=0,maxEdges=0,maxExposure=0
  for(const orbit of [0,Math.PI])for(let id=0;id<8;id++){
    let last=0,area=planeBytes/4
    for(let i=0;i<=120;i++){
      const zoom=.18+.72*Math.abs(60-i)/60
      const args=[id,i/60,orbit+id*.42+.009*i,.08*Math.sin(i*.051),zoom]
      const next=selectLod(levels,area,last)
      counts[next]++
      const {now,reference,same}=sample(args,last,next)
      assert.equal(now.length,planeBytes)
      if(!next)assert(view(now).equals(view(reference)))
      const error=diff(now,reference)
      assert(error.mae<=2&&error.edgeRatio<=.01&&!error.distant,JSON.stringify({orbit,id,i,next,error}))
      maxMae=Math.max(maxMae,error.mae)
      maxEdges=Math.max(maxEdges,error.edgeRatio)
      maxExposure=Math.max(maxExposure,Math.abs(error.exposure))
      if(next!==last){
        const delta=diff(now,same)
        const natural=diff(same,previous),observed=diff(now,previous)
        switches.push({orbit,id,i,zoom,last,next,...delta,extra:(observed.green-natural.green)/delta.union})
      }
      previous.set(now)
      area=error.area
      last=next
    }
    assert.equal(last,0)
  }
  console.log(JSON.stringify({faces,counts,maxMae,maxEdges,maxExposure,switches}))
  for(const direction of ['01','12','21','10'])
    assert(switches.filter(s=>''+s.last+s.next===direction).length>=16)
  // Explicit host-side review thresholds, over foreground union, not
  // diluted by the surrounding transparent 480 x 352 canvas.
  for(const s of switches){
    assert(s.edgeRatio<=.01,JSON.stringify(s))
    assert(s.mae<=2,JSON.stringify(s))
    assert.equal(s.distant,0,JSON.stringify(s))
    assert(Math.abs(s.extra)<=2,JSON.stringify(s))
  }
}
