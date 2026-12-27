import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {buildAssets} from '../../../tools/assets.mjs'
import {misaSlots,characterTag} from '../../../lib/character.js'
import {product,transform} from '../../../lib/matrix.js'
import {packCharacter,packMotions,digest} from '../../../tools/character.mjs'
import {groups as stock,clips} from '../misa-eye-v3/model.mjs'
import {groups as silk} from '../misa-taichi/source.mjs'

const read=file=>readFileSync(new URL(file,import.meta.url))
const {sin,cos,PI}=Math
// Author a separate training glove from ellipsoids around each palm.
// No part of the optional local model is required by the public build.
function pad(slot,tone,x,y,z,a,b,c){
  const values=[],indices=[]
  for(let i=0;i<=4;i++){
    const theta=i*PI/4
    for(let j=0;j<8;j++){
      const phi=j*PI/4,u=sin(theta)*cos(phi),v=cos(theta),w=sin(theta)*sin(phi)
      const len=Math.hypot(u/a,v/b,w/c)
      values.push(...[(x+a*u)*16000,u/a/len*16384,(y+b*v)*16000,v/b/len*16384,
        (z+c*w)*16000,w/c/len*16384].map(Math.round))
      const k=i*8+j,next=i*8+(j+1)%8
      if(i&&i<4)indices.push(k,next,k+8)
      if(i<3)indices.push(next,next+8,k+8)
    }
  }
  return [slot,tone,values,indices]
}
function gloves(){
  const groups=stock.filter(([s])=>s<3||s>=8&&s<=9||s>=15&&s<=25)
  for(const [slot,side] of [[7,1],[14,-1]])groups.push(
    pad(slot,36,0,.006,0,.096,.081,.092),
    pad(slot,183,0,-.116,0,.114,.135,.119),
    pad(slot,108,.083*side,-.108,.046,.062,.073,.06))
  return groups
}
function compact(data,i){
  const m=Array.from({length:28},()=>transform())
  misaSlots.forEach((slot,j)=>{
    for(let k=0;k<12;k++)m[slot][k]=data.readInt16LE(648*i+24*j+k*2)/(k%4===3?10000:30000)
  })
  return m
}
function clip(id,fps,count,sample){
  const bytes=Buffer.alloc(1344*count)
  for(let i=0;i<count;i++)sample(i).flat().forEach((v,k)=>bytes.writeFloatLE(v,1344*i+4*k))
  return {id,fps,bytes}
}

// A symmetric stance from the public March animation. Use forward kinematics
// for knees, elbows, palms and fingers. Only the hips translate during flight.
function exercise(start,t,boxing){
  const m=start.map(row=>row.slice())
  const phase=t*2*PI
  const beat=boxing?sin(phase):0
  const jump=boxing?0:Math.max(0,1-(Math.min(t,1-t)/.304)**2)*.109
  const bend=boxing?.37+.035*cos(phase*2):.12+.32*(1-cos(phase))*.5
  const y=.116+.744*cos(bend)+jump
  const turn=.48*beat,hips=transform(0,y-.831,0,0,turn*.28)
  const torso=transform(0,y-.831,0,0,turn)
  m[25]=product(hips,m[25])
  for(const slot of [0,1,2,18])m[slot]=product(torso,m[slot])
  for(let i=0;i<2;i++){
    const side=i?1:-1,k=21+i*3,upper=9+i*7
    const hit=Math.max(0,-beat*side)**3
    const angle=boxing?-.88-hit*.85:-.36-.11*cos(phase)
    const elbow=boxing?-2.67+hit*.96:-1.15+.23*sin(phase)
    const point=(matrix,angle,spread,offset)=>{
      const p=product(matrix,transform(0,-offset,0))
      return transform(p[3],p[7],p[11],angle,turn,spread)
    }
    const a=product(torso,transform(.228*side,1.25,.012,angle,0,(boxing?.13:.4)*side))
    m[upper]=a
    m[upper-1]=point(a,elbow,side*(boxing?.34:.39),.26)
    const palm=point(m[upper-1],elbow,side*(boxing?.24:.31),.225)
    m[upper-2]=palm
    for(let j=0;j<4;j++){
      const d=1.5-j
      m[upper-6+j]=product(palm,transform(-.009*side,-.103+Math.abs(d)*.006,d*.034,0,0,-1.18*side))
    }
    m[26+i]=product(palm,transform(-.028*side,-.036,.046,-.9,0,-.83*side))
    const leg=boxing?side*.16:0
    m[k]=transform(.113*side,y,0,-bend+leg,0,side*(boxing?.14:.04))
    const knee=product(m[k],transform(0,-.374))
    m[k-1]=transform(knee[3],knee[7],knee[11],bend+leg,0,side*.012)
    const foot=product(m[k-1],transform(0,-.37))
    m[k-2]=transform(foot[3],.116+jump,foot[11],0,side*.09)
  }
  return m
}

function localBoxing(dir){
  const get=file=>readFileSync(join(dir,file))
  const info=JSON.parse(get('boxing.meta.json'))
  const mesh=get('boxing.json'),bytes=get('boxing.f32')
  if(info.rig!=='misa28'||info.frames*1344!==bytes.length||
     digest(mesh)!==info.meshSha256||digest(bytes)!==info.trackSha256)
    throw Error('Local character or motion digest')
  return {groups:JSON.parse(mesh),clip:{id:'boxing',fps:info.fps,bytes}}
}

export function gymAssets(dir,scale=1,packActor=packCharacter){
  const local=dir?localBoxing(dir):null
  const data=clips(),start=compact(data,150)
  const cast=[packActor('original',stock,{scale}),packActor('songfeng',silk,{scale}),
    packActor('boxing',local?.groups??gloves(),{scale})]
  const exercises=[
    local?.clip??clip('boxing',48,72,i=>exercise(start,i/72,true)),
    clip('jog',60,150,i=>compact(data,900+i)),
    clip('rope',60,30,i=>exercise(start,i/30,false))
  ]
  const version=JSON.parse(read('../../../package.json')).version
  const pack=buildAssets({version,assets:Object.fromEntries(exercises.map(t=>[t.id,t.bytes]))})
  const motion=packMotions(exercises)
  const files={taichi:read('../misa-taichi/taichi.wasm'),motion:motion.bytes}
  for(const {descriptor,bytes} of cast)files[descriptor.id]=bytes
  const meta={version,manifest:pack.manifest,scale,local:!!local,cast:cast.map(record=>record.descriptor),
    tracks:[{id:'taichi',frames:9450,fps:30},...motion.records],
    files:Object.fromEntries(Object.entries(files).map(([key,b])=>[key,{bytes:b.length,tag:characterTag(b),sha256:digest(b)}]))}
  return {files,meta,pack}
}
