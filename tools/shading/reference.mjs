// Slow independent CPU oracle for the selectable parts. Only stock pose(),
// projection, triangle coverage and interpolation are shared with the lab.
import {horseView,motion,lens} from '../../examples/horse.js'
import {views,lights,probe} from '../../examples/shading-lab/scene.js'
import {rodProbe} from '../../examples/shading-lab/depth-scene.js'
import {identity,samples} from './fixture.mjs'

function illuminate(v,indices,direction){
  const theta=direction*Math.PI/180
  const incident=lights.map(([x,y,z,p])=>[x*Math.cos(theta)+z*Math.sin(theta),y,
    z*Math.cos(theta)-x*Math.sin(theta),p])
  const normals=new Float64Array(v.length)
  for(let i=0;i<indices.length;i+=3){
    const a=indices[i]*4,b=indices[i+1]*4,c=indices[i+2]*4
    for(let axis=0;axis<3;axis++){
      const j=(axis+1)%3,k=(axis+2)%3
      const n=(v[b+j]-v[a+j])*(v[c+k]-v[b+k])-(v[c+j]-v[b+j])*(v[b+k]-v[a+k])
      normals[a+axis]+=n;normals[b+axis]+=n;normals[c+axis]+=n
    }
  }
  for(let i=0;i<v.length;i+=4){
    const x=normals[i],y=normals[i+1],z=normals[i+2],length=Math.hypot(x,y,z)
    let gain=.47
    if(length)for(const [a,b,c,p] of incident)
      gain+=p*Math.max(0,a*x+b*y+c*z)/(length*Math.hypot(a,b,c))
    if(v[i+3]>=1)v[i+3]=Math.min(255,Math.max(1,gain*v[i+3]))
  }
}

function ribbon(r,vertices,view,offset){
  const {from,to,width,green}=probe(view,offset)
  const a=from.map(Math.fround),b=to.map(Math.fround)
  const dx=a[0]/a[2]-b[0]/b[2],dy=a[1]/a[2]-b[1]/b[2]
  const angle=Math.atan2(dy,dx)+Math.PI/2
  const point=([x,y,z],r)=>[x+r*Math.cos(angle),y+r*Math.sin(angle),z,green]
  const indices=vertices+64
  new Float32Array(r.memory.buffer,vertices,16).set([
    ...point(a,width/2),...point(a,-width/2),...point(b,-width/2),...point(b,width/2)])
  new Uint16Array(r.memory.buffer,indices,6).set([0,1,2,0,2,3])
  r.draw({vertices,count:4,indices,length:6},identity,lens)
}

// Separate horizontal capsule generator, without the production basis,
// template, clipping, pass or path queue. The two endpoints and the
// diameter come from the same scene descriptor as the public lab.
function referenceTube(r,vertices,view,offset){
  const {from,to,width,green}=rodProbe(view,offset)
  const [x,y,z]=from.map(Math.fround),end=Math.fround(to[0]),radius=Math.fround(width)/2
  const data=[x-radius,y,z,green],indices=[]
  for(const [i,deg] of [-60,-30,0,0,30,60].entries()){
    const lat=deg*Math.PI/180,rho=radius*Math.cos(lat)
    const at=(i<3?x:end)+radius*Math.sin(lat)
    for(let j=0;j<12;j++){
      const arc=j*Math.PI/6,a=1+12*i+j,b=1+12*i+(j+1)%12
      data.push(at,y+rho*Math.cos(arc),z+rho*Math.sin(arc),green)
      if(i===0)indices.push(0,b,a)
      if(i===5)indices.push(a,b,73)
      else indices.push(a,b,b+12,a,b+12,a+12)
    }
  }
  data.push(end+radius,y,z,green)
  const ix=vertices+4*data.length
  new Float32Array(r.memory.buffer,vertices,data.length).set(data)
  new Uint16Array(r.memory.buffer,ix,indices.length).set(indices)
  r.draw({vertices,count:data.length/4,indices:ix,length:indices.length},identity,lens)
}

export function reference({scene,room:{renderer:r,mesh}},camera,view,t,s,offset,{tube,direction=0}={}){
  r.begin(s)
  mesh.vertices=scene.pose(...motion(t))
  illuminate(new Float32Array(scene.memory.buffer,mesh.vertices,4*mesh.count),
    new Uint16Array(scene.memory.buffer,mesh.indices,mesh.length),direction)
  r.draw(mesh,horseView(camera,views[view]),lens)
  ribbon(r,mesh.vertices,view,offset)
  if(tube)referenceTube(r,mesh.vertices,view,offset)
  const {green,depth}=samples(r),w=480*s,h=352*s
  const directions=[[1,0],[0,1],[-1,0],[0,-1]]
  if(s===2)directions.push([2,0],[0,2],[-2,0],[0,-2])
  const sum=new Uint16Array(480*352),intensity=new Uint8Array(green.length)
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x
    if(!green[i])continue
    let value=green[i]
    for(const [u,v] of directions){
      if(x+u<0||x+u>=w||y+v<0||y+v>=h)continue
      const j=i+v*w+u
      if(!green[j]||depth[i]/depth[j]>1.025){value=245;break}
    }
    sum[Math.floor(y/s)*480+Math.floor(x/s)]+=value
    intensity[i]=value
  }
  const pixels=new Uint8Array(480*352*4)
  let lit=0
  for(let i=0;i<sum.length;i++)if(sum[i]){
    const g=Math.round(sum[i]/(s*s))
    pixels[i*4]=Math.round(g*64/255)
    pixels[i*4+1]=g
    pixels[i*4+2]=Math.round(g*94/255)
    pixels[i*4+3]=255
    lit++
  }
  return {lit,pixels,depth,intensity}
}
