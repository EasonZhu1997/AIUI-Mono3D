import assert from 'node:assert/strict'
import test from 'node:test'
import {defineStage} from '../lib/stage-data.js'
import {stageSurface} from '../lib/stage-surface.js'

const viewport={x:23,y:14,width:401,height:301}
function layer(x,y,width,height,z=0){
  return {asset:'original',clip:'jog',crop:{x,y,width,height},z,
    transform:{x:x+width/2+.25,y:y+height/2-.25}}
}

// Walk the destination independently, including opaque pixels followed by
// transparent holes. The 2x check compares every sample before resolve.
function reference(scene,inputs,s){
  const {width,height}=scene.viewport
  const pixels=new Uint32Array(width*height*s*s)
  for(const l of [...scene.layers].sort((a,b)=>a.z-b.z)){
    const {crop:r,anchor:a,transform:t}=l
    const bytes=inputs.get(l)
    const src=new Uint32Array(bytes.buffer,bytes.byteOffset,bytes.length/4)
    for(let y=s*r.y;y<s*(r.y+r.height);y++)for(let x=s*r.x;x<s*(r.x+r.width);x++){
      const u=Math.floor((x+.5-s*t.x)/t.scale+a.x*s*480)
      const v=Math.floor((y+.5-s*t.y)/t.scale+a.y*s*352)
      if(u<0||u>=480*s||v<0||v>=352*s)continue
      const c=src[v*480*s+u]
      if(c)pixels[y*s*width+x]=c
    }
  }
  return Buffer.from(pixels.buffer)
}

for(const s of [1,2])test('tiled crops replace stale samples, partial or overlapping maps keep the clear at '+s+'x',()=>{
  const left=layer(0,0,191,301,1),right=layer(191,0,210,301)
  for(const [fast,layers] of [
    [true,[left,right]],[true,[layer(0,0,401,129),layer(0,129,401,172)]],
    [false,[left,layer(190,0,210,301)]], // same total area, overlap and gap
    [false,[left,layer(192,0,209,301)]],
    [false,[left,{...right,transform:{x:460}}]],
    [false,[{...left,transform:{...left.transform,scale:.75}},right]],
    [false,[{...left,anchor:{x:.5,y:0}},right]]
  ]){
    const scene=defineStage({layers,viewport,ownsSurface:false})
    const inputs=new Map()
    let pixels,puts=0
    const ctx={
      createImageData:(w,h)=>({width:w,height:h,data:new Uint8ClampedArray(4*w*h).fill(51)}),
      putImageData(image,x,y){
        assert.deepEqual([x,y,image.width,image.height],[23,14,401,301])
        if(s===1)pixels=image.data
        puts++
      }
    }
    const resolve=s===2?src=>{pixels=src}:null
    const surface=stageSurface(ctx,scene,resolve,null,true)
    assert.equal(surface.begin===null,fast)
    if(fast){
      assert.equal(stageSurface(ctx,scene,resolve).begin===null,s===1)
      assert.equal(typeof stageSurface(ctx,scene,resolve,null,false).begin,'function')
      assert.throws(()=>stageSurface(ctx,scene,resolve,null,'yes'),/split copy/)
    }
    for(let frame=0;frame<3;frame++){
      surface.begin?.()
      for(const {layer,order,paint} of surface.plans){
        const count=480*352*s*s
        const src=new Uint32Array(count+1).subarray(1)
        for(let i=0;i<count;i++)if(frame===0||frame===1&&(i+order)%7)src[i]=0xff000000|(order+1)<<21|i
        const bytes=new Uint8ClampedArray(src.buffer,src.byteOffset,src.byteLength)
        inputs.set(layer,bytes)
        paint(bytes)
      }
      surface.put()
      assert(reference(scene,inputs,s).equals(Buffer.from(pixels.buffer,pixels.byteOffset,pixels.byteLength)))
    }
    assert.equal(puts,3)
    assert.throws(()=>surface.plans[0].paint(new Uint8Array(0)),/scale/)
  }
})
