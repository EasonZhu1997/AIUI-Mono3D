// Build-time only. R2 still uses its immutable mesh, poses and original
// angular sectors. Never use a visibility table to select a different yaw.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir,endianness} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

export function orbitSamples(mesh,clips,sectors,{clip,threads,subdivisions,zoom=.95}){
  if(zoom!==.95&&zoom!==1.025)throw RangeError('Invalid orbit scale')
  if(endianness()!=='LE')throw Error('Orbit sweep needs little-endian floats')
  const start=clip*150,count=clip===7?300:150
  const original=sectors.subarray(clip*16384,(clip+1)*16384)
  const dir=mkdtempSync(join(tmpdir(),'eye-orbit-'))
  let samples
  try{
    const bin=join(dir,'sweep'),input=join(dir,'input'),output=join(dir,'masks')
    const file=fileURLToPath(new URL('miss-box.cpp',import.meta.url))
    writeFileSync(input,Buffer.concat([mesh.subarray(16,16+869*28+6000),
      clips.subarray(start*648,(start+count)*648),original]))
    execFileSync(process.env.CXX||'clang++',['-std=c++17','-O3','-fno-fast-math','-ffp-contract=off',
      '-pthread','-DMISA_ORBIT_ROWS='+count,...(zoom===1.025?['-DMISA_ORBIT_ZOOM_1025']:[]),file,'-o',bin])
    execFileSync(bin,[input,output,String(subdivisions),String(threads)])
    samples=readFileSync(output)
    assert.equal(samples.length,32*count*128)
  }finally{rmSync(dir,{recursive:true,force:true})}
  return samples
}

export function orbitMasks(mesh,clips,sectors,{clip,threads,subdivisions}){
  const start=clip*150,count=clip===7?300:150
  const original=sectors.subarray(clip*16384,(clip+1)*16384)
  const samples=orbitSamples(mesh,clips,sectors,{clip,threads,subdivisions})
  // A source row never crosses a quarter. Unioning rows can only bring
  // back work. Every block remains a subset of the original R2 sector.
  return [4,8,32].map(groups=>{
    const table=Buffer.alloc(groups*4096)
    for(let k=0;k<32;k++)for(let row=0;row<count;row++){
      const base=Math.floor(row*4/count)*4096+k*128
      const dst=Math.floor(row*groups/count)*4096+k*128
      const src=(k*count+row)*128
      for(let j=0;j<128;j++){
        const bits=samples[src+j]
        assert.equal(bits&~original[base+j],0)
        table[dst+j]|=bits
      }
    }
    const info=Buffer.alloc(20)
    info.write('ORB1')
    info.writeInt32LE(start,4);info.writeInt32LE(count,8);info.writeInt32LE(groups,12)
    info.writeInt32LE(clip<4?76000+clip*16384:clip<7?170000+(clip-4)*16384:232000,16)
    // First gap follows the first segment of sectors.bin and ends at
    // vertex 0. The second follows the final sector and ends at depth.
    const parts=[[141536,info]]
    if(groups===32)parts.push([2818048,table])
    else{
      assert(141568+4096<=153600&&248384+table.length-4096<=280000)
      parts.push([141568,table.subarray(0,4096)],[248384,table.subarray(4096)])
    }
    return {groups,pages:groups===32?45:43,parts}
  })
}
