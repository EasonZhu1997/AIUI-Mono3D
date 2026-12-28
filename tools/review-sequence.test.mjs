// Exhaustive bounded oracle for bakeSequence. Deliberately independent of
// the monotone queue, the provisional spool and the encoder's gap formula.
import assert from 'node:assert/strict'
import test from 'node:test'
import {bakeSequence,SequencePlayer} from '../lib/sequence.js'

const table=16+256*4
function audit(frames,width,limit){
  const n=frames.length,height=frames[0].byteLength/4/width
  const pictures=frames.map(b=>new Uint32Array(b.buffer,b.byteOffset,b.byteLength/4))
  function size(prev,pixels){
    let words=0,gap=0
    for(let i=0;i<pixels.length;i++){
      if(pixels[i]===(prev?.[i]??0)){gap++;continue}
      // A long skip consumes up to 256 groups of 255, without a write.
      while(gap>=255){words++;gap-=255*256}
      words++;gap=0
    }
    return words
  }
  const key=pictures.map(frame=>size(null,frame))
  const delta=pictures.map((frame,i)=>size(pictures[(i+n-1)%n],frame))
  let best=Infinity,winner=0,ties=0
  // The first differing predecessor examined backwards should be the
  // earlier one. Among tied costs this is the smaller numeric bit mask.
  for(let mask=1;mask<1<<n;mask+=2){
    let last=0,words=delta[0],legal=true
    for(let i=0;i<n;i++){
      if(mask>>i&1){
        if(i-last>limit)legal=false
        last=i
        words+=key[i]
      }else words+=delta[i]
    }
    if(!legal||n-last>limit)continue
    if(words<best){best=words;winner=mask;ties=1}
    else if(words===best)ties++
  }
  const fixed=table+4*(n+2)
  const bytes=bakeSequence({width,height,count:n,keyInterval:'auto',maxKeyInterval:limit,
    draw:i=>frames[i],maxBytes:fixed+best*2})
  assert.equal(bytes.byteLength,fixed+best*2)
  const player=new SequencePlayer(bytes)
  const header=new Uint16Array(bytes.buffer,0,8)
  let spacing=1
  while(spacing<n&&!(winner>>spacing&1))spacing++
  const regular=pictures.every((_,i)=>((winner>>i)&1)===+(i%spacing===0))
  assert.equal(header[1],regular?0x3153:0x3253)
  assert.equal(header[6],regular?spacing:limit)
  let last=0
  for(let i=0;i<n;i++){
    if(winner>>i&1)last=i
    assert.equal(player.keyAt(i),last)
    assert.equal(player.offsets[i+1]-player.offsets[i],last===i?key[i]:delta[i])
  }
  assert.equal(player.offsets[n+1]-player.offsets[n],delta[0])
  // A backwards jump, the wrap transition, then a deterministic permutation.
  for(let j=0;j<n+3;j++){
    const i=j===0?n-1:j===1?0:j===2?n-1:(j*3)%n
    assert(Buffer.from(player.seek(i)).equals(frames[i]))
  }
  return {regular,ties,bytes}
}

test('all five-frame binary two-pixel masks and legal partitions agree on bytes, ties, keys and seeks',()=>{
  const choices=Array.from({length:4},(_,i)=>new Uint8Array(Uint32Array.of(i&1,(i>>1)&1).buffer))
  let legacy=0,irregular=0,tied=0,example
  for(let code=0;code<1024;code++){
    const frames=Array.from({length:5},(_,i)=>choices[(code>>(i*2))&3])
    for(let bound=1;bound<=5;bound++){
      const {regular,ties,bytes}=audit(frames,2,bound)
      if(regular)legacy++
      else{irregular++;example??=bytes}
      if(ties>1)tied++
    }
  }
  assert(legacy>0&&irregular>0&&tied>0)
  assert.equal(legacy+irregular,5120)
  const broken=example.slice()
  const offsets=new Uint32Array(broken.buffer,table,7)
  offsets[0]=0
  assert.throws(()=>new SequencePlayer(broken),/key spacing/)
  const reordered=example.slice()
  new Uint32Array(reordered.buffer,table,7)[1]|=0x7fffffff
  assert.throws(()=>new SequencePlayer(reordered),/frame order/)
})

test('word counts cover short and extended skips on both sides of 255, 65280 and 130560 pixels',()=>{
  for(const gap of [254,255,256,65279,65280,65281,65534,65535,130559,130560,130561]){
    const bytes=new Uint8Array(480*273*4)
    bytes[4*gap]=1
    const blank=new Uint8Array(bytes.length)
    const {bytes:clip}=audit([bytes,bytes,blank,bytes,blank],480,3)
    const {ops,offsets}=new SequencePlayer(clip)
    let at=0
    for(const op of ops.subarray(0,offsets[1])){
      if(op>=0xff00)at+=255*((op&255)+1)
      else at+=op>>>8
    }
    assert.equal(at,gap)
  }
})
