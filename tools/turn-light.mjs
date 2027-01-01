import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {crc32,deflateSync} from 'node:zlib'
import {buildTurn} from '../examples/characters/misa-eye-v3/turn-build.mjs'

const [out,...extra]=process.argv.slice(2)
if(!out?.trim()||extra.length)throw Error('node tools/turn-light.mjs NEW_DIRECTORY')
const list=[]
for(const options of [{},{shortSpans:true,spanLight:true}]){
  const {bytes}=await buildTurn('r2',{half:true,...options})
  const w=new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  w.init()
  assert.equal(w.memory.buffer.byteLength,43*65536)
  list.push(w)
}
mkdirSync(out)
function chunk(type,data){
  const bytes=Buffer.alloc(12+data.length)
  bytes.writeUInt32BE(data.length)
  bytes.write(type,4)
  data.copy(bytes,8)
  bytes.writeUInt32BE(crc32(bytes.subarray(4,-4)),bytes.length-4)
  return bytes
}
// Preserve the two native 192 × 352 bands. The third panel visualizes
// absolute green-channel error in orange. No resampling or smoothing.
function png(a,b){
  const pitch=192+16,width=pitch*2+192,h=352,stride=width*3+1
  const format=Buffer.alloc(13),scan=Buffer.alloc(stride*h)
  format.writeUInt32BE(width);format.writeUInt32BE(h,4)
  format[8]=8;format[9]=2
  for(let y=0;y<h;y++){
    let k=y*stride+1
    for(let x=0;x<192;x++,k+=3){
      const i=4*(y*192+x)
      assert.equal(a[i+3],b[i+3])
      const delta=Math.abs(a[i+1]-b[i+1])
      for(let j=0;j<3;j++){
        scan[k+j]=a[i+j]
        scan[k+pitch*3+j]=b[i+j]
        scan[k+pitch*6+j]=Math.min(255,[5,3,1][j]*delta)
      }
    }
    for(let x of [199,407])scan.writeUIntBE(0x254342,1+y*stride+x*3,3)
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',format),chunk('IDAT',deflateSync(scan)),chunk('IEND',Buffer.alloc(0))])
}
let body=''
for(const [angle,label] of [[0,'正面'],[45,'45°'],[90,'侧面']]){
  const y=angle*Math.PI/180
  const [a,b]=list.map(w=>{
    assert.equal(w.turn(928,Math.cos(y),Math.sin(y),1,0,.95),2540000)
    return Buffer.from(w.memory.buffer,2540000,270336)
  })
  assert(Buffer.from(list[0].memory.buffer,280000,675840).equals(Buffer.from(list[1].memory.buffer,280000,675840)))
  const name='turn-'+angle+'.png'
  writeFileSync(join(out,name),png(a,b),{flag:'wx'})
  body+='<section><h2>'+label+'</h2><div><span>精确半行</span><span>跨度中点亮度</span><span>亮度绝对差</span></div>'+
    '<img width="608" height="352" alt="'+label+'亮度对照" src="'+name+'"></section>'
}
writeFileSync(join(out,'index.html'),`<!doctype html>
<html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>半行转向亮度对照</title>
<style>
body{max-width:920px;margin:36px auto;padding:0 16px;background:#0a1213;color:#def3ee;font:16px/1.5 system-ui}
h1{font-size:26px}h2{font-size:19px}p{color:#afc8c1}
section{margin:24px auto;padding:10px 16px 16px;background:black}
div{display:flex;justify-content:space-around;font-size:clamp(11px,3vw,16px)}
span:last-child{color:#ffbe71}img{display:block;width:100%;height:auto;image-rendering:pixelated}
</style>
<h1>半行转向亮度对照</h1>
<p>Jog 第 928 行 · 0.95 倍 · 192 × 352 上传区。两幅绿色画面使用同一姿态。右栏用橙色标出亮度绝对差，红通道放大 5 倍，最高为 255。</p>
${body}</html>`,{flag:'wx'})
