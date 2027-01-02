// Offline 0.95x Jog and Easy masks. The only geometric decision is the
// continuous-angle proof in miss-box.cpp. Compression can only add faces.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {model,clips} from './model.mjs'
import {orbitSamples} from './orbit-masks.mjs'

const read=name=>readFileSync(new URL(name,import.meta.url))
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const groups=32,codes=450*groups,jogSlots=220,easySlots=94
const easyStart=codes+128*jogSlots

// Each mask contains the same source word in all 32 yaw sectors.
// Split the bucket that restored the most bits using two distant masks.
// Distances decide only which rows share a word, never its contents.
function distance(a,b){
  let n=0
  for(let k=0;k<32;k++){
    let x=a[k]^b[k]
    while(x){n++;x&=x-1}
  }
  return n
}
function bucket(items){
  const union=new Uint32Array(32)
  for(const {mask} of items)for(let k=0;k<32;k++)union[k]|=mask[k]
  const waste=items.reduce((n,x)=>n+distance(union,x.mask),0)
  return {items,union,waste}
}
function farthest(items,seed){
  let best=seed,d=-1
  for(const {mask} of items){
    const n=distance(seed,mask)
    if(n>d){d=n;best=mask}
  }
  return best
}
function split({items,union}){
  const a=farthest(items,union),b=farthest(items,a),left=[],right=[]
  for(const item of items)
    (distance(a,item.mask)<=distance(b,item.mask)?left:right).push(item)
  assert(left.length&&right.length)
  return [bucket(left),bucket(right)]
}

// Each action has its own dictionary. Jog changes more rapidly and
// benefits from the larger gap between the color plane and the tracks.
function partition(src,slots){
  const count=src.length/4096,bins=[]
  for(let g=0;g<groups;g++){
    const items=[]
    for(let r=0;r<count;r++){
      const mask=new Uint32Array(32)
      for(let k=0;k<32;k++)mask[k]=src.readUInt32LE((k*count+r)*128+4*g)
      items.push({code:r*groups+g,mask})
    }
    bins.push(bucket(items))
  }
  while(bins.length<slots){
    let next=0
    for(let i=1;i<bins.length;i++)if(bins[i].waste>bins[next].waste)next=i
    if(!bins[next].waste)break
    bins.splice(next,1,...split(bins[next]))
  }
  const index=Buffer.alloc(count*groups),words=Buffer.alloc(128*slots)
  for(const [id,{items,union}] of bins.entries()){
    for(const item of items)index[item.code]=id
    for(let k=0;k<32;k++)words.writeUInt32LE(union[k],128*id+4*k)
  }
  return {index,words}
}

export function packOcclusion(jog,easy){
  assert.equal(jog.length,150*4096)
  assert.equal(easy.length,300*4096)
  const a=partition(jog,jogSlots),b=partition(easy,easySlots)
  return Buffer.concat([a.index,b.index,a.words,b.words])
}

// Repeat the kernel lookup for every word, independently of the partition.
export function verifyOcclusion(jog,easy,table){
  assert.equal(table.length,easyStart+easySlots*128)
  const sectors=read('sectors.bin')
  let words=0
  for(const [clip,src] of [[6,jog],[7,easy]]){
    const count=clip===6?150:300,slots=clip===6?jogSlots:easySlots
    const base=clip===6?codes:easyStart
    assert.equal(src.length,count*4096)
    for(let k=0;k<32;k++)for(let r=0;r<count;r++){
      const quarter=clip*4+Math.floor(4*r/count)
      const row=clip*150+r-900
      for(let g=0;g<groups;g++){
        const id=table[row*groups+g]
        assert(id<slots)
        const required=src.readUInt32LE((k*count+r)*128+4*g)
        const upper=sectors.readUInt32LE((quarter*32+k)*128+4*g)
        const mask=table.readUInt32LE(base+128*id+4*k)
        assert.equal(required&~upper,0)
        assert.equal(required&~mask,0)
        words++
      }
    }
  }
  return {words,bytes:table.length,sha256:hash(table)}
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const mesh=model(),tracks=clips(),sectors=read('sectors.bin')
  assert.equal(hash(mesh),'63efe1face829ba8483569f109062f494bfc7c684a4b4a44563995e074ae2037')
  assert.equal(hash(tracks),'46187d43ffdbf02ee7dac7df5899ac453da499c40eb63db083e2fa4694ff3852')
  assert.equal(hash(sectors),'87f6b88a32c5fc0815ac76402c1e34999488d484e5f245a4626113748444444b')
  const [jog,easy]=[6,7].map(clip=>
    orbitSamples(mesh,tracks,sectors,{clip,threads:2,subdivisions:256,zoom:.95}))
  const table=packOcclusion(jog,easy)
  console.log(verifyOcclusion(jog,easy,table))
  assert(table.equals(read('occlusion.bin')))
}
