// Opt-in host benchmark. See examples/characters/misa-eye-v3/TURN.md.
// Only run on trusted full R2 builds. No device or playback scheduling here.
import assert from 'node:assert/strict'
import {execFileSync,spawn} from 'node:child_process'
import {createHash} from 'node:crypto'
import {once} from 'node:events'
import {existsSync,mkdirSync,mkdtempSync,readFileSync,renameSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {pipeline} from 'node:stream/promises'
import {fileURLToPath} from 'node:url'
import {parseArgs} from 'node:util'

const revision='0cd38327f0c721e75172f4f1eeb55854dc0517af'
const root=fileURLToPath(new URL('../.gym-local/turn-interp/',import.meta.url))
const harness=fileURLToPath(new URL('turn-interp.c',import.meta.url))
const hash=b=>createHash('sha256').update(b).digest('hex')
const emit=x=>console.log(JSON.stringify(x))
function command(cmd,args){
  try{return execFileSync(cmd,args,{encoding:'utf8',stdio:['ignore','pipe','inherit']}).trim()}
  catch(e){
    const hint=cmd==='git'?'Check Git and network access on first use. ':
      cmd==='cc'?'Install a C compiler with POSIX thread CPU clocks. ':''
    throw Error(hint+e.message)
  }
}

function runner(ops){
  mkdirSync(root,{recursive:true})
  const repo=join(root,revision),tmp=mkdtempSync(join(root,'build-'))
  try{
    if(!existsSync(repo)){
      const clone=join(tmp,'wasm3')
      command('git',['clone','-q','--depth=1','--branch','v0.9.0','--no-checkout',
        'https://github.com/wasm3/wasm3.git',clone])
      assert.equal(command('git',['-C',clone,'rev-parse','HEAD']),revision,'unexpected wasm3 tag')
      renameSync(clone,repo)
    }
    const git=(...args)=>command('git',['-C',repo,...args])
    assert.equal(git('rev-parse','HEAD'),revision,'wrong wasm3 revision')
    const key=hash([revision,hash(readFileSync(harness)),ops,process.arch,command('cc',['--version'])].join('/'))
    const exe=join(root,'bench-'+key)
    if(!existsSync(exe)){
      // Materialize only the pinned tree, ignoring any local worktree edits.
      git('read-tree',revision)
      git('checkout-index','--all','--prefix='+tmp+'/')
      const src=join(tmp,'source')
      const files=git('ls-tree','--name-only',revision+':source').split('\n')
        .filter(f=>/^m3_\w+\.c$/.test(f)).map(f=>join(src,f))
      command('cc',['-O3','-I',src,...(ops?['-Dd_m3EnableOpProfiling=1']:[]),
        harness,...files,'-lm','-o',join(tmp,'bench')])
      renameSync(join(tmp,'bench'),exe)
    }
    return exe
  }finally{rmSync(tmp,{recursive:true,force:true})}
}

const {values,positionals}=parseArgs({allowPositionals:true,options:{
  rounds:{type:'string',default:'3'},jog:{type:'boolean'},ops:{type:'boolean'},v8:{type:'boolean'}
}})
const rounds=Number(values.rounds),frames=720,block=8
if(!process.threadCpuUsage)throw Error('Use Node with process.threadCpuUsage()')
if(!Number.isInteger(rounds)||rounds<2||rounds>20||!positionals.length||
   positionals.some(arg=>!/^(present|turn)=.+/.test(arg))||values.ops&&positionals.length!==1)
  throw Error('node tools/turn-interp.mjs [--rounds=3] [--jog] [--ops] present=R2.wasm [turn=HALF.wasm ...]')
const arms=positionals.map(arg=>{
  const [entry]=arg.split('='),file=arg.slice(entry.length+1),bytes=readFileSync(file)
  const w=new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  w.init()
  assert.equal(w.memory.buffer.byteLength,43*65536)
  assert.equal(typeof w[entry],'function',arg)
  return {entry,file,sha256:hash(bytes),w,draw:w[entry]}
})
// Match the historical 300-row trace by default. Only the first 150 are Jog.
const rows=values.jog?150:300
const poses=Array.from({length:frames},(_,i)=>{
  const f=Math.fround,y=f(i*2*Math.PI/frames)
  return [900+((i+8)*7)%rows,f(Math.cos(y)),f(Math.sin(y))]
})
function* reference(){
  yield Buffer.from(new Float32Array(poses.flat()).buffer)
  for(const {w,draw} of arms)for(const [frame,a,b] of poses){
    assert.equal(draw(frame,a,b,1,0,.95,0),2540000)
    // Copy before advancing the renderer. The pipe may still own this frame.
    yield Buffer.from(new Uint8Array(w.memory.buffer,2540000,192*352*4))
  }
}
const samples=arms.map(()=>Array.from({length:rounds},()=>[]))
function report(engine){
  function stats(times){
    const t=times.slice().sort((a,b)=>a-b)
    const q=p=>Number(t[Math.ceil(t.length*p)-1].toFixed(6))
    return {p50:q(.5),p95:q(.95)}
  }
  for(const [arm,sets] of samples.entries()){
    for(const row of sets)assert.equal(row.length,frames)
    emit({engine,arm,...stats(sets.flat()),rounds:sets.map(stats)})
  }
}
function v8(){
  for(const {draw} of arms)for(const [frame,a,b] of poses)draw(frame,a,b,1,0,.95,0)
  for(let r=0;r<rounds;r++)for(let i=0;i<frames;i+=block)for(let k=0;k<arms.length;k++){
    const j=(r+i/block+k)%arms.length,draw=arms[j].draw
    for(let t=i;t<i+block;t++){
      const [frame,a,b]=poses[t],start=process.threadCpuUsage()
      draw(frame,a,b,1,0,.95,0)
      const elapsed=process.threadCpuUsage(start)
      samples[j][r].push((elapsed.user+elapsed.system)/1000)
    }
  }
  report(process.execArgv.includes('--liftoff-only')?'liftoff':'v8')
}
async function wasm3(){
  const ops=!!values.ops,exe=runner(ops)
  const child=spawn(exe,[String(ops?0:rounds),...arms.flatMap(a=>[a.file,a.entry])])
  let out='',errors=''
  child.stdout.on('data',chunk=>out+=chunk)
  child.stderr.on('data',chunk=>errors+=chunk)
  const [code,signal]=await onceWithInput(child)
  if(code!==0)throw Error('wasm3 failed '+(signal||code)+' '+errors)
  emit({verified:'wasm3 vs V8',posesPerArm:frames,bytesPerPose:192*352*4})
  if(ops){
    const counts={}
    for(const [,n,name] of errors.matchAll(/^\s*(\d+)\s+(\S+)$/gm))counts[name]=Number(n)
    assert(Object.keys(counts).length,'no wasm3 profile')
    emit({engine:'wasm3-ops',includesInit:true,total:Object.values(counts).reduce((a,b)=>a+b),counts})
    return
  }
  if(errors)console.error(errors)
  for(const line of out.trim().split('\n')){
    const [r,j,ns]=line.split(' ').map(Number)
    samples[j][r].push(ns/1e6)
  }
  report('wasm3')
}
async function onceWithInput(child){
  // Preserve the native mismatch diagnostic even if it closes the pipe early.
  const closed=once(child,'close')
  const input=pipeline(reference(),child.stdin).catch(e=>e)
  const status=await closed,error=await input
  if(error&&error.code!=='EPIPE')throw error
  return status
}
if(values.v8)v8()
else{
  emit({revision,node:process.version,arch:process.arch,frames,block,rounds:values.ops?0:rounds,
    rows,zoom:.95,unit:'thread CPU ms',arms:arms.map(({entry,file,sha256})=>({entry,file,sha256}))})
  await wasm3()
  if(!values.ops)for(const flags of [[],['--liftoff-only']])
    console.log(command(process.execPath,[...flags,process.argv[1],'--v8',...process.argv.slice(2)]))
}
