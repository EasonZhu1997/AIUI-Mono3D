// Only these fixed diagnostics cross the CLI boundary. Never echo arbitrary
// server messages, arguments, model metadata, transport errors or file paths.
import {openSync,fstatSync,readSync,closeSync,constants,realpathSync} from 'node:fs'
import {basename,dirname,join} from 'node:path'

export class Problem extends Error {}
export function check(ok,message){
  if(!ok)throw new Problem(message)
}
export const budgets={prop:300,character:750,coach:1200}
export const maxGLB=64*1024*1024
export function integer(value,min,max,name){
  check(/^\d+$/.test(value)&&Number(value)>=min&&Number(value)<=max,
    'Expected '+name+' in '+min+'..'+max)
  return Number(value)
}
// Resolve the existing parent using filesystem semantics, before join()
// can collapse a symlink followed by "..". Keep the final name exclusive.
export function localPath(path){
  const name=basename(path)
  check(name&&name!=='.'&&name!=='..','Expected a local file or directory name')
  return join(realpathSync.native(dirname(path)),name)
}
export function readLocal(file,limit=maxGLB){
  let fd
  try{
    fd=openSync(file,constants.O_RDONLY|constants.O_NONBLOCK|constants.O_NOFOLLOW)
    const stat=fstatSync(fd),size=stat.size
    check(stat.isFile()&&size>0&&size<=limit,'Expected a nonempty regular file within the byte limit')
    const bytes=Buffer.alloc(size)
    for(let pos=0;pos<size;){
      const n=readSync(fd,bytes,pos,size-pos,pos)
      check(n,'Truncated input file')
      pos+=n
    }
    return bytes
  }catch(e){
    if(e instanceof Problem)throw e
    throw new Problem('Cannot read local file')
  }finally{
    if(fd!==undefined)closeSync(fd)
  }
}
