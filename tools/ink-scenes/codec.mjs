// Build-time only. The generated page contains ordinary bundled modules,
// trusted Deflate data and a pinned inflater. No eval, loader or network.
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {deflateRawSync} from 'node:zlib'
import {deflateSync} from 'fflate'
import {minify} from 'terser'
// pairs.mjs also loads this adapter against the pinned older checkout.
// That bundle has the offline guard but predates the optional key pass.
import * as bundle from '../bundle.mjs'
const {checkOfflineScript,shareMemberKeys}=bundle

export const limit=128*1024
export const hash=b=>createHash('sha256').update(b).digest('hex')
export const read=path=>readFileSync(new URL('../../'+path,import.meta.url))
export const text=path=>read(path).toString().replaceAll('\r\n','\n')

export function change(source,key,replacement){
  if(source.split(key).length!==2)throw Error('Expected one page boundary '+key)
  return source.replace(key,()=>replacement)
}

function checksum(bytes){
  let h=2166136261
  for(const b of bytes)h=Math.imul(h^b,16777619)
  return h>>>0
}

// Two printable ASCII characters encode 13 bits. Excluding '<', double
// quotes and escape characters keeps both Ink and JS boundaries intact.
function alphabet(){
  let table=''
  for(let i=33;i<=126;i++)if(i!==34&&i!==60&&i!==92)table+=String.fromCharCode(i)
  return table
}
function encode(data){
  const chars=alphabet()
  let out='',bits=0,v=0
  function pair(n){out+=chars[n%91]+chars[Math.floor(n/91)]}
  for(const byte of data){
    v|=byte<<bits
    bits+=8
    if(bits>=13){pair(v&8191);bits-=13;v>>>=13}
  }
  if(bits)pair(v)
  return out
}
function decode(wire,length){
  const chars=alphabet(),map=new Int16Array(128).fill(-1)
  for(let i=0;i<chars.length;i++)map[chars.charCodeAt(i)]=i
  if(wire.length!==2*Math.ceil(length*8/13))throw Error('Ink wire length')
  const out=new Uint8Array(length)
  let pos=0,bits=0,v=0
  for(let i=0;i<wire.length;i+=2){
    const a=map[wire.charCodeAt(i)],b=map[wire.charCodeAt(i+1)],n=a+b*91
    if(!(a>=0&&b>=0&&n<=8191))throw Error('Ink encoding')
    v|=n<<bits
    bits+=13
    while(bits>=8&&pos<length){out[pos++]=v;v>>>=8;bits-=8}
  }
  if(v||pos!==length)throw Error('Ink padding')
  return out
}

// A byte permutation and a reversible difference against the previous
// source row improve compression. No float is parsed or rounded.
export function pack(bytes,row=bytes.length,group=row,mode=0,dense=false){
  if(!Number.isSafeInteger(row)||row<1||!Number.isSafeInteger(group)||group<1||!bytes.length||
    bytes.length%row||row%group||![0,1,2,3].includes(mode)||mode===3&&row%2)throw RangeError('Packing layout')
  const tag=checksum(bytes)
  if(mode===3){
    // Signed int16 second differences with zig-zag coding, modulo 2^16.
    const delta=Buffer.alloc(bytes.length)
    for(let i=0;i<bytes.length;i+=2){
      const at=p=>p<0?0:bytes.readUInt16LE(p)
      const n=(at(i)-2*at(i-row)+at(i-2*row))<<16>>16
      delta.writeUInt16LE((n<<1)^(n>>15),i)
    }
    bytes=delta
  }
  const encoded=new Uint8Array(bytes.length)
  let i=0
  for(let col=0;col<row;col+=group)for(let j=col;j<bytes.length;j+=row){
    for(let k=j;k<j+group;k++){
      const prior=bytes[k-row]??0
      encoded[i++]=mode===2?bytes[k]^prior:mode===1?bytes[k]-prior:bytes[k]
    }
  }
  // Both emit raw DEFLATE for the same pinned offline inflater. The B
  // debug page needs the larger compression table for its Jog track.
  const compressed=dense?deflateRawSync(encoded,{level:9,memLevel:9}):deflateSync(encoded,{level:9})
  return [encode(compressed),compressed.length,bytes.length,tag,row,group,mode]
}

export function unpack([wire,length,size,tag,row,group,mode],inflate){
  if(!Number.isSafeInteger(size)||size<1||size>4*1024*1024||!Number.isSafeInteger(row)||row<1||
    !Number.isSafeInteger(group)||group<1||size%row||row%group||![0,1,2,3].includes(mode)||mode===3&&row%2)
    throw Error('Ink layout')
  const compressed=decode(wire,length)
  const src=inflate(compressed,{out:new Uint8Array(size+1)})
  if(src.length!==size)throw Error('Ink length')
  let out=src
  if(mode||group!==row){
    out=new Uint8Array(size)
    let i=0
    for(let col=0;col<row;col+=group)for(let j=col;j<size;j+=row){
      for(let k=j;k<j+group;k++){
        const prior=out[k-row]??0
        out[k]=mode===2?src[i++]^prior:mode===1?src[i++]+prior:src[i++]
      }
    }
  }
  if(mode===3){
    const words=new Uint16Array(out.buffer),step=row/2
    for(let i=0;i<words.length;i++){
      const n=words[i]
      words[i]=((n>>>1)^-(n&1))+2*(words[i-step]??0)-(words[i-2*step]??0)
    }
  }
  if(checksum(out)!==tag)throw Error('Ink data')
  return out
}

// Keep fflate module-level names isolated from the app's module graph.
// Terser discards unused browser APIs. Include the original MIT notice.
const fflate=path=>text('tools/ink-scenes/node_modules/fflate/'+path)
function decoder(){
  if(JSON.parse(fflate('package.json')).version!=='0.8.2')throw Error('Expected fflate 0.8.2')
  const esm=fflate('esm/browser.js').replace(/^export \{.*$/gm,'').replace(/^export /gm,'')
  return 'const decodeInk=(()=>{\n'+esm+'\n'+
    alphabet.toString()+'\n'+decode.toString()+'\n'+checksum.toString()+'\n'+unpack.toString()+'\nreturn b=>unpack(b,inflateSync)})()\n'
}

function pageSize(page,name){
  const size=Buffer.byteLength(page)
  if(size>limit)throw RangeError(name+': '+size+' bytes exceeds 128 KiB ('+limit+')')
  return size
}

export function inspectPage(page,name){
  const size=pageSize(page,name)
  const def=page.match(/<script def>(.*?)<\/script>/s),setup=page.match(/<script setup>(.*?)<\/script>/s)
  if(!setup||!def||page.match(/<\/?script\b/gi)?.length!==4||/src="\/assets\//.test(page))
    throw Error('Invalid offline page '+name)
  JSON.parse(def[1])
  const tree=checkOfflineScript(setup[1],name,'module',['wx'])
  if(tree.body.filter(n=>n.type==='ExportDefaultDeclaration').length!==1)throw Error('Page export')
  return {size,sha256:hash(page)}
}

export async function compact(page,packed=true){
  const setup=page.match(/<script setup>(.*?)<\/script>/s)[1]
  const code=(packed?decoder():'')+setup
  checkOfflineScript(code,'debug input','module',['wx'])
  const result=await minify(code,{module:true,ecma:2020,compress:{passes:2},format:{comments:false,quote_style:2}})
  const rights=text('LICENSE')+(packed?'\n'+fflate('LICENSE'):'')
  const build=code=>change(page,setup,'\n/*\n'+rights+'*/\n'+code+'\n')
  let output=build(result.code)
  const overflow=Buffer.byteLength(output)-limit,goal=overflow+2048
  // Do not perturb smaller pages. Reuse only profitable keys, even when
  // the remaining savings cannot buy the entire 2 KiB margin.
  if(goal>0&&shareMemberKeys){
    const shorter=shareMemberKeys(result.code,Math.max(1,overflow),goal)
    checkOfflineScript(shorter,'debug output','module',['wx'])
    output=build(shorter)
  }
  pageSize(output,'debug output')
  return output
}
