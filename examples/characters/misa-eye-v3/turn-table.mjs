// Each dictionary entry is the union of a set of pose rows over BOTH
// camera scales, computed independently for every one of the 32 sectors.
// The partition affects compression only. Adding rows can only retain work.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {model,clips} from './model.mjs'
import {orbitSamples} from './orbit-masks.mjs'

const hash=b=>createHash('sha256').update(b).digest('hex')
const read=name=>readFileSync(new URL(name,import.meta.url))
const sectors=read('sectors.bin')

// [first row, entry] pairs for each 32-face word. Join rows connected
// in either scale's partition. The final 19 words repeat their partition
// every 50 poses. All 150 poses still contribute to the resulting entries.
const buckets=[
  [0,0,38,1,54,2,75,0,81,3,90,0,113,1],
  [0,4],[0,5],[0,6,113,7,125,6],[0,8],[0,9],[0,10],
  [0,11,82,12,96,11,132,12,147,11],
  [0,13],[0,14],[0,15],[0,16],[0,17],
  [0,18,2,19,24,18,27,20,33,21,43,20,49,18],
  [0,22,28,23,30,24,46,23,48,22],
  [0,25,10,26,16,25,26,27,29,28,33,29,43,28,47,27],
  [0,30,26,31,31,32,45,31],
  [0,33,2,34,5,35,21,34,24,33,27,36,29,37,32,38,44,37,47,36,49,33],
  [0,39,1,40,5,41,21,40,25,39],
  [0,42,6,43,20,42],
  [0,44,3,45,6,46,20,45,23,44,32,47,44,44],
  [0,48,1,49,26,48],[0,50,4,51,22,50],
  [0,52,29,53,33,54,43,53,47,52],
  [0,55,3,56,23,55],
  [0,57,1,58,4,59,7,60,19,59,22,58,25,57],
  [0,61,5,62,8,63,18,62,21,61,26,64,30,65,34,66,42,65,46,64],
  [0,67,7,68,19,67],[0,69],[0,70,25,71],[0,72,4,73,22,72,32,74,44,72],[0,75]
]
function codes(){
  const map=Buffer.alloc(150*32)
  for(let i=0;i<150;i++)for(let g=0;g<32;g++){
    const b=buckets[g],r=g>=13?i%50:i
    let j=0
    while(j+2<b.length&&b[j+2]<=r)j+=2
    map[i*32+g]=b[j+1]
  }
  assert.equal(hash(map),'a031b0f3e63333517763bba350cde98e01e0b45bb57d907725263db36d8b1f41')
  return map
}

const offset=(row,k,g)=>(6*4+Math.floor(row*4/150))*4096+k*128+g*4
const eachWord=fn=>{
  for(let row=0;row<150;row++)for(let k=0;k<32;k++)for(let g=0;g<32;g++)
    fn(row,k,g,sectors.readUInt32LE(offset(row,k,g)))
}
function bitCount(x){
  let n=0
  while(x){n++;x&=x-1}
  return n
}
export function checkTurnTable(table=read('turn.bin')){
  assert.equal(hash(sectors),'87f6b88a32c5fc0815ac76402c1e34999488d484e5f245a4626113748444444b')
  assert.equal(table.length,4800+76*128)
  assert(table.subarray(0,4800).equals(codes()))
  assert.equal(hash(table),'d7b47b06a860b5e285ed665379d8f3496eaf6b02339ee18bbddd5d4c84359a76')
  let original=0,kept=0
  eachWord((row,k,g,upper)=>{
    const mask=table.readUInt32LE(4800+table[row*32+g]*128+4*k)
    original+=bitCount(upper)
    kept+=bitCount(upper&mask)
  })
  assert(kept>0&&kept<original)
  return {words:150*32*32,original,kept,bytes:table.length,sha256:hash(table)}
}

// Pinned interval unions for the exact same public mesh, poses and sectors.
// They contain no recorded frame, depth sample or timing information.
function archived(folder,hz){
  const b=readFileSync(join(folder,'f'+hz+'.table'))
  assert.equal(hash(b),hz===44?'d7b4cea9e82bfe19abab303807a4cc854b4cf568e9e836fe441dcd266d5e9a86':
    '8604ac1ce5312651c473af340c1a66265be60e2ee2fbdc916a7326ac657454cc')
  return (row,k,g)=>b.readUInt32LE(4800+b[row*32+g]*128+4*k)
}
function sweep(zoom,input=sectors){
  const b=orbitSamples(model(),clips(),input,{clip:6,threads:1,subdivisions:64,zoom})
  return (row,k,g)=>b.readUInt32LE((k*150+row)*128+4*g)
}
// Bounded independent audit for machines shared with other builds. Each
// chosen sector is swept over its complete continuous angle interval and
// every row of the corresponding motion quarter. No output masks are made.
function audit(table){
  const selected=[0,8,20,27],input=Buffer.alloc(sectors.length)
  for(let q=0;q<4;q++){
    const at=(6*4+q)*4096+128*selected[q]
    sectors.copy(input,at,at,at+128)
  }
  for(const zoom of [.95,1.025]){
    const word=sweep(zoom,input)
    let words=0,removed=0
    eachWord((row,k,g,upper)=>{
      if(k!==selected[Math.floor(row*4/150)])return
      const kept=upper&table.readUInt32LE(4800+table[row*32+g]*128+4*k)
      assert.equal(word(row,k,g)&~kept,0,'Missing face '+[row,k,g,zoom])
      removed+=bitCount(upper&~kept)
      words++
    })
    assert.equal(words,150*32)
    assert(removed>0)
    console.log({zoom,selected,words,removed})
  }
}
function generate(folder){
  assert.equal(hash(model()),'63efe1face829ba8483569f109062f494bfc7c684a4b4a44563995e074ae2037')
  assert.equal(hash(clips()),'46187d43ffdbf02ee7dac7df5899ac453da499c40eb63db083e2fa4694ff3852')
  const map=codes(),union=Buffer.alloc(76*128)
  const at=(row,k,g)=>map[row*32+g]*128+k*4
  for(const hz of [44,48]){
    const word=folder?archived(folder,hz):sweep(hz===44?1.025:.95)
    eachWord((row,k,g)=>{
      const p=at(row,k,g)
      union.writeUInt32LE((union.readUInt32LE(p)|word(row,k,g))>>>0,p)
    })
    eachWord((row,k,g,upper)=>{
      const required=word(row,k,g)&upper
      assert.equal(required&~union.readUInt32LE(at(row,k,g)),0)
    })
  }
  return Buffer.concat([map,union])
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const [mode,arg,...extra]=process.argv.slice(2)
  if(extra.length||mode==='--from'&&!arg||mode!=='--from'&&arg||!['--from','--sweep','--audit',undefined].includes(mode))
    throw Error('node turn-table.mjs [--from FOLDER | --sweep | --audit]')
  const table=mode==='--from'||mode==='--sweep'?generate(arg):read('turn.bin')
  console.log(checkTurnTable(table))
  assert(table.equals(read('turn.bin')))
  if(mode==='--audit')audit(table)
}
