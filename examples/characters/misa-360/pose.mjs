import {product,transform} from '../../../lib/matrix.js'
// The old matrix stream contains small blends of rotations. Strip shear
// before both exports. Only eye height carries an intentional scale (blink).
function rigid(m,eye){
  const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
  const normalized=a=>a.map(x=>x/Math.hypot(...a))
  const height=eye?Math.hypot(m[1],m[5],m[9]):1
  let columns=[0,1,2].map(k=>normalized([m[k],m[k+4],m[k+8]]))
  for(let i=0;i<2;i++){
    columns=columns.map((v,j)=>{
      const n=cross(columns[(j+1)%3],columns[(j+2)%3])
      return normalized(v.map((x,k)=>x+n[k]))
    })
  }
  columns.forEach((c,j)=>c.forEach((x,k)=>m[4*k+j]=x*(j===1?height:1)))
}
export function pose(data,index){
  const a=new DataView(data.buffer,data.byteOffset+628*index,628)
  const m=Array.from({length:27},()=>new Array(12))
  for(let j=0;j<26;j++)for(let k=0;k<12;k++)
    m[j][k]=a.getInt16((j*12+k)*2,true)/(k%4===3?10000:30000)
  for(let j=0;j<26;j++)if(j!==17)rigid(m[j],j<2)
  for(let i=0;i<2;i++){
    const hand=m[7+i*7],finger=m[3+i*7],s=i?-1:1
    const angle=Math.acos(Math.max(-1,Math.min(1,hand[1]*finger[1]+hand[5]*finger[5]+hand[9]*finger[9])))
    m[i?26:17]=product(hand,transform(.028*s,-.036,.046,-.97+.20*angle,0,s*(.48+.45*angle)))
  }
  return m.flat()
}
