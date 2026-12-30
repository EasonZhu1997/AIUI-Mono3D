// Review finding (aa74460): a write that is re-entered from inside the host's putImageData must
// not leave the nested write's row range as the only thing the next write erases.
import test from 'node:test'
import assert from 'node:assert/strict'
import {scanout} from '../examples/scanout.js'
import {pixelBytes} from '../lib/mono3d.js'
import {plane} from './playback-fixtures.mjs'

const picture=y=>{const a=new Uint8Array(pixelBytes);a[y*1920+1]=255;return a}

test('re-entrant write: the next write replaces the whole frame, no stale row survives',()=>{
  const ctx=plane(),put=ctx.putImageData
  const s=scanout(ctx,{exclusive:true,retained:true})
  const draw=y=>s.write(picture(y),false,{top:y,bottom:y+1})
  assert.equal(draw(24),true)
  let nested
  ctx.putImageData=(image,x,y)=>{ctx.putImageData=put;nested=draw(312);put.call(ctx,image,x,y)}
  assert.equal(draw(33),false,'the outer write reports that it was superseded')
  assert.equal(nested,true)
  assert.equal(draw(310),true)
  assert(Buffer.from(ctx.bytes.buffer).equals(Buffer.from(picture(310))),'rows from the outer write must be gone')
})
