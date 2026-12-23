import {readFileSync,writeFileSync} from 'node:fs'
import {deflateSync,crc32} from 'node:zlib'
import {Misa360} from './misa.js'
const read=f=>readFileSync(new URL(f,import.meta.url))
const eye=process.argv[2]==='--eye-v3'
const wasm=read(eye?'../misa-eye-v3/misa-eye-v3.wasm':'misa360.wasm')
export function offline(){
  return read('viewer.html.in').toString().replace('__VERSION__',JSON.parse(read('../../../package.json')).version).replace('/* LICENSE */',()=> '/*\n'+read('../../../LICENSE')+'*/')
    .replace('__EXTRA_CSS__',eye?`
h1,h1 span{letter-spacing:-.035em}
.metrics{gap:8px 14px;flex-wrap:wrap}
.metrics span{white-space:nowrap}
@media(max-width:810px){footer span{display:block}}
`:'')
    .replace('__TITLE__',eye?'Misa eye-v3':'Misa 360')
    .replace('__EDITION__',eye?'OPTIONAL':'360°')
    .replace('__VARIANT__',eye?'eye-v3':'360°')
    .replace('__DETAIL__',eye?'<span><b>869</b> 顶点</span>':'')
    .replace('__VERTS__',eye?'<span><b>869</b> verts</span>':'')
    .replace('__MODULE__',()=> read('misa.js').toString().replace(/^export /gm,''))
    .replace('__BYTES__',()=>wasm.toString('base64'))
}
// Render eight separate cameras directly at the dimensions of the contact sheet.
function sheet(){
  const w=264,h=336,W=w*4,H=h*2
  const camera=new Misa360(new WebAssembly.Instance(new WebAssembly.Module(wasm),{}).exports,w,h)
  const rows=Buffer.alloc((3*W+1)*H)
  const views=[[0,0,0],[0,65,0],[0,115,0],[0,180,0],[54,331,0],[501,45,0],[851,314,43],[935,202,-42]]
  for(const [i,[frame,yaw,pitch]] of views.entries()){
    const pix=camera.frame(Math.floor(frame/150),frame%150/60,yaw*Math.PI/180,pitch*Math.PI/180,1.055)
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const o=(y+Math.floor(i/4)*h)*(3*W+1)+1+(x+i%4*w)*3,k=4*(y*w+x)
      const shade=1-((x/w-.5)**2+(y/h-.43)**2)*1.74
      const ring=Math.hypot((x-w*.5)/69,(y-h*.878)/9)
      const highlight=Math.abs(ring-1)<.043&&i<6?28:0
      if(pix[k+3]){
        rows[o]=pix[k];rows[o+1]=pix[k+1];rows[o+2]=pix[k+2]
      }else if(x>0&&y>0){
        rows[o]=6+13*shade;rows[o+1]=16+32*shade+highlight;rows[o+2]=13+24*shade+highlight/2
      }
    }
  }
  const word=n=>{const d=Buffer.alloc(4);d.writeUInt32BE(n);return d}
  const chunk=(k,b)=>{const data=Buffer.concat([Buffer.from(k),b]);return Buffer.concat([word(b.length),data,word(crc32(data))])}
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),
    chunk('IHDR',Buffer.concat([word(W),word(H),Buffer.from([8,2,0,0,0])])),
    chunk('IDAT',deflateSync(rows,{level:0})),chunk('IEND',Buffer.alloc(0))])
}
if(process.argv[2]==='--sheet'){
  writeFileSync(new URL('Misa.png',import.meta.url),sheet())
}else{
  const path=eye?(process.argv[3]||'Misa-eye-v3.html'):(process.argv[2]||'Misa-360.html')
  writeFileSync(path,offline(),{flag:'wx'})
  console.log(path)
}
