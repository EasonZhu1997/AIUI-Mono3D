// The standalone MoonBit Wasm backend emits allocator metadata even for
// this allocation-free renderer. Its active data segment overwrites an
// existing scene in env.memory. Omit only that exact compiler artefact.
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';

const read=new URL('../moon/_build/wasm/release/build/mono3d.wasm',import.meta.url);
const src=readFileSync(read);
assert(WebAssembly.validate(src),'invalid MoonBit build');
const parts=[src.subarray(0,8)];
// One active segment at offset 10000, containing the 24-byte allocator header.
const allocator=Buffer.from('01004190ce000b180000000000000000e0ffffff000000000000000000000000','hex');
for(let cursor=8;cursor<src.length;){
  const start=cursor, id=src[cursor++];
  let length=0, shift=0;
  do{
    length+=(src[cursor]&127)*2**shift;
    shift+=7;
  }while(src[cursor++]&128);
  const payload=src.subarray(cursor,cursor+length);
  cursor+=length;
  // Fail closed on compiler changes. Never remove application constants
  // or a startup routine. A build without data sections needs no edits.
  if(id===8)throw Error('unexpected Wasm start function');
  if(id===11)assert(payload.equals(allocator),'review new Wasm data before packaging');
  else if(id===12)assert(payload.length===1&&payload[0]===1,'unexpected data count');
  else parts.push(src.subarray(start,cursor));
}
const bytes=Buffer.concat(parts);
assert(WebAssembly.validate(bytes),'invalid kernel after packaging');
writeFileSync(new URL('../assets/mono3d.wasm',import.meta.url),bytes);
console.log('Mono3D kernel:',bytes.length,'bytes');
