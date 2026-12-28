import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {setImmediate as drain} from 'node:timers/promises'
import {opfsStore} from '../lib/asset-io.js'
import {createResourceBudget} from '../lib/resource-budget.js'

const data=new Uint8Array(4096).fill(73)
const digest=b=>createHash('sha256').update(b).digest('hex')
const key=digest(data),n=data.length
const aborted={name:'AbortError'}
function ram(initial=true){
  let bytes=initial?data.slice():null
  const io={opens:0,reads:0,writes:0,closes:0,deletes:0}
  const file={
    getFile(){io.reads++;return {size:bytes.length,arrayBuffer:()=>bytes.slice().buffer}},
    createWritable(){
      return {write(part){io.writes++;bytes=part.slice()},close(){io.closes++},abort:assert.fail}
    }
  }
  const dir={
    keys:()=>bytes?[key]:[],
    getFileHandle(name,{create}){
      assert.equal(name,key)
      if(!bytes&&!create)throw Object.assign(Error('absent'),{name:'NotFoundError'})
      return file
    },
    removeEntry(){io.deletes++}
  }
  const top={getDirectoryHandle(){io.opens++;return dir}}
  return {io,file,dir,top,storage:{getDirectory:()=>top}}
}
async function collect(){
  await drain()
  assert.equal(typeof global.gc,'function','Run with --expose-gc')
  global.gc()
}

for(const action of ['hide','pressure','dispose'])for(const held of [false,true])
  test(action+' during an unresolved digest detaches only owned bytes, external='+held,async()=>{
    const disk=ram(),gate=Promise.withResolvers(),external=[]
    let ref
    const store=opfsStore(disk.storage,{digest(bytes){
      assert.equal(digest(bytes),key)
      if(ref)return digest(bytes)
      ref=new WeakRef(bytes.buffer)
      if(held)external.push(bytes)
      return gate.promise
    }})
    await store.ready()
    const budget=createResourceBudget([{kind:'store',resource:store}])
    const read=assert.rejects(store.get(key,n),aborted)
    await drain()
    assert.equal(budget.stats().bytes,n)
    await budget[action]()
    await read
    assert.equal(store.resourceStats().bytes,0)
    assert.equal(store.resourceStats().active,0)
    try{
      await collect()
      assert.equal(!!ref.deref(),held,'unsettled digest pinned the cancelled snapshot')
      if(held){
        assert.equal(digest(external[0]),key)
        external.length=0
        await collect()
        assert(!ref.deref())
      }
      if(action!=='dispose')assert.deepEqual(await store.get(key,n),data)
    }finally{
      gate.reject(Error('late digest'))
      await budget.dispose()
      await drain()
    }
    assert.deepEqual([disk.io.writes,disk.io.deletes],[0,0])
  })

for(const stage of ['root','directory'])for(const rejected of [true,false])
  test(stage+' late '+(rejected?'rejection':'return')+' cannot stall a fresh pair or replace its namespace',async()=>{
    const a=ram(),b=ram(),gate=Promise.withResolvers()
    let starts=0
    const store=opfsStore({getDirectory(){
      if(++starts>1)return b.top
      return stage==='root'?gate.promise:{getDirectoryHandle:()=>gate.promise}
    }},{digest})
    const pair=()=>[store.get(key,n),store.get(key,n)]
    const old=pair().map(task=>assert.rejects(task,aborted))
    await drain()
    assert.equal(starts,1)
    await store.pressure()
    await Promise.all(old)
    let completed=0
    const fresh=pair().map(task=>task.then(bytes=>{assert.deepEqual(bytes,data);completed++}))
    await drain()
    const first=[completed,starts,store.resourceStats().active]
    if(rejected)gate.reject(Error('late open'))
    else gate.resolve(stage==='root'?a.top:a.dir)
    await Promise.allSettled(fresh)
    await drain()
    try{
      assert.deepEqual(first,[2,2,0])
      assert.equal(await store.usage(),n)
      assert.deepEqual(await store.get(key,n),data)
      assert.equal(starts,2)
      assert.deepEqual([a.io.reads,a.io.writes,a.io.deletes,b.io.opens,b.io.writes,b.io.deletes],[0,0,0,1,0,0])
    }finally{await store.dispose()}
  })

test('retiring a pending handle prevents a new read of the obsolete file',async()=>{
  const disk=ram(),gate=Promise.withResolvers()
  let oldReads=0
  disk.dir.getFileHandle=()=>gate.promise
  const store=opfsStore(disk.storage,{digest})
  const old=assert.rejects(store.get(key,n),aborted)
  await drain()
  await store.pressure()
  await old
  gate.resolve({getFile(){oldReads++;return disk.file.getFile()}})
  await drain()
  await store.dispose()
  assert.equal(oldReads,0)
})

test('an opening owned by reads cannot capture a queued write or its close',async()=>{
  const old=ram(),fresh=ram(false),gate=Promise.withResolvers()
  let count=0
  const store=opfsStore({getDirectory:()=>++count===1?gate.promise:fresh.top},{digest})
  const obsolete=assert.rejects(store.get(key,n),aborted)
  const write=store.put(key,data)
  await drain()
  const clearing=store.pressure()
  await drain()
  const before=[fresh.io.writes,fresh.io.closes,old.io.reads]
  gate.resolve(old.top)
  await Promise.all([obsolete,write,clearing])
  try{
    assert.deepEqual(before,[1,1,0])
    assert.deepEqual(await store.get(key,n),data)
    assert.equal(await store.usage(),n)
    assert.deepEqual([old.io.reads,old.io.writes,old.io.deletes,fresh.io.writes,fresh.io.closes,fresh.io.deletes],[0,0,0,1,1,0])
  }finally{await store.dispose()}
})

test('a successful cold read, a mismatch, and an explicit retry still verify exact bytes',async()=>{
  const disk=ram()
  let count=0
  const store=opfsStore(disk.storage,{digest(b){return ++count===2?'f'.repeat(64):digest(b)}})
  const copy=await store.get(key,n)
  assert.deepEqual(copy,data)
  copy.fill(0)
  await assert.rejects(store.get(key,n),{code:'ASSET_DIGEST'})
  assert.deepEqual(await store.get(key,n),data)
  assert.deepEqual([disk.io.opens,count,disk.io.writes,disk.io.deletes],[1,3,0,0])
  await store.dispose()
})
